// 预处理工作台的状态与动作（S1：从 views/PrepareView.vue 抽出；S5 已删旧页，路由 /p/:pid/prepare）。
// ⚠️ 主按钮状态机 / ASR 槽 / 字幕自动保存 / 读失败闸门与旧页同语义（对照 HEAD 的 PrepareView.vue）。
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { projectData } from '../../api/projectData'
import { healthPayload, refreshHealth } from '../../stores/health'
import { watchJob, kindText, busyOn, outKey, QUEUED_HINT } from '../../api/jobs'
import { useJobs, onJobDone } from '../../composables/useJobs'
import { toast } from '../../stores/toast'
import { confirmDialog } from '../../stores/dialog'
import { mediaUrl, redetectWarning, isEditableKeyEvent } from '../../utils'

/** 阶段可选（累计语义）：与旧 PrepareView 同一把 localStorage 键、同一套规则。 */
const STAGE_SEL_KEY = 'yekitrim.prepare.stages'

function normalizeStageSel(out) {
  if (out.cut) { out.detect = true; out.transcribe = true }
  if (out.detect) out.transcribe = true
  if (!out.transcribe) { out.detect = false; out.cut = false }
  if (!out.detect) out.cut = false
  return out
}
function readStageSel() {
  const def = { transcribe: true, detect: true, cut: false }
  try {
    const raw = JSON.parse(localStorage.getItem(STAGE_SEL_KEY) || 'null')
    if (!raw || typeof raw !== 'object') return def
    return normalizeStageSel({
      transcribe: raw.transcribe === true,
      detect: raw.detect === true,
      cut: raw.cut === true
    })
  } catch {
    return def
  }
}

