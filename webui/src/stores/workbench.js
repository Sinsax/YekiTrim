// 工作台全局状态：项目列表 + 侧栏（展开/过滤）+ 每项目最小摘要。
//
// 设计（对齐 docs/plan/stage-workbench-redesign-2026-12-25.md §5.2）：
// - 列表来自 `GET /api/projects`（只含本人项目）；
// - 侧栏 / 首页只要**计数摘要**（`wb.summaries`）——不存 events/clips/polishMap 这些
//   阶段 manifest；三个阶段的 composable 各自读自己的 manifest；
// - 任务完成后 App.vue 只刷新项目列表与这份摘要（不再全量 invalidate 阶段数据）。
import { computed, reactive } from 'vue'
import { api } from '../api/client'
import { projectData } from '../api/projectData'
// 事件↔片段对应关系**只有一份判据**（utils.js::clipMatchesEvent = Rust cutting::foreign_clip_conflict）。
// ⚠️ 方向只能是 stores → utils（utils 不许 import stores）。
import { uncutEventsOf as uncutEventsBetween } from '../utils'

const LS_LAST = 'yekitrim.wb.last'
const LS_EXPANDED = 'yekitrim.wb.expanded'

function readLast() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_LAST) || 'null')
    return raw && typeof raw === 'object' ? raw : { pid: null, step: null }
  } catch {
    return { pid: null, step: null }
  }
}

function readExpanded() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_EXPANDED) || '[]')
    return Array.isArray(raw) ? raw.map(String) : []
  } catch {
    return []
  }
}

export const wb = reactive({
  projects: [],
  loading: false,
  error: '',
  filter: '',
  expanded: readExpanded(),
  last: readLast(),
  /** pid → 项目列表 / 首页统计需要的最小摘要（只有计数，不含阶段 manifest） */
  summaries: {}
})

/** 正在飞的那次请求。**单飞（single-flight）**：这个接口对每个项目都要读
 *  `yekitrim.toml` + 扫一遍产物目录，项目在网络盘上时一次要几百毫秒到几秒；
 *  而任务结束、页面挂载、各视图初始化都会同时来一发 —— 不去重就会成串地打
 *  （实测服务器日志里 1 秒内 52 次），把服务端的线程全占住。
 *  并发的调用共享同一个请求，完成后再放行下一次。 */
let inflight = null

export function loadProjects() {
  if (inflight) return inflight
  wb.loading = true
  wb.error = ''
  inflight = api('/api/projects')
    .then((d) => {
      wb.projects = Array.isArray(d?.projects) ? d.projects : []
      return wb.projects
    })
    .catch((e) => {
      wb.error = e?.message || '读取项目列表失败'
      // ⚠️ **保留上一份快照**：读失败 ≠ 没有项目。清空会让侧栏与首页一起退化成
      // 「还没有项目：去首页「新增项目」」的假空态（首次就读失败时本来就是 []）。
      return wb.projects
    })
    .finally(() => {
      wb.loading = false
      inflight = null
    })
  return inflight
}

export function projectById(pid) {
  if (pid == null) return null
  return wb.projects.find((p) => String(p.id) === String(pid)) || null
}

/**
 * 侧栏项目排序：**最新加入的在最上面**（用户口径 2026-10-06：「更改左侧项目列表，
 * 默认新的在上面 / 最新加入的项目在上面」）。
 *
 * ⚠️ 服务端 `GET /api/projects` 是 `ORDER BY id`（**老的在前面**，`db.rs::list_projects`），
 * 这里必须自己翻过来 —— 别去改服务端：那条顺序还喂着别处（工作台卡片、CLI 列表），
 * 用户要的是**侧栏**这一处。
 * 排序键：`created_at` 降序（"最新加入"），同一秒（或老项目没有这个字段）时用 `id` 降序兜底 ——
 * 两个键都是"越新越大"，方向一致，不会出现顺序抖动。
 * ⚠️ 侧栏那枚**短标识**（`projectLabels`，`SideNav.vue`）刻意按 `id` 升序算 —— 列表顺序怎么变，
 * 每个项目的标识都不许跟着变（否则"项目 3"会变成另一个项目）。
 */
