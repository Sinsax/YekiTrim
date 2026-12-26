// 精修工作台状态与动作（S3：编辑模式垂直切片，从 views/PolishView.vue 抽出）。
// 旧 views/PolishView.vue 在 S5 之前原样保留、旧 /p/:pid/polish* 不动。
// 保留 N0 的 EditorStore.view 接线（playhead / playing / selectedIds / zoom / scroll）。
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from '../../stores/toast'
import { confirmDialog } from '../../stores/dialog'
import { addClient } from '../../stores/log'
import { projectData } from '../../api/projectData'
import {
  fetchProject, fetchSubtitles, saveProjectPatch, initPolish, runProcess, runLlmSegment,
  fetchFonts, fetchDhampirProject
} from '../../api/polish'
import { jobsApi, watchJob, busyOn, clipKey, kindText, KIND_ZH, QUEUED_HINT } from '../../api/jobs'
import { useJobs } from '../../composables/useJobs'
import { clipMediaUrl } from '../../utils'
import { freeRect, regionRect } from '../../polish/engine'
import { REGION_LABELS } from '../../api/polish'
import { createEditorStore } from '../../polish/editor-store'
import { createEditorCommandClient } from '../../polish/editor-commands'
import { ensureFontFace, fontFamilyFor } from '../../polish/fonts'

/**
 * @param {import('vue').Ref<string>} pid
 * @param {import('vue').Ref<string>} clipName 路由 :clip（空串 = 未选片段 → 空态）
 * @param {() => object | null} getEditor 取 EditorHost 暴露的 API（seek/togglePlay/reloadTimeline/getPreview）
 */