export function usePrepareWorkbench(pid) {
  const router = useRouter()
  /** 本实例所属项目 id 的字符串快照（写盘 / 卸载 flush 用；不读会变的 route）。 */
  const ownPid = String(pid.value || '')

  const src = ref('')
  const videoDuration = ref(0)
  const videoRef = ref(null)
  const currentTime = ref(0)
  const playing = ref(false)
  const loadError = ref('')
  /** 首次状态还没读回来：这期间别把主按钮写成「还没有输入视频」。 */
  const statusLoading = ref(true)
  /** 服务端 404（项目不存在 / 无权访问）：走空态，不当成普通读取失败。 */
  const notFound = ref(false)
  /**
   * 字幕写闸：读失败 / 项目不存在时基线不可信，一个字节都不许写。
   * 404 不算：服务端语义就是「还没转写」，那是正常空态，新建字幕要能存。
   */
  const writeBlocked = computed(() => notFound.value || !!loadError.value)
  /** /api/health.llm === false：只多一句提示，不挡任何操作。 */
  const llmMissing = ref(false)
  /** 一键处理成功后的结果（亮点数 / 片段数），给顶部「下一步」条用；读不到就保持 null。 */
  const completed = ref(null)
  /** 当前阶段（服务端 stage_started 给的英文名）：单一 process 任务靠它把 chips 打到对应那一格。 */
  const stageNow = ref('')

  const stageSel = reactive(readStageSel())
  /** 点击切换：点亮后面自动带上前面，熄灭前面的连带熄灭后面（累计）。 */
  function toggleStage(key) {
    if (busy.value) return
    const order = ['transcribe', 'detect', 'cut']
    const at = order.indexOf(key)
    const on = !stageSel[key]
    for (let i = 0; i < order.length; i++) stageSel[order[i]] = on ? i <= at : i < at
    try {
      localStorage.setItem(STAGE_SEL_KEY, JSON.stringify({
        transcribe: stageSel.transcribe, detect: stageSel.detect, cut: stageSel.cut
      }))
    } catch {}
  }
  /** 旧口径兼容：autoCut = 「剪出片段」勾选 —— 主按钮两路语义不变。 */
  const autoCut = computed(() => stageSel.cut)

  const segments = ref([])
  /** 轨道总长：视频元数据时长与最后一条字幕取大者。 */
  const duration = computed(() => Math.max(
    videoDuration.value,
    segments.value.reduce((m, s) => Math.max(m, Number(s.end) || 0), 0)
  ))
  const activeSub = computed(() => segments.value.find(
    (s) => currentTime.value >= (Number(s.start) || 0) && currentTime.value < (Number(s.end) || 0)
  ) || null)
  const status = ref(null)

  const job = reactive({ id: '', kind: '', status: '', current: 0, total: 0, message: '' })
  let jobClose = null
  let saveTimer = null

  // 字幕自动保存状态（编辑内容 / 起止都即时落盘，用状态文案代替每次 toast 刷屏）
  const saveState = ref('')      // '' | 'saving' | 'saved' | 'error'
  const saveError = ref('')
  const saveAt = ref('')
  const saveHint = computed(() => {
    if (writeBlocked.value) return '读取失败，已暂停保存'
    if (saveState.value === 'saving') return '保存中…'
    if (saveState.value === 'error') return '保存失败：' + saveError.value
    if (saveState.value === 'saved') return '已保存 ' + saveAt.value
    return ''
  })

  const jobRunning = computed(() => job.status === 'running' || job.status === 'queued')
  const jobPct = computed(() => (job.total > 0 ? Math.round((job.current * 100) / job.total) : 0))
  const runningStage = computed(() => (jobRunning.value ? jobStage.value : ''))
  const jobStage = computed(() => {
    const k = job.kind || ''
    if (k === 'stage_detect') return 'detect'
    if (k === 'stage_transcribe') return 'transcribe'
    if (k === 'stage_cut') return 'cut'
    if (k === 'stage_process' || k === 'pipeline') {
      if (stageNow.value === 'EventDetector') return 'detect'
      if (stageNow.value === 'Transcriber') return 'transcribe'
      if (stageNow.value === 'Cutter') return 'cut'
    }
    return ''
  })

  // 项目级作用域（p{pid}:out）：转写 / 检测 / 订正 / 剪切都写 output/*，互相排队。
  // 快照过期（stale）时降级放行：一次读取故障不该把按钮永久锁死。
  const { jobs: allJobs, reload: reloadJobs, stale: jobsStale } = useJobs()
  const scopeBusyJob = computed(() => (jobsStale.value ? null : busyOn(allJobs.value, [outKey(pid.value)])))
  const busy = computed(() => jobRunning.value || !!scopeBusyJob.value)
  const busyText = computed(() => (jobRunning.value ? kindText(job.kind) : scopeBusyJob.value ? kindText(scopeBusyJob.value.kind) : ''))

  const hasTranscript = computed(
    () => segments.value.length > 0 || (status.value?.files || []).some((f) => String(f).startsWith('字幕'))
  )
  const txEmptyText = computed(() => (segments.value.length > 0
    ? `当前 transcript.json（${segments.value.length} 段）`
    : '还没有字幕'))
  const hasEvents = computed(() => hasFile('事件'))
  const hasClips = computed(() => hasFile('片段顺序'))
  const hasVideo = computed(() => !!status.value?.input_file)
  // 去切片入口走切片新工作台（stage-slices）。
  const slicesPath = computed(() => ({ name: 'stage-slices', params: { pid: pid.value } }))
  const chainDetect = ref(false)

  const statusUnavailable = computed(() => !statusLoading.value && !status.value && !!loadError.value)
  const primaryDisabled = computed(() => {
    if (jobRunning.value) return true
    if (statusLoading.value) return true
    if (statusUnavailable.value) return true
    if (!hasVideo.value) return true
    if (hasEvents.value) return false
    if (busy.value) return true
    if (!hasTranscript.value && !canRunAsr.value) return true
    if (!stageSel.transcribe && !stageSel.detect && !stageSel.cut) return true
    if (hasTranscript.value && !stageSel.detect) return true
    return false
  })
  const primaryLabel = computed(() => {
    if (runningStage.value === 'transcribe') return `转写中 ${jobPct.value}%`
    if (runningStage.value === 'detect') return `检测中 ${jobPct.value}%`
    if (runningStage.value === 'cut') return `剪切中 ${jobPct.value}%`
    if (jobRunning.value) return '处理中…'
    if (statusLoading.value) return '读取中…'
    if (statusUnavailable.value) return '状态不可用'
    if (!hasVideo.value) return '还没有输入视频'
    if (hasEvents.value) return '去切片 →'
    if (!hasTranscript.value && !canRunAsr.value) return '先选一份字幕'
    if (!stageSel.transcribe && !stageSel.detect && !stageSel.cut) return '未勾选阶段'
    if (hasTranscript.value && !stageSel.detect) return '预处理已完成'
    return autoCut.value ? '开始处理' : '开始预处理'
  })
  const primaryTitle = computed(() => {
    if (statusLoading.value) return '正在读取这个项目的状态…'
    if (statusUnavailable.value) return '项目状态没读出来 —— 点上面的「重试」重新读取（不代表没有视频）'
    if (!hasVideo.value) return '还没有输入视频：先去项目设置里填 input_file（或跑一次音频提取）'
    if (hasEvents.value) return '已经找到亮点：去切片页挑要发的片段'
    if (!hasTranscript.value && !canRunAsr.value) {
      return `「${asrMode.value}」模式的 ASR 已经跑过 —— 从处理选项的字幕列表里选一份，或换个模式再跑`
    }
    const modelHint = hasTranscript.value ? '' : '；首次会下载模型（hybrid 879 MB / single 165 MB）'
    if (autoCut.value) return `一次点击跑完：转写 → 查找事件 → 剪出片段（已完成的阶段会跳过）${modelHint}`
    return `一次点击跑完：转写 → 查找事件（不剪片段，片段到切片页自己挑）${modelHint}`
  })
  const completedText = computed(() => {
    const c = completed.value
    if (!c) return ''
    if (!c.cut) return `已找到 ${c.events} 个亮点`
    return `已找到 ${c.events} 个亮点 · 已剪出 ${c.clips} 个片段`
  })
  const completedHint = computed(() => {
    const c = completed.value
    if (!c || c.events !== 1) return ''
    return /^完整录像/.test(c.firstLabel)
      ? '只得到一个整段，配置 AI 后可细分'
      : '只找到一个亮点，可重新处理再试'
  })
  const prepSteps = computed(() => {
    const tr = hasTranscript.value
    const ev = hasEvents.value
    const cl = hasClips.value
    const run = runningStage.value
    const pct = jobPct.value
    return [
      {
        key: 'transcribe', label: '识别声音',
        state: run === 'transcribe' ? 'active' : tr ? 'done' : 'todo',
        sub: run === 'transcribe' ? `进行中 ${pct}%` : tr ? '已完成' : '待开始'
      },
      {
        key: 'detect', label: '查找事件',
        state: run === 'detect' ? 'active' : ev ? 'done' : tr ? 'active' : 'todo',
        sub: run === 'detect' ? `进行中 ${pct}%` : ev ? '已完成' : '待开始'
      },
      {
        key: 'cut', label: '剪出片段',
        state: run === 'cut' ? 'active' : cl ? 'done' : 'todo',
        sub: run === 'cut' ? `进行中 ${pct}%` : cl ? '已剪出' : '待开始'
      }
    ]
  })
  const completedHintTitle = computed(() => (completed.value && /^完整录像/.test(completed.value.firstLabel)
    ? '未配置 AI 模型（或模型没识别出话题）时，检测只产出一个「完整录像」事件。'
    : '检测只产出一条事件时的提示。'))
  const redetectTitle = '只重跑事件检测：整份覆盖 events.json，不重切片段；已剪片段不受影响'

  // ---- 输入素材（弹幕 / 字幕）----
  const assets = ref(null)
  const assetDirty = ref(false)
  const assetsRoot = computed(() => assets.value?.root_dir || '')

  // ---- ASR 模式（本工程 yekitrim.toml 的 [asr] mode）----
  const asrMode = ref('hybrid')
  const asrSlots = computed(() => assets.value?.slots || null)
  const slotUsedOf = (mode) => !!asrSlots.value?.[mode]
  const slotUsed = computed(() => slotUsedOf(asrMode.value))
  const slotFree = computed(() => !asrSlots.value || Object.values(asrSlots.value).some((v) => !v))
  const canPickAsr = computed(() => slotFree.value)
  const canRunAsr = computed(() => !slotUsed.value)
  const asrRunTitle = computed(() => (canRunAsr.value
    ? `按「${asrMode.value}」模式跑一次 ASR：产物登记进下面的字幕列表并置为生效字幕（每种模式各一次）`
    : `「${asrMode.value}」模式的 ASR 已经跑过（产物在字幕列表里）—— 想再跑一次就换另一个模式`))
  const asrTip = computed(() => {
    if (!canRunAsr.value) return `「${asrMode.value}」模式的 ASR 已经跑过，不能再跑（每种模式各一次）`
    return asrMode.value === 'hybrid'
      ? 'hybrid = SenseVoice 打轴 + qwen3-asr 填词（需要 qwen3-asr 模型 879 MB，缺失时转写前自动下载）'
      : 'single = 只用 SenseVoice（模型 165 MB）'
  })
  const asrHint = computed(() => {
    if (!slotFree.value) {
      return '两种模式的 ASR 都跑过了（每种各一次）—— 字幕列表里就是全部 ASR 产物，只能在它们和你自己选的字幕之间切换。'
    }
    if (slotUsed.value) return `「${asrMode.value}」模式的产物已经在字幕列表里了；想再出一份就换个模式再跑。`
    return 'hybrid：SenseVoice 打轴 + qwen3-asr 填词，更准、耗时约 5 倍；single：只用 SenseVoice，快，字幕质量略低。'
  })

  // ---- 阶段设置：转写 / 检测参数（S5a 从全局「设置 → 处理」迁来，写本工程 yekitrim.toml）----
  // ⚠️ core `config::merge()` 的工程级覆盖是「**非默认值才生效**」：把值改回默认时直接写
  //    默认值等于没写（全局非默认会顶回来）。所以默认值一律发 null 删掉工程覆盖（patch 的
  //    null = 删键），回到「跟随全局」；`vad` 是 Option<bool>，任何布尔值都算显式覆盖。
  const STAGE_SETTING_DEFAULTS = {
    asr: {
      num_workers: 0, chunk_duration: 60, chunk_overlap: 10, segment_gap: 1,
      breath_gap: 0.25, soft_cut_secs: 6, max_segment_chars: 30, snap_window: 0.3,
      segment_padding: 0, max_new_tokens: 256, vad_threshold: 0.5, vad_rescue_db: 16
    },
    detection: { danmaku_window_secs: 10, vtuber_name: '' }
  }
  const stageSettings = reactive({
    asr: {
      num_workers: 0, chunk_duration: 60, chunk_overlap: 10, segment_gap: 1,
      breath_gap: 0.25, soft_cut_secs: 6, max_segment_chars: 30, snap_window: 0.3,
      segment_padding: 0, max_new_tokens: 256, vad: true, vad_threshold: 0.5, vad_rescue_db: 16
    },
    detection: { danmaku_window_secs: 10, vtuber_name: '' }
  })
  const stageSettingsLoaded = ref(false)
  const stageSettingsSaving = ref(false)
  const stageSettingsError = ref('')
  /** 保存后回读：有「改回默认值」的项被全局值接住时，告诉用户（别让保存看着没生效）。 */
  const stageSettingsNotice = ref('')

  /** 合并生效值 → 表单。字段与全局「处理」页一致（llm_correct 是隐藏键，不碰）。 */
  function applyStageSettings(c) {
    const a = c?.asr || {}
    const d = c?.detection || {}
    Object.assign(stageSettings.asr, {
      num_workers: a.num_workers ?? 0,
      chunk_duration: a.chunk_duration ?? 60,
      chunk_overlap: a.chunk_overlap ?? 10,
      segment_gap: a.segment_gap ?? 1,
      breath_gap: a.breath_gap ?? 0.25,
      soft_cut_secs: a.soft_cut_secs ?? 6,
      max_segment_chars: a.max_segment_chars ?? 30,
      snap_window: a.snap_window ?? 0.3,
      segment_padding: a.segment_padding ?? 0,
      max_new_tokens: a.max_new_tokens ?? 256,
      vad: a.vad ?? true,
      vad_threshold: a.vad_threshold ?? 0.5,
      vad_rescue_db: a.vad_rescue_db ?? 16
    })
    Object.assign(stageSettings.detection, {
      danmaku_window_secs: d.danmaku_window_secs ?? 10,
      vtuber_name: d.vtuber_name || ''
    })
  }
  async function loadStageSettings() {
    try {
      const d = await projectData.config(pid.value, '读取阶段设置')
      if (d?.config_error) throw new Error(d.config_error)
      asrMode.value = d.config?.asr?.mode || 'hybrid'
      applyStageSettings(d.config || {})
      stageSettingsLoaded.value = true
      stageSettingsError.value = ''
    } catch (e) {
      stageSettingsError.value = e?.message || '读取失败'
      stageSettingsLoaded.value = false
    }
  }
  async function saveStageSettings(payload) {
    if (stageSettingsSaving.value || stageSettingsError.value) return false
    stageSettingsSaving.value = true
    stageSettingsNotice.value = ''
    try {
      const a = payload?.asr || {}
      const d = payload?.detection || {}
      await projectData.patchConfig(pid.value, buildStageSettingsPatch(a, d))
      toast('阶段设置已保存')
      await loadStageSettings()
      stageSettingsNotice.value = stageSettingsSnapBack(a, d)
      return true
    } catch (e) {
      toast('阶段设置保存失败：' + (e?.message || e), 'err')
      return false
    } finally {
      stageSettingsSaving.value = false
    }
  }

  /** 表单值 → 工程级 patch：等于默认值的项发 null（删掉工程覆盖，回到跟随全局）。 */
  function buildStageSettingsPatch(a, d) {
    const asr = { mode: asrMode.value, vad: !!a.vad }
    for (const [key, def] of Object.entries(STAGE_SETTING_DEFAULTS.asr)) {
      const n = Number(a[key])
      asr[key] = Number.isFinite(n) && n !== def ? n : null
    }
    const win = Number(d.danmaku_window_secs)
    return {
      asr,
      detection: {
        danmaku_window_secs: Number.isFinite(win) && win !== 10 ? win : null,
        vtuber_name: String(d.vtuber_name ?? '') === '' ? null : String(d.vtuber_name)
      }
    }
  }

  /** 回读后对比：哪些「等于默认值」的项其实按全局配置生效了（全局值 ≠ 默认值时）。 */
  function stageSettingsSnapBack(a, d) {
    const missed = []
    for (const [key, def] of Object.entries(STAGE_SETTING_DEFAULTS.asr)) {
      if (Number(a[key] ?? def) !== Number(stageSettings.asr[key] ?? def)) missed.push(key)
    }
    if (String(d.vtuber_name ?? '') !== String(stageSettings.detection.vtuber_name || '')) missed.push('vtuber_name')
    if (Number(d.danmaku_window_secs ?? 10) !== Number(stageSettings.detection.danmaku_window_secs ?? 10)) missed.push('danmaku_window_secs')
    return missed.length ? `已保存；${missed.length} 项按全局配置生效` : ''
  }

  /** 删掉本工程的 [asr]（mode 除外）/ [detection] 覆盖 → 全部回到跟随全局配置。 */
  async function resetStageSettingsToGlobal() {
    if (stageSettingsSaving.value || stageSettingsError.value) return
    stageSettingsSaving.value = true
    stageSettingsNotice.value = ''
    try {
      const asr = { mode: asrMode.value, vad: null }
      for (const key of Object.keys(STAGE_SETTING_DEFAULTS.asr)) asr[key] = null
      await projectData.patchConfig(pid.value, {
        asr,
        detection: { danmaku_window_secs: null, vtuber_name: null }
      })
      toast('已恢复跟随全局配置')
      await loadStageSettings()
    } catch (e) {
      toast('恢复跟随全局失败：' + (e?.message || e), 'err')
    } finally {
      stageSettingsSaving.value = false
    }
  }

  /** ASR 模式下拉仍是立即保存（原行为）；与参数表单共用同一份状态。 */
  async function changeAsrMode(mode) {
    if (stageSettingsError.value || asrMode.value === mode) return
    asrMode.value = mode
    await saveAsrMode()
  }

  const dm = computed(() => assets.value?.danmaku || null)
  const tx = computed(() => assets.value?.transcript || null)
  const dmItems = computed(() => dm.value?.items || [])
  const txItems = computed(() => tx.value?.items || [])
  const picker = reactive({ show: false, kind: 'danmaku', rel: '', dir: '', name: '', busy: false })
  const pickerTitle = computed(() => (picker.kind === 'danmaku' ? '选择弹幕文件' : '选择字幕文件'))
  const pickerExts = computed(() => (
    picker.kind === 'danmaku' ? ['xml', 'ass', 'srt'] : ['srt', 'json']
  ))
  const candidateList = computed(() => assets.value?.candidates?.[picker.kind] || [])
  const pickerRel = computed(() => picker.rel || '')
  const pickerPicked = computed(() => picker.rel || picker.name)
  const pickerLabel = computed(() => (
    picker.name ? `${picker.dir}\\${picker.name}` : picker.rel
  ))
  const dmHint = computed(() => {
    if (!assets.value) return ''
    if (!dm.value?.value) return '现在没在用弹幕 —— 热度评分退化成只用字幕密度，切片也不生成 clip.dm.srt。'
    return '弹幕决定热度评分与 clip.dm.srt；「切换」立即改选择，重新检测后才用上。'
  })
  const assetsHint = computed(() => {
    if (!assets.value) return '素材读取失败（不影响预处理，重进页面可再试）'
    if (assetDirty.value) return '素材已切换 —— 点下面的按钮重新检测才会生效。'
    return '字幕是事件检测的输入：ASR 产物每种模式各一条（带 ASR 标记、不可删），自己选的随时能删。'
  })

  function fmtTime(t) {
    const v = Math.max(0, Number(t) || 0)
    const m = Math.floor(v / 60)
    const s = (v % 60).toFixed(1)
    return `${String(m).padStart(2, '0')}:${s.padStart(4, '0')}`
  }
  function fmtSecs(t) {
    return (Math.max(0, Number(t) || 0)).toFixed(1) + 's'
  }
  function hasFile(prefix) {
    return (status.value?.files || []).some((f) => String(f).startsWith(prefix))
  }

  async function load() {
    loadError.value = ''
    if (!status.value) statusLoading.value = true
    try {
      const st = await projectData.status(pid.value, '读取项目状态')
      notFound.value = false
      statusLoading.value = false
      status.value = st
      src.value = mediaUrl(pid.value, st.input_file)
    } catch (e) {
      if (e?.status === 404) {
        notFound.value = true
        status.value = null
        segments.value = []
        src.value = ''
        statusLoading.value = false
        return
      }
      statusLoading.value = false
      loadError.value = '项目状态读取失败：' + (e?.message || '')
    }
    try {
      await loadStageSettings()
    } catch (e) {
      stageSettingsError.value = e?.message || '读取失败'
      stageSettingsLoaded.value = false
    }
    try {
      const d = await projectData.transcript(pid.value, '读取字幕')
      segments.value = (d.segments || []).slice().sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0))
    } catch (e) {
      segments.value = []
      if (e?.status !== 404) loadError.value = loadError.value || ('字幕读取失败：' + (e?.message || e))
    }
    saveState.value = ''
    await loadAssets()
  }

  async function loadAssets() {
    try {
      assets.value = await projectData.assets(pid.value, '读取输入素材')
    } catch {
      assets.value = null
    }
  }

  function openPicker(kind) {
    picker.kind = kind
    picker.rel = ''
    picker.name = ''
    picker.dir = assetsRoot.value
    picker.show = true
  }
  function closePicker() {
    picker.show = false
    picker.rel = ''
    picker.name = ''
  }
  function pickCandidate(rel) {
    picker.rel = rel
    picker.name = ''
  }
  function pickServerFile(name) {
    picker.name = name
    picker.rel = ''
  }
  function onPickerDir(dir) {
    picker.dir = dir
    picker.name = ''
  }
  async function applyPick() {
    if (!pickerPicked.value || picker.busy) return
    const body = picker.name ? { dir: picker.dir, name: picker.name } : { path: picker.rel }
    picker.busy = true
    try {
      const r = await projectData.setAsset(pid.value, picker.kind, body)
      const n = Number(r?.count) || 0
      toast(picker.kind === 'danmaku' ? `弹幕已载入：${n} 条` : `字幕已载入：${n} 条`)
      closePicker()
      await load()
      assetDirty.value = true
    } catch (e) {
      toast(e.message, 'err')
    } finally {
      picker.busy = false
    }
  }
  async function activate(kind, it) {
    const label = kind === 'danmaku' ? '弹幕' : '字幕'
    try {
      await projectData.setAsset(pid.value, kind, { path: it.path })
      toast(`${label}已切换：${it.name}`)
      await load()
      assetDirty.value = true
    } catch (e) {
      toast(e.message, 'err')
    }
  }
  async function removeItem(kind, it) {
    const isDm = kind === 'danmaku'
    const tail = isDm
      ? '热度评分会退化成只用字幕密度，切片也不再生成 clip.dm.srt'
      : '没有别的字幕可选时，事件检测就跑不了'
    const ok = await confirmDialog(
      `把${isDm ? '弹幕' : '字幕'}「${it.name}」从列表里移除？`
      + (it.active ? '（它正是当前生效的那一份，移除后就不再使用；' + tail + '）' : '')
      + '\n磁盘上的文件不会删，随时能再选回来。重新检测后才生效。',
      { title: '从列表移除', danger: true }
    )
    if (!ok) return
    try {
      await projectData.removeAsset(pid.value, kind, it.path)
      toast('已移除')
      await load()
      assetDirty.value = true
    } catch (e) {
      toast(e.message, 'err')
    }
  }

  function togglePlay() {
    const v = videoRef.value
    if (!v) return
    if (v.paused) v.play(); else v.pause()
  }
  function onMeta(e) {
    videoDuration.value = Number(e?.target?.duration) || 0
  }
  function seekTo(t) {
    const n = Math.max(0, Number(t) || 0)
    currentTime.value = n
    const v = videoRef.value
    if (!v) return
    try { v.currentTime = n } catch {}
  }

  // ---- 字幕自动保存（串行化 + 卸载前 flush）----
  function onTrackSave(next, opts = {}) {
    if (writeBlocked.value) return
    segments.value = next
    if (opts.transient) return
    clearTimeout(saveTimer)
    saveTimer = setTimeout(saveSubs, opts.committed ? 0 : 500)
  }
  let saveInflight = null
  let saveAgain = false
  async function persistSubs(pidArg, segmentsArg) {
    if (!pidArg) return
    saveState.value = 'saving'
    try {
      await projectData.saveTranscript(pidArg, segmentsArg)
      saveState.value = 'saved'
      saveAt.value = new Date().toLocaleTimeString('zh-CN', { hour12: false })
      saveError.value = ''
    } catch (e) {
      saveState.value = 'error'
      saveError.value = e.message || '未知错误'
      toast('字幕保存失败：' + (e.message || ''), 'err')
    }
  }
  async function saveSubs() {
    if (writeBlocked.value) return
    if (saveInflight) { saveAgain = true; return saveInflight }
    saveInflight = persistSubs(ownPid, segments.value).finally(() => { saveInflight = null })
    try {
      await saveInflight
    } finally {
      if (saveAgain) { saveAgain = false; saveSubs() }
    }
  }

  async function saveAsrMode() {
    if (!canPickAsr.value) return
    try {
      await projectData.patchConfig(pid.value, { asr: { mode: asrMode.value } })
      toast('ASR 模式已保存：' + (asrMode.value === 'hybrid' ? 'hybrid（打轴 + 填词）' : 'single（纯 SenseVoice）'))
    } catch (e) {
      toast('ASR 模式保存失败：' + (e.message || ''), 'err')
    }
  }

  async function runAsr() {
    if (busy.value) { toast('该项目正在' + busyText.value + '，请稍候'); return }
    if (!canRunAsr.value) {
      toast(`「${asrMode.value}」模式的 ASR 已经跑过 —— 换个模式再跑，或直接在字幕列表里选一份`)
      return
    }
    chainDetect.value = false
    completed.value = null
    await startStage('transcribe')
  }
  async function runDetectOnly() {
    if (busy.value) { toast('该项目正在' + busyText.value + '，请稍候'); return }
    if (!hasTranscript.value) { toast('还没有字幕，先「只识别」或选一份字幕'); return }
    chainDetect.value = false
    completed.value = null
    await startStage('detect')
  }
  function onRedetect() {
    if (hasClips.value) {
      toast('已有剪好的片段：去「切片」页重新检测或补切')
      router.push(slicesPath.value)
      return
    }
    runDetectOnly()
  }
  async function onPrimary() {
    if (!hasVideo.value) return
    if (hasEvents.value) { goSlices(); return }
    if (autoCut.value) await runAll()
    else await runPrepare()
  }
  function goSlices() {
    router.push(slicesPath.value)
  }
  async function runAll() {
    if (busy.value) { toast('该项目正在' + busyText.value + '，请稍候'); return }
    if (hasClips.value) {
      toast('已有剪好的片段：去「切片」页重新检测或补切')
      router.push(slicesPath.value)
      return
    }
    if (hasEvents.value) {
      const ok = await confirmDialog(redetectWarning(), { title: '覆盖上一次的处理结果？', danger: true })
      if (!ok) return
    }
    completed.value = null
    try {
      const r = await projectData.pipeline(pid.value, { stage: 'process', resume: 'auto' })
      attachJob(r.id, 'stage_process', !!r.queued)
      if (r.queued) toast(QUEUED_HINT)
    } catch (e) {
      toast(e.message, 'err')
    }
  }
  async function runPrepare() {
    if (busy.value) { toast('该项目正在' + busyText.value + '，请稍候'); return }
    completed.value = null
    if (!hasTranscript.value) {
      chainDetect.value = stageSel.detect
      await startStage('transcribe')
    } else {
      await startStage('detect')
    }
  }
  async function startStage(stage) {
    if (busy.value) { toast('该项目正在' + busyText.value + '，请稍候'); chainDetect.value = false; return }
    if (stage === 'detect' && hasEvents.value) {
      const ok = await confirmDialog(redetectWarning(0), { title: '覆盖上一次的检测结果？', danger: true })
      if (!ok) { chainDetect.value = false; return }
    }
    try {
      const r = await projectData.pipeline(pid.value, { stage, resume: 'auto' })
      attachJob(r.id, stage === 'transcribe' ? 'stage_transcribe' : 'stage_detect', !!r.queued)
      if (r.queued) toast(QUEUED_HINT)
    } catch (e) {
      chainDetect.value = false
      toast(e.message, 'err')
    }
  }
  function stageText(name) {
    const map = { AudioExtractor: '提取音频', Transcriber: '转写', EventDetector: '查找事件', Cutter: '剪出片段' }
    return map[name] || '处理'
  }
  const stageRows = computed(() => prepSteps.value.map((st, i) => ({
    ...st,
    index: i + 1,
    sub: st.state === 'done' ? '已完成'
      : st.state === 'active' ? (stageSel[st.key] ? `进行中 ${jobPct.value}%` : '进行中')
      : (stageSel[st.key] ? '待开始' : '未纳入')
  })))

  function attachJob(id, kind, queued = false) {
    Object.assign(job, { id, kind, status: queued ? 'queued' : 'running', current: 0, total: 0, message: queued ? '排队中' : '已启动' })
    stageNow.value = ''
    jobClose?.close?.()
    jobClose = watchJob(id, {
      onEvent(e) {
        if (e.type === 'progress') { job.current = e.current; job.total = e.total }
        if (e.type === 'log') job.message = e.message
        if (e.type === 'stage_started') {
          stageNow.value = e.stage || ''
          job.message = stageText(e.stage) + ' 运行中'
        }
      },
      onSummary(s) {
        job.status = s.status
        job.current = s.current
        job.total = s.total
        job.message = s.message || job.message
        if (s.kind) job.kind = s.kind
      },
      onDone: async (s) => {
        job.status = s.status
        jobClose = null
        stageNow.value = ''
        reloadJobs()
        if (s.status === 'succeeded') toast('任务完成')
        else if (s.status === 'cancelled') toast('任务已停止')
        else toast('任务失败：' + (s.error || s.message || '未知错误'), 'err')
        await load()
        const chained = chainDetect.value && kind === 'stage_transcribe'
        if (s.status === 'succeeded' && (chained || kind === 'stage_detect')) assetDirty.value = false
        if (s.status === 'succeeded' && kind === 'stage_process') await captureResult(true)
        else if (s.status === 'succeeded' && !chained && kind === 'stage_detect') await captureResult(false)
        if (chained) {
          chainDetect.value = false
          if (s.status === 'succeeded') startStage('detect')
        }
      }
    })
    // 新任务立刻进 useJobs 快照：StageTaskBar 读的是它（旧页靠本地 job 自己画）。
    // 不刷新就要等下一轮 10s 空闲轮询（SSE 正常时 250ms 合帧会补上）。
    reloadJobs()
    toast('已启动')
  }

  async function captureResult(cut) {
    try {
      const [ev, cl] = await Promise.all([
        projectData.events(pid.value, '读取事件列表').catch((e) => {
          if (e?.status === 404) return { events: [] }
          throw e
        }),
        projectData.clips(pid.value, '读取切片列表').catch((e) => {
          if (e?.status === 404) return []
          throw e
        })
      ])
      const list = (ev && ev.events) || []
      completed.value = {
        events: list.length,
        clips: (cl || []).length,
        firstLabel: String(list[0]?.label || ''),
        cut: !!cut
      }
    } catch {
      completed.value = null
    }
  }

  async function loadHealth() {
    const h = healthPayload() || await refreshHealth()
    llmMissing.value = h?.llm === false
  }
  function goImport() {
    router.push({ path: '/workbench', query: { add: '1' } })
  }

  const offJobDone = onJobDone((j) => {
    if (!j || String(j.project ?? '') !== String(pid.value)) return
    if (j.id && j.id === job.id) return
    if (jobRunning.value) return
    if (!/^(stage_|pipeline$|cut_)/.test(String(j.kind || ''))) return
    load()
  })

  function onKey(e) {
    if (isEditableKeyEvent(e)) return
    const tag = String(e.target?.tagName || '').toUpperCase()
    if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return
    if (e.code === 'Space') {
      e.preventDefault()
      togglePlay()
    }
  }

  onMounted(() => {
    load()
    loadHealth()
    window.addEventListener('keydown', onKey)
  })
  onUnmounted(() => {
    jobClose?.close?.()
    offJobDone()
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
      saveSubs()
    }
    window.removeEventListener('keydown', onKey)
  })

  return {
    // 数据 / 状态
    src, videoRef, currentTime, playing, loadError, statusLoading, notFound, writeBlocked, llmMissing,
    completed, stageNow, stageSel, autoCut, segments, duration, activeSub, status, job,
    saveState, saveError, saveAt, saveHint, jobRunning, jobPct, runningStage, busy, busyText,
    hasTranscript, txEmptyText, hasEvents, hasClips, hasVideo, slicesPath, statusUnavailable,
    primaryDisabled, primaryLabel, primaryTitle, completedText, completedHint, completedHintTitle,
    prepSteps, stageRows, redetectTitle, assets, assetDirty, assetsRoot, asrMode, asrSlots,
    slotUsed, slotFree, canPickAsr, canRunAsr, asrRunTitle, asrTip, asrHint, dm, tx, dmItems,
    txItems, picker, pickerTitle, pickerExts, candidateList, pickerRel, pickerPicked, pickerLabel,
    dmHint, assetsHint, fmtTime, fmtSecs,
    stageSettings, stageSettingsLoaded, stageSettingsSaving, stageSettingsError, stageSettingsNotice,
    loadStageSettings, resetStageSettingsToGlobal,
    // 动作
    load, loadAssets, loadHealth, openPicker, closePicker, pickCandidate, pickServerFile, onPickerDir,
    applyPick, activate, removeItem, togglePlay, onMeta, seekTo, onTrackSave, saveAsrMode, changeAsrMode,
    saveStageSettings, runAsr,
    runDetectOnly, onRedetect, onPrimary, goSlices, runAll, runPrepare, toggleStage,
    goImport, captureResult, attachJob
  }
}