export function sortProjectsNewestFirst(list) {
  return [...(list || [])].sort((a, b) => {
    const ca = Number(a?.created_at) || 0
    const cb = Number(b?.created_at) || 0
    if (ca !== cb) return cb - ca
    return (Number(b?.id) || 0) - (Number(a?.id) || 0)
  })
}

/** 侧栏过滤后的项目（名称/房间前缀匹配；**最新加入的在前**）。 */
export const filteredProjects = computed(() => {
  const kw = wb.filter.trim().toLowerCase()
  const list = kw
    ? wb.projects.filter(
        (p) =>
          String(p.name || '').toLowerCase().includes(kw) ||
          String(p.room || '').toLowerCase().includes(kw)
      )
    : wb.projects
  return sortProjectsNewestFirst(list)
})

export function isExpanded(pid) {
  return wb.expanded.includes(String(pid))
}

export function toggleExpand(pid) {
  const key = String(pid)
  const i = wb.expanded.indexOf(key)
  if (i >= 0) wb.expanded.splice(i, 1)
  else wb.expanded.push(key)
  localStorage.setItem(LS_EXPANDED, JSON.stringify(wb.expanded))
}

export function rememberLast(pid, step) {
  if (pid) wb.last = { pid: String(pid), step: step || wb.last.step || 'prepare' }
  else if (step) wb.last = { ...wb.last, step }
  localStorage.setItem(LS_LAST, JSON.stringify(wb.last))
}

/** `/` 的 redirect 目标。 */
export function lastPath() {
  if (wb.last?.pid && projectById(wb.last.pid)) {
    return `/p/${encodeURIComponent(wb.last.pid)}/${wb.last.step || 'prepare'}`
  }
  return '/workbench'
}

// ---- per-project 最小摘要（侧栏 / 首页统计用）----
//
// ⚠️ 只存**计数**：status / events / clips / polishMap 的原文是各阶段 manifest，
// 由 `stages/{prepare,slices,polish}` 的 composable 自读（S5b 拆掉了 wb.cache 的四阶段聚合）。
// 读失败保留旧摘要（读失败 ≠ 0 个片段），原因记在 `error` 上。

function blankSummary() {
  return {
    loaded: false,   // 至少成功拿到过一次项目状态（旧 cache.status 的「已加载」语义）
    loading: false,
    stale: false,    // 在飞时又被要求刷新 → 这一轮落地后立刻再拉一轮
    error: '',
    clips: 0,        // 片段总数
    uncut: 0,        // 未切事件数（utils.uncutEventsOf 同一判据）
    polished: 0,     // 已出片（rendered）的片段数
    exported: 0      // 已出片或出过封面的片段数（rendered || cover）
  }
}

export function summaryOf(pid) {
  const key = String(pid)
  if (!wb.summaries[key]) wb.summaries[key] = blankSummary()
  return wb.summaries[key]
}

/**
 * `stageInfo(project, detail)` 的 detail 只读 `.clips.length` / `.uncutEvents.length` /
 * `.polishedCount`。摘要只有计数，这里给只读的 length 形状 —— 别把阶段数组搬回共享层。
 */
export function summaryDetailOf(pid) {
  const s = summaryOf(pid)
  if (!s.loaded) return null
  return { clips: { length: s.clips }, uncutEvents: { length: s.uncut }, polishedCount: s.polished }
}

const summaryInflight = new Map()

/**
 * 拉一份项目摘要（**单飞**：同 pid 在飞时共享同一个 promise）。
 *
 *  - `force` 时即使已加载也重拉；在飞时撞上 force → 标 `stale`，这一轮落地后再补一轮
 *    （任务结束撞上在飞请求时，旧响应不能盖掉新状态）；
 *  - 四条请求各自记失败：失败的那一条**不覆盖已有计数**（读失败 ≠ 空态）；
 *  - 不是 force 且已加载 → 直接用摘要（侧栏 / 首页不要为徽标反复打请求）。
 */