export function usePolishWorkbench(pid, clipName, getEditor = null) {
  const router = useRouter()
  const editorStore = createEditorStore()
  const editorCommands = createEditorCommandClient(() => getEditor?.()?.getPreview?.() || null)

  const dir = ref('')
  const loadedClip = ref('')
  const loading = ref(false)
  const ready = ref(false)
  const cfg = ref(null)
  const subs = ref([])
  const dm = ref([])
  const karaokeCues = ref([])
  const clips = ref([])
  const clipsError = ref('')
  /** 深链里的 :clip 在片段列表里找不到（≠ 未初始化） */
  const clipMissing = ref(false)
  const subsError = ref('')
  const cfgError = ref('')
  const polishByDir = ref({})
  const persistedCfg = ref(null)
  const persistedSubs = ref(null)
  const srcFps = ref(30)
  const srcFpsKnown = ref(false)
  const fonts = ref([])
  const fontFallback = ref('')
  const fontEmoji = ref('')
  const fontsError = ref('')
  const lanesOn = computed(() => cfg.value?._lanes || {})
  const openLane = ref('')
  const pointResult = ref({ x: 50, y: 50, seq: 0 })
  const pointEdit = ref(false)
  const draftPos = ref({ x: 50, y: 50 })
  const pointMode = computed(() => pointEdit.value && !selectRegion.value)

  // ---- 区域框选（人物 / 弹幕区域）：预览框选 → 保存 layout → 重算 process ----
  const FRAMEABLE = ['liver', 'danmaku_area']
  const selectRegion = ref('')
  const selRect = ref({ x0: 0, y0: 0, x1: 100, y1: 100 })
  const curRegion = computed(() => (cfg.value?.layout || {})[selectRegion.value] || null)
  const hasFreeRect = computed(() => !!freeRect(curRegion.value))
  const selLabel = computed(() => REGION_LABELS[selectRegion.value] || selectRegion.value)
  const shownRect = computed(() => (selectRegion.value ? selRect.value : (regionRect(curRegion.value) || { x0: 0, y0: 0, x1: 100, y1: 100 })))
  const rectText = computed(() => {
    const r = shownRect.value
    const f = (v) => (Math.round((Number(v) || 0) * 10) / 10) + '%'
    return f(r.x0) + ', ' + f(r.y0) + ' → ' + f(r.x1) + ', ' + f(r.y1)
  })
  function loadSelRect() {
    selRect.value = regionRect(curRegion.value) || { x0: 0, y0: 0, x1: 100, y1: 100 }
  }
  function onSelectRect(r) { selRect.value = r }
  function toggleSelect(region) {
    if (selectRegion.value === region) { selectRegion.value = ''; return }
    selectRegion.value = FRAMEABLE.includes(region) ? region : ''
    if (!selectRegion.value) return
    pointEdit.value = false
    loadSelRect()
    getEditor?.()?.pause?.()
  }
  const pctStr = (v) => (Math.round(Math.min(100, Math.max(0, Number(v) || 0)) * 100) / 100).toFixed(2) + '%'
  function reprocessLayout() {
    if (scopeBusy.value) { markPendingProcess('选框保存时该片段正忙'); toast('选框已保存；该片段忙，稍后自动重算'); return }
    toast('选框已保存，正在重算运镜与贴纸落点…')
    startJob('process', () => runProcess(pid.value, dir.value), { after: () => load({ silent: true }) })
  }
  async function applySelect() {
    try {
      const lay = { ...(cfg.value?.layout || {}) }
      const region = { ...(lay[selectRegion.value] || {}) }
      const r = selRect.value
      region.top_left = { x: pctStr(Math.min(r.x0, r.x1)), y: pctStr(Math.min(r.y0, r.y1)) }
      region.bottom_right = { x: pctStr(Math.max(r.x0, r.x1)), y: pctStr(Math.max(r.y0, r.y1)) }
      lay[selectRegion.value] = region
      await saveProjectPatch(pid.value, dir.value, { layout: lay })
      cfg.value = { ...cfg.value, layout: lay }
      selectRegion.value = ''
      reprocessLayout()
    } catch (e) { toast(e.message, 'err') }
  }
  async function clearSelect() {
    try {
      const lay = { ...(cfg.value?.layout || {}) }
      const region = { ...(lay[selectRegion.value] || {}) }
      delete region.top_left
      delete region.bottom_right
      lay[selectRegion.value] = region
      await saveProjectPatch(pid.value, dir.value, { layout: lay })
      cfg.value = { ...cfg.value, layout: lay }
      loadSelRect()
      reprocessLayout()
    } catch (e) { toast(e.message, 'err') }
  }
  watch(() => cfg.value?.layout, () => { if (!selectRegion.value) loadSelRect() })

  const currentTime = computed(() => editorStore.view.playhead)
  const previewPlaying = computed(() => editorStore.view.playing)

  // ---- 本地任务（process / init）：任务条由 StageTaskBar 展示，这里只负责 after 刷新 ----
  const job = reactive({ id: '', kind: '', status: '', current: 0, total: 0, log: '', error: '' })
  let jobClose = null
  const jobRunning = computed(() => job.status === 'running' || job.status === 'queued')
  const { jobs: allJobs, reload: reloadJobs } = useJobs()
  const myKeys = computed(() => (
    dir.value && (clipName.value || loadedClip.value)
      ? [clipKey(pid.value, clipName.value || loadedClip.value)]
      : []
  ))
  const scopeBusyJob = computed(() => busyOn(allJobs.value, myKeys.value))
  const scopeBusy = computed(() => !!scopeBusyJob.value || jobRunning.value)
  const scopeBusyText = computed(() => {
    if (jobRunning.value) return jobLabel(job.kind)
    return scopeBusyJob.value ? kindText(scopeBusyJob.value.kind) : ''
  })
  function jobLabel(kind) {
    if (!kind) return '任务'
    return KIND_ZH[kind] || KIND_ZH['polish_' + kind] || kindText(kind)
  }
  function closeJobWatcher() {
    if (!jobClose) return
    jobClose.close()
    jobClose = null
  }
  async function jobActuallyDone() {
    if (!job.id) return true
    try {
      const j = await jobsApi.detail(job.id)
      if (['succeeded', 'failed', 'cancelled'].includes(j.status)) {
        job.status = j.status
        closeJobWatcher()
        return true
      }
      return false
    } catch {
      return false
    }
  }
  function startJob(kind, call, { after, silent } = {}) {
    if (scopeBusy.value) { toast('该片段正在' + scopeBusyText.value + '，请稍候', 'err'); return Promise.resolve(false) }
    return call().then((r) => {
      Object.assign(job, { id: r.id, kind, status: r.queued ? 'queued' : 'running', current: 0, total: 0, log: '', error: '' })
      if (r.queued && !silent) toast(QUEUED_HINT)
      closeJobWatcher()
      jobClose = watchJob(r.id, {
        onEvent(e) {
          if (e.type === 'log') job.log = e.message
          else if (e.type === 'progress') { job.current = e.current; job.total = e.total }
          else if (e.type === 'failed') job.error = e.error
        },
        onSummary(s) {
          job.status = s.status
          job.current = s.current
          job.total = s.total
        },
        onDone(s) {
          job.status = s.status
          reloadJobs()
          if (s.status === 'succeeded') {
            if (!silent) toast(jobLabel(kind) + '完成')
            after && after()
          } else if (s.status === 'failed') {
            toast(jobLabel(kind) + '失败：' + (job.error || s.message || '未知错误'), 'err')
            after && after()
          } else if (s.status === 'cancelled') {
            toast(jobLabel(kind) + '已取消')
            after && after()
          }
        }
      })
      return true
    }).catch((e) => { toast(e.message, 'err'); return false })
  }

  // ---- 片段列表 ----
  function rankOfClip(c) {
    const rank = Number(c?.meta?.rank)
    if (Number.isFinite(rank) && rank > 0) return rank
    const name = String(c?.name || '')
    if (!name.startsWith('clip-')) return Number.MAX_SAFE_INTEGER
    const n = Number(name.slice('clip-'.length))
    return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER
  }
  async function loadClips() {
    try {
      if (!pid.value) { clips.value = []; clipsError.value = ''; return }
      const [list, polish] = await Promise.all([
        projectData.clips(pid.value, '读取切片列表'),
        projectData.polishMap(pid.value, '读取精修状态')
      ])
      clips.value = (Array.isArray(list) ? list : [])
        .filter((c) => c.video_exists)
        .sort((a, b) => rankOfClip(a) - rankOfClip(b))
      const m = {}
      ;(polish || []).forEach((p) => { m[String(p.dir || '').replace(/\\/g, '/').toLowerCase()] = p })
      polishByDir.value = m
      clipsError.value = ''
    } catch (e) {
      clipsError.value = e.message || String(e)
    }
  }
  function clipDirOf(name) {
    const hit = clips.value.find((c) => c.name === name)
    return hit?.dir || name
  }
  function isExported(c) {
    const key = String(c?.dir || '').replace(/\\/g, '/').toLowerCase()
    const p = polishByDir.value[key] || null
    return !!(p?.rendered || p?.cover)
  }
  function clipRow(c) {
    const d = String(c.dir || '').replace(/\\/g, '/').toLowerCase()
    const p = polishByDir.value[d] || null
    const initialized = !!p?.polish_ready
    const exported = isExported(c)
    const state = exported ? '已导出' : (initialized ? '' : '未初始化')
    const segs = Array.isArray(c.meta?.ranges) ? c.meta.ranges.length : 0
    return {
      name: c.name,
      title: c.meta?.title || c.name,
      state,
      chip: state === '已导出' ? 'g' : 'n',
      segments: segs > 1 ? segs : 0,
      // 各段源区间（按时间）：rail 的「N 段」chip 悬停 title 用 rangesHint 一次列全（>1 段才有）
      ranges: segs > 1 ? c.meta.ranges : [],
      initialized
    }
  }
  const clipRows = computed(() => clips.value.map(clipRow))
  const clipPos = computed(() => {
    const names = clips.value.map((c) => c.name)
    const i = names.indexOf(clipName.value)
    return {
      i,
      total: names.length,
      prev: i > 0 ? names[i - 1] : '',
      next: i >= 0 && i < names.length - 1 ? names[i + 1] : ''
    }
  })

  // ---- 加载当前片段 ----
  let loadInflight = null
  let loadQueued = null
  function load(opts = {}) {
    if (loadInflight) { loadQueued = opts; return loadInflight }
    loadInflight = doLoad(opts).finally(() => {
      loadInflight = null
      if (loadQueued) { const next = loadQueued; loadQueued = null; load(next) }
    })
    return loadInflight
  }

  async function doLoad(opts = {}) {
    const silent = !!(opts && opts.silent)
    if (!silent) loading.value = true
    clipMissing.value = false
    try {
      await loadClips()
      if (!clips.value.length) {
        dir.value = ''; loadedClip.value = ''; ready.value = false; cfg.value = null; cfgError.value = ''
        return
      }
      // S3：stage-polish（无 :clip）**不自动选片** —— 未选片段 → 空态（选片段走 ClipRail）。
      const wanted = clipName.value
      const entry = wanted ? clips.value.find((c) => c.name === wanted) : null
      if (!entry) {
        if (wanted) {
          clipMissing.value = true
          toast(`片段 ${wanted} 不存在，请从列表重新选择`, 'err')
        }
        dir.value = ''; loadedClip.value = ''; ready.value = false; cfg.value = null; cfgError.value = ''
        return
      }
      dir.value = entry.dir || clipDirOf(wanted)
      loadedClip.value = wanted
      try {
        cfg.value = await fetchProject(pid.value, dir.value, true)
        persistedCfg.value = cfg.value
        ready.value = true
        cfgError.value = ''
        loadSrcFps()
      } catch (e) {
        cfgError.value = e.message || String(e)
        if (!silent) ready.value = false
        else toast('刷新失败：' + e.message, 'err')
      }
      if (dir.value) {
        try {
          subs.value = (await fetchSubtitles(pid.value, dir.value, '读取字幕')).segments || []
          subs.value.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0))
          subsError.value = ''
          persistedSubs.value = subs.value.map((s) => ({ ...s }))
        } catch (e) {
          const code = Number(e?.status) || 0
          if (code === 404) {
            subs.value = []
            subsError.value = ''
            persistedSubs.value = []
          } else {
            subsError.value = '字幕读取失败：' + (e?.message || String(e))
          }
        }
        if (lanesOn.value.danmaku !== false) await fetchDanmaku(silent)
        if (cfg.value?.elements?.karaoke === true) {
          try {
            const r = await fetch(clipMediaUrl(pid.value, dir.value, 'data/karaoke-cues.json'))
            karaokeCues.value = r.ok ? ((await r.json())?.cues || []) : []
          } catch (e) {
            addClient('debug', `读取卡拉OK结论失败（退化成整条字幕）：${e.message}`, 'polish')
            karaokeCues.value = []
          }
        } else {
          karaokeCues.value = []
        }
      }
    } finally {
      if (!silent) loading.value = false
    }
  }

  async function fetchDanmaku(silentLoad) {
    try {
      const r = await fetch(clipMediaUrl(pid.value, dir.value, 'data/danmaku.json'))
      if (r.ok) dm.value = await r.json()
    } catch (e) {
      addClient('debug', `读取弹幕失败（可能没有弹幕文件）：${e.message}`, 'polish')
      if (!silentLoad) dm.value = []
    }
  }

  async function loadSrcFps() {
    try {
      const res = await fetchDhampirProject(pid.value, dir.value)
      const project = res && res.project
      if (!project) return
      const tb = project.timeline && project.timeline.timebase
      const seqFps = tb && tb.num > 0 && tb.den > 0 ? tb.num / tb.den : 30
      const asset = ((project.assets || []).find((a) => a.kind === 'video')) || {}
      const atb = asset.timebase || {}
      srcFps.value = atb.num > 0 && atb.den > 0 ? atb.num / atb.den : seqFps
      srcFpsKnown.value = true
    } catch {
      // 拿不到就按 30（与 PolishPreview 的回落同一个值）
    }
  }

  // ---- 字体（PolishPreview 的 fonts / fontFallback / emojiFamily）----
  async function loadFonts() {
    try {
      const r = await fetchFonts('读取字体库')
      fonts.value = r.fonts || []
      fontFallback.value = r.fallback_stack || ''
      fontEmoji.value = r.emoji_family || ''
      fontsError.value = ''
    } catch (e) {
      fontsError.value = e.message || String(e)
    }
  }
  const subtitleFont = computed(() => cfg.value?.style?.subtitle?.font || '')
  const danmakuFont = computed(() => cfg.value?.style?.danmaku?.font || '')
  async function registerPreviewFonts() {
    for (const v of [subtitleFont.value, danmakuFont.value, fontEmoji.value]) {
      const fam = fontFamilyFor(fonts.value, v)
      if (!fam) continue
      await ensureFontFace(pid.value, dir.value, fam, { onDebug: (m) => addClient('debug', m, 'polish') })
    }
  }
  watch([fonts, subtitleFont, danmakuFont, fontEmoji], () => { registerPreviewFonts() }, { immediate: true })

  // ---- 预览回调（N0：EditorStore.view 是 playhead / playing 的唯一来源）----
  function onPreviewTime(t) { editorStore.setPlayhead(t) }
  function onPreviewPlaying(v) { editorStore.setPlaying(v) }
  function seekTo(t) {
    const raw = (t && typeof t === 'object') ? (t.start ?? t.end) : t
    const n = Number(raw)
    editorStore.setPlayhead(n)
    getEditor?.()?.seek?.(editorStore.view.playhead)
  }
  function togglePreviewPlay() { getEditor?.()?.togglePlay?.() }

  // ---- 时间轴编辑 → 预览 → 落盘 → 后处理 ----
  function onEditSaved() {
    persistedCfg.value = cfg.value
    persistedSubs.value = subs.value.map((s) => ({ ...s }))
  }
  function onTimelinePreview(patch) {
    if (patch.segments && cfg.value) cfg.value = { ...cfg.value, segments: patch.segments }
    if (patch.subtitles) subs.value = patch.subtitles
    if (patch.mute_ranges && cfg.value) cfg.value = { ...cfg.value, mute_ranges: patch.mute_ranges }
    if (patch.edl && cfg.value) cfg.value = { ...cfg.value, edl: patch.edl }
  }

  let processTimer = null
  let processPendingDir = ''
  let processPendingReason = ''
  let pageGone = false
  function onEditDone(payload) {
    const target = (payload && payload.dir) || dir.value
    if (!target) return
    processPendingDir = target
    processPendingReason = (payload && payload.reason) || ''
    if (processTimer) clearTimeout(processTimer)
    processTimer = setTimeout(() => {
      processTimer = null
      const t = processPendingDir
      const why = processPendingReason
      processPendingDir = ''
      processPendingReason = ''
      runProcessFor(t, why)
    }, 1500)
  }
  async function runProcessFor(target, reason) {
    if (!target) return
    if (pageGone || target !== dir.value) {
      addClient('debug', `编辑完成（${reason || ''}）：为上一个片段补跑一次后处理`, 'polish')
      runProcess(pid.value, target).catch((e) => addClient('warn', '补跑后处理失败：' + e.message, 'polish'))
      return
    }
    if (scopeBusy.value) {
      const done = await jobActuallyDone()
      if (!done || scopeBusy.value) {
        markPendingProcess(`编辑完成时该片段正忙（${reason || ''}）`)
        return
      }
    }
    startJob('process', () => runProcess(pid.value, target), {
      silent: true,
      after: async () => {
        if (pageGone) return
        await load({ silent: true })
        await getEditor?.()?.reloadTimeline?.()
      }
    })
  }
  const pendingProcess = ref('')
  function markPendingProcess(reason) {
    pendingProcess.value = dir.value
    addClient('debug', `后处理推迟到本片段空闲后自动补跑（${reason}）`, 'polish')
  }
  function flushPendingProcess() {
    const target = pendingProcess.value
    if (!target) return
    if (target === dir.value && (scopeBusy.value || !ready.value)) return
    pendingProcess.value = ''
    runProcessFor(target, '空闲补跑')
  }
  watch(scopeBusy, (v) => { if (!v) flushPendingProcess() })

  function runProcessJob() {
    if (scopeBusy.value) { toast('该片段正在' + scopeBusyText.value + '，请稍候', 'err'); return }
    startJob('process', () => runProcess(pid.value, dir.value), {
      after: async () => { await load({ silent: true }); await getEditor?.()?.reloadTimeline?.() }
    })
  }
  function onTimelineRetried() {
    if (cfgError.value) load({ silent: true })
  }
  /** 只重做本段事件（LLM 分段；TimelineEditor 的 redo-segment）。与旧页同一套确认 + startJob。 */
  async function redoSegment(index) {
    if (index === undefined || index === null) return
    const ok = await confirmDialog(
      '将只重做第 ' + (Number(index) + 1) + ' 段的事件：这一段现有的事件（含手工添加的贴纸/运镜）会被替换。\n'
      + '其余分段、筛选词与高亮词都不动。',
      { title: '只重做本段事件？', danger: true }
    )
    if (!ok) return
    startJob('llm_segment', () => runLlmSegment(pid.value, dir.value, index), {
      after: async () => { await load({ silent: true }); await getEditor?.()?.reloadTimeline?.() }
    })
  }

  // ---- 轨道开关（眼睛）----
  const stageBusy = ref(false)
  const stageCfg = computed(() => cfg.value?.stage || {
    bg_mode: 'blur', bg_color: '#000000', blur_scale: 1, scale: 1, padding: 0
  })
  async function patchStage(patch) {
    if (!ready.value || stageBusy.value) return
    const next = { ...stageCfg.value, ...patch }
    for (const k of Object.keys(next)) {
      if (next[k] === null || next[k] === undefined) delete next[k]
    }
    stageBusy.value = true
    try {
      await saveProjectPatch(pid.value, dir.value, { stage: next })
      cfg.value = { ...cfg.value, stage: next }
      await load({ silent: true })
    } catch (e) {
      toast('画面构成保存失败：' + e.message, 'err')
      await load({ silent: true })
    } finally {
      stageBusy.value = false
    }
  }
  function toggleLane(lane) {
    const cur = lanesOn.value[lane] === true
    patchStage({ lanes: { ...(stageCfg.value.lanes || {}), [lane]: !cur } })
    if (lane === 'danmaku' && !cur && !dm.value.length) fetchDanmaku(false)
  }
  function onLaneOpen(lane) {
    openLane.value = lane && lane !== openLane.value ? lane : ''
  }

  // ---- 点选落点（TimelineEditor 逐块落点用：预览收点击 → seq 变化回给编辑器）----
  function onPointPickMode(on) { pointEdit.value = !!on }
  function onPointPick(p) {
    const x = Math.round(Math.min(100, Math.max(0, Number(p?.x) || 0)))
    const y = Math.round(Math.min(100, Math.max(0, Number(p?.y) || 0)))
    draftPos.value = { x, y }
    pointResult.value = { x, y, seq: pointResult.value.seq + 1 }
  }

  // ---- 贴纸落点（[sticker]：auto 安全区算法 / manual 固定一点；草稿态，保存才落盘）----
  const stickerCfg = computed(() => cfg.value?.sticker || { position_mode: 'auto', position: '50% 50%' })
  function parsePos(s) {
    const p = String(s || '50% 50%').trim().split(/\s+/)
    const a = parseFloat(p[0])
    const b = parseFloat(p.length > 1 ? p[1] : p[0])
    return { x: Number.isFinite(a) ? a : 50, y: Number.isFinite(b) ? b : 50 }
  }
  function fmtPos(p) { return p.x + '% ' + p.y + '%' }
  const stickerPos = computed(() => parsePos(stickerCfg.value.position))
  const stickerPosPct = computed(() => fmtPos(stickerPos.value))
  const draftPosPct = computed(() => fmtPos(draftPos.value))
  const stickerBusy = ref(false)
  async function patchSticker(patch) {
    if (!ready.value || stickerBusy.value) return false
    const next = { ...stickerCfg.value, ...patch }
    stickerBusy.value = true
    try {
      await saveProjectPatch(pid.value, dir.value, { sticker: next })
      cfg.value = { ...cfg.value, sticker: next }
      await load({ silent: true })
      return true
    } catch (e) {
      toast('贴纸落点保存失败：' + e.message, 'err')
      await load({ silent: true })
      return false
    } finally {
      stickerBusy.value = false
    }
  }
  function startPointEdit() {
    if (stickerBusy.value || !ready.value) return
    selectRegion.value = ''
    draftPos.value = { ...stickerPos.value }
    pointEdit.value = true
    getEditor?.()?.pause?.()
  }
  function cancelPointEdit() {
    pointEdit.value = false
    draftPos.value = { ...stickerPos.value }
  }
  async function savePointEdit() {
    if (await patchSticker({ position: fmtPos(draftPos.value) })) cancelPointEdit()
  }
  async function toggleStickerMode() {
    if (stickerBusy.value || !ready.value) return
    if (stickerCfg.value.position_mode === 'manual') {
      cancelPointEdit()
      await patchSticker({ position_mode: 'auto' })
      return
    }
    if (await patchSticker({ position_mode: 'manual' })) startPointEdit()
  }
  async function startManualPickOneStep() {
    if (stickerCfg.value.position_mode !== 'manual') {
      if (!(await patchSticker({ position_mode: 'manual' }))) return
    }
    startPointEdit()
  }
  watch(() => loadedClip.value, () => cancelPointEdit())

  function resetClipUiState() {
    editorStore.resetView()
    openLane.value = ''
    pointEdit.value = false
    selectRegion.value = ''
    draftPos.value = { x: 50, y: 50 }
  }

  watch(clipName, (name) => {
    if (name === loadedClip.value) return
    const hadEditor = ready.value
    if (hadEditor) resetClipUiState()
    load({ silent: hadEditor })
  })

  function gotoClip(name) {
    router.push({ name: 'stage-polish-edit', params: { pid: pid.value, clip: name } })
  }
  async function initClip(c) {
    startJob('init', () => initPolish(pid.value, c.dir), { after: () => load({ silent: true }) })
    toast('正在初始化 ' + c.name)
  }
  function initClipByName(name) {
    const c = clips.value.find((x) => x.name === name)
    if (c) initClip(c)
  }
  async function initProject() {
    const ok = await confirmDialog('将解析字幕/弹幕并创建 polish.toml', { title: '初始化精修项目？' })
    if (!ok) return
    startJob('init', () => initPolish(pid.value, dir.value), { after: () => load({ silent: true }) })
  }

  onMounted(() => { load(); loadFonts() })
  onUnmounted(() => {
    pageGone = true
    if (processTimer) clearTimeout(processTimer)
    closeJobWatcher()
  })

  return {
    editorStore, editorCommands, dir, loadedClip, loading, ready, cfg, subs, dm, karaokeCues,
    clips, clipRows, clipPos, clipsError, clipMissing, subsError, cfgError, polishByDir, persistedCfg, persistedSubs,
    srcFps, srcFpsKnown, fonts, fontFallback, fontEmoji, fontsError, lanesOn, openLane,
    pointResult, pointEdit, draftPos, pointMode, currentTime, previewPlaying,
    stickerCfg, stickerPosPct, draftPosPct, stickerBusy,
    toggleStickerMode, startPointEdit, cancelPointEdit, savePointEdit, startManualPickOneStep,
    selectRegion, selRect, selLabel, rectText, hasFreeRect,
    toggleSelect, onSelectRect, applySelect, clearSelect,
    job, jobRunning, scopeBusy, scopeBusyJob, scopeBusyText,
    load, loadClips, loadFonts, gotoClip, initClip, initClipByName, initProject,
    onPreviewTime, onPreviewPlaying, seekTo, togglePreviewPlay,
    onEditSaved, onTimelinePreview, onEditDone, runProcessJob, onTimelineRetried, redoSegment,
    toggleLane, onLaneOpen, onPointPickMode, onPointPick
  }
}
