// 切片工作台状态与动作（S2：从 views/ProjectSlicesView.vue 的数据层抽出 + 选中 / cutting 设置）。
// 旧 views/ProjectSlicesView.vue 在 S5 之前原样保留、旧 /p/:pid/slices 不动。
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { loadProjects, projectById } from '../../stores/workbench'
import { projectData } from '../../api/projectData'
import { uncutEventsOf, mediaUrl } from '../../utils'
import { onJobDone, useJobs } from '../../composables/useJobs'
import { busyOn, outKey } from '../../api/jobs'
import { toast } from '../../stores/toast'

/** 秒 → {h,m,s,ms}（与 ProjectClipsSection::secToTs 同形，saveEvents 要带）。 */
function secToTs(sec) {
  sec = Math.max(0, Number(sec) || 0)
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  const ms = Math.round((sec - Math.floor(sec)) * 1000)
  return { h, m, s, ms }
}

export function useSliceWorkbench(pid) {
  const project = ref(null)
  const projectDataRef = ref({ events: [], clips: [], polishMap: {} })
  const sourceUrl = ref('')
  const loading = ref(true)
  const loadError = ref('')
  let inflight = null
  let queuedReload = false

  const events = computed(() => projectDataRef.value?.events || [])
  const clips = computed(() => projectDataRef.value?.clips || [])
  /** 未剪切事件数（与卡片墙同一条判据：utils.uncutEventsOf）。 */
  const uncutEvents = computed(() => uncutEventsOf(events.value, clips.value))
  const uncutCount = computed(() => uncutEvents.value.length)
  const clipCount = computed(() => clips.value.length)
  const eventCount = computed(() => events.value.length)
  /** 真·空页：没事件也没片段。读失败时**不出空态**（让错误条说话，别伪装成"没东西可剪"）。 */
  const showEmptyAll = computed(() =>
    !loading.value && !loadError.value && !!project.value && !clipCount.value && !eventCount.value
  )

  /** 取切片页全部数据（事件 / 片段 / 精修状态 / 原片地址）。silent 刷新不换骨架屏。 */
  async function load(opts = {}) {
    if (inflight) {
      queuedReload = true
      return inflight
    }
    inflight = doLoad(opts)
    try {
      await inflight
    } finally {
      inflight = null
      if (queuedReload) {
        queuedReload = false
        load({ silent: true })
      }
    }
  }

  async function doLoad({ silent = false } = {}) {
    if (!silent) loading.value = true
    loadError.value = ''
    try {
      if (!projectById(pid.value)) await loadProjects()
      project.value = projectById(pid.value)
      if (!project.value) throw new Error('项目不存在或无权访问')
      // 事件与片段是主数据（任一失败才报错）；精修状态与项目状态是辅助（失败降级）。
      const [evR, clR, plR, stR] = await Promise.allSettled([
        projectData.events(pid.value, '读取事件列表'),
        projectData.clips(pid.value, '读取切片列表'),
        projectData.polishMap(pid.value, '读取精修状态'),
        projectData.status(pid.value, '读取项目状态')
      ])
      const primaryFail = [evR, clR].find((r) => r.status === 'rejected')
      if (primaryFail) throw primaryFail.reason
      const ev = evR.value
      const cl = clR.value
      const pl = plR.status === 'fulfilled' ? plR.value : []
      const st = stR.status === 'fulfilled' ? stR.value : null
      const m = {}
      ;(pl || []).forEach((p) => { m[p.dir] = p })
      projectDataRef.value = { events: (ev && ev.events) || [], clips: cl || [], polishMap: m }
      sourceUrl.value = mediaUrl(pid.value, st && st.input_file)
      pruneSelection()
    } catch (e) {
      loadError.value = '切片数据加载失败：' + (e?.message || e)
    } finally {
      if (!silent) loading.value = false
    }
  }

  // ---- 选中（dock 属性面板用）----
  // { kind: 'event', rank } | { kind: 'clip', dir }；只存引用键，不存对象（刷新后对象会换）。
  const selected = ref(null)
  const selectedEventRank = computed(() => (
    selected.value?.kind === 'event' ? Number(selected.value.rank) : null
  ))
  const selectedEvent = computed(() => {
    const s = selected.value
    if (!s || s.kind !== 'event') return null
    return events.value.find((e) => Number(e.rank) === Number(s.rank)) || null
  })
  const selectedClip = computed(() => {
    const s = selected.value
    if (!s || s.kind !== 'clip') return null
    return clips.value.find((c) => c.dir === s.dir) || null
  })
  function selectEvent(ev) {
    if (ev == null) return
    selected.value = { kind: 'event', rank: ev.rank ?? ev }
  }
  function selectClip(c) {
    if (!c) return
    selected.value = { kind: 'clip', dir: c.dir }
  }
  /** ProjectClipsSection 的 select 事件（{kind:'clip',dir} / {kind:'event',rank}）。 */
  function handleSelect(payload) {
    if (!payload) return
    if (payload.kind === 'clip') selected.value = { kind: 'clip', dir: payload.dir }
    else if (payload.kind === 'event') selected.value = { kind: 'event', rank: payload.rank }
  }
  function pruneSelection() {
    const s = selected.value
    if (!s) return
    if (s.kind === 'event' && !events.value.some((e) => Number(e.rank) === Number(s.rank))) selected.value = null
    if (s.kind === 'clip' && !clips.value.some((c) => c.dir === s.dir)) selected.value = null
  }

  // ---- 项目级作用域占用（手动切片按钮的门控，快照过期则放行）----
  const { jobs: allJobs, stale: jobsStale } = useJobs()
  const outBusy = computed(() => (jobsStale.value ? null : busyOn(allJobs.value, [outKey(pid.value)])))
  const busy = computed(() => !!outBusy.value)

  // ---- 阶段设置：cutting（output_dir / overwrite）----
  const cutting = reactive({ output_dir: './output', overwrite: false })
  const cuttingLoaded = ref(false)
  const cuttingSaving = ref(false)
  const cuttingError = ref('')
  async function loadCutting() {
    cuttingError.value = ''
    try {
      const d = await projectData.config(pid.value, '读取剪出设置')
      // ⚠️ 配置解析失败时接口回 200 + config:null + config_error（api/config.rs:280-298）。
      //    不检查会把默认值当生效值、cuttingLoaded=true 还能保存 —— 读失败不写盘（review M1）。
      if (d?.config_error) throw new Error(d.config_error)
      const c = d?.config?.cutting || {}
      cutting.output_dir = c.output_dir || './output'
      cutting.overwrite = !!c.overwrite
      cuttingLoaded.value = true
    } catch (e) {
      cuttingError.value = e?.message || '读取失败'
      cuttingLoaded.value = false
    }
  }
  async function saveCutting(payload) {
    if (cuttingError.value || cuttingSaving.value) return false
    cuttingSaving.value = true
    try {
      await projectData.patchConfig(pid.value, {
        cutting: {
          output_dir: String(payload?.output_dir ?? ''),
          overwrite: !!payload?.overwrite
        }
      })
      cutting.output_dir = String(payload?.output_dir ?? '')
      cutting.overwrite = !!payload?.overwrite
      cuttingLoaded.value = true
      toast('剪出设置已保存')
      await loadCutting()
      return true
    } catch (e) {
      toast('剪出设置保存失败：' + (e?.message || e), 'err')
      return false
    } finally {
      cuttingSaving.value = false
    }
  }

  /** 保存 dock 里的事件属性（标题 / 类型 / 详情 / 起止）。失败回滚内存值。 */
  async function saveEvent(rank, patch) {
    const ev = events.value.find((e) => Number(e.rank) === Number(rank))
    if (!ev) { toast('事件已不存在，请重新选择', 'err'); return false }
    const start = Number(patch?.start_sec)
    const end = Number(patch?.end_sec)
    if (!(end > start)) { toast('结束必须大于开始'); return false }
    const prev = {
      label: ev.label, event_type: ev.event_type, summary: ev.summary,
      start_sec: ev.start_sec, end_sec: ev.end_sec, start: ev.start, end: ev.end
    }
    ev.label = String(patch?.label ?? '')
    ev.event_type = patch?.event_type ?? ev.event_type
    ev.summary = String(patch?.summary ?? '')
    ev.start_sec = start
    ev.end_sec = end
    ev.start = secToTs(start)
    ev.end = secToTs(end)
    try {
      await projectData.saveEvents(pid.value, events.value)
      toast('已保存')
      await load({ silent: true })
      return true
    } catch (e) {
      Object.assign(ev, prev)
      toast(e?.message || '保存失败', 'err')
      return false
    }
  }

  onMounted(() => { load(); loadCutting() })
  const offJobDone = onJobDone((job) => {
    if (String(job?.project) === String(pid.value)) load({ silent: true })
  })
  onUnmounted(offJobDone)

  return {
    project, projectDataRef, sourceUrl, loading, loadError, load,
    events, clips, uncutEvents, uncutCount, clipCount, eventCount, showEmptyAll,
    selected, selectedEvent, selectedClip, selectedEventRank,
    selectEvent, selectClip, handleSelect,
    outBusy, busy,
    cutting, cuttingLoaded, cuttingSaving, cuttingError, loadCutting, saveCutting,
    saveEvent
  }
}