export async function loadProjectSummary(pid, { force = false } = {}) {
  const key = String(pid)
  const s = summaryOf(key)
  if (s.loading) {
    if (force) s.stale = true
    return summaryInflight.get(key) || s
  }
  if (!force && s.loaded) return s

  s.loading = true
  s.stale = false
  s.error = ''
  let failed = ''
  const noteFail = (what, e) => { failed = failed || (what + '：' + (e?.message || '读取失败')) }

  const run = (async () => {
    const [status, events, clips, polish] = await Promise.all([
      projectData.status(key, '读取项目状态').catch((e) => { noteFail('状态', e); return null }),
      projectData.events(key, '读取事件列表').catch((e) => { noteFail('事件', e); return null }),
      projectData.clips(key, '读取切片列表').catch((e) => { noteFail('片段', e); return null }),
      projectData.polishMap(key, '读取精修状态').catch((e) => { noteFail('精修', e); return null })
    ])
    if (status) s.loaded = true
    const ev = events ? (events.events || []) : null
    const cl = Array.isArray(clips) ? clips : null
    const pl = Array.isArray(polish) ? polish : null
    if (cl) {
      s.clips = cl.length
      if (ev) s.uncut = uncutEventsBetween(ev, cl).length
    }
    if (pl) {
      s.polished = pl.filter((p) => p.rendered).length
      if (cl) {
        const byDir = {}
        pl.forEach((p) => { byDir[p.dir] = p })
        s.exported = cl.filter((x) => {
          const m = byDir[x.dir]
          return !!(m && (m.rendered || m.cover))
        }).length
      }
    }
    s.error = failed
    return s
  })().catch((e) => {
    s.error = failed || (e?.message || '读取项目摘要失败')
    return s
  }).finally(() => {
    s.loading = false
    summaryInflight.delete(key)
  })

  summaryInflight.set(key, run)
  await run
  // 期间被 force 过 → 这一轮已经过期，立刻再拉一轮（避免"刷新了但界面还是旧的"）
  if (s.stale) {
    s.stale = false
    return loadProjectSummary(key, { force: true })
  }
  return s
}

/**
 * 移除项目登记（**不动磁盘上的任何文件**），然后刷新列表。
 *
 * 名字叫 remove 而不是 delete：服务端只把登记从列表里去掉，目录里一个文件都不动。
 */
export async function removeProject(pid) {
  await api('/api/projects/' + encodeURIComponent(pid), { method: 'DELETE' })
  forgetProject(pid)
  await loadProjects()
}

export async function removeProjectSource(pid) {
  const r = await api('/api/projects/' + encodeURIComponent(pid) + '/source', { method: 'DELETE' })
  await loadProjects()
  return r
}

/**
 * 丢掉某个项目的**前端本地痕迹**（项目已被移除时调，见 `removeProject`）。
 *
 * 服务器那边只删了一行登记，而前端有三处按 pid 存的东西会永远留着：
 * ① `wb.summaries[pid]` —— per-pid 摘要（`loadProjectSummary` 命中 `loaded` 就直接返回，
 *    是个不会自己过期的快照）；② `yekitrim.wb.expanded`；③ `yekitrim.wb.last`（`/` 的回落目标）。
 * ③ 目前靠 `lastPath()` 里的 `projectById` 守卫兜住才没炸，但那只是"看不见的错"，
 * 本地存储里一直躺着指向已移除项目的 pid。精修页还有一份 `yekitrim.polish.last.<pid>`。
 *
 * ⚠️ 项目 id 是 `INTEGER PRIMARY KEY AUTOINCREMENT`，SQLite 保证不会复用，
 * 所以这些残留不会"串到别的项目上"—— 清掉是为了不留垃圾，不是为了防串号。
 */
export function forgetProject(pid) {
  if (pid == null || pid === '') return
  const key = String(pid)
  delete wb.summaries[key]
  const i = wb.expanded.indexOf(key)
  if (i >= 0) {
    wb.expanded.splice(i, 1)
    localStorage.setItem(LS_EXPANDED, JSON.stringify(wb.expanded))
  }
  if (String(wb.last?.pid || '') === key) {
    wb.last = { pid: '', step: wb.last?.step || 'prepare' }
    localStorage.setItem(LS_LAST, JSON.stringify(wb.last))
  }
  try { localStorage.removeItem('yekitrim.polish.last.' + key) } catch (e) { /* 隐私模式下会抛，忽略 */ }
}
