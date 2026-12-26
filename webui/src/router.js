import { createRouter, createWebHashHistory } from 'vue-router'
import { SETTINGS_SECTIONS } from './utils'
import { localNoAuth, multiUser, multiUserKnown } from './stores/health'
import { authState, isAuthed, loadMe } from './stores/auth'
import { lastPath, wb } from './stores/workbench'

// ---- 设置页：按区块拆成子页 ----
// 三块内容都在同一个 SettingsView 里（表单状态、/api/config 加载与保存都在那一个文件），靠 props.section 切；
// 拆成独立组件要额外铺一层 props/emit，收益不抵成本。子页各自带 meta.admin —— 守卫读的是**最终落到**的
// 路由（`/settings` 那条 redirect 不参与判定），它落到第一项「LLM 配置」。
// ⚠️ D2②：`admin` 位来自 `SETTINGS_SECTIONS[].adminOnly`（utils.js 唯一来源）——
// 「AI 模型」配置按账号分文件存储（users/<uid>/.yekitrim/），普通账号**应该**能配自己的；
// 「接入 / 系统」动的是部署与账本，仍然 admin-only。
const SETTINGS_ROUTES = SETTINGS_SECTIONS.map((s) => ({
  path: `/settings/${s.key}`,
  name: `settings-${s.key}`,
  meta: { admin: s.adminOnly === true, settings: true, title: s.label },
  props: { section: s.key },
  component: () => import('./views/SettingsView.vue')
}))

const routes = [
  { path: '/login', name: 'login', component: () => import('./views/LoginView.vue') },
  // 邀请码注册：与登录页一样不套壳；未登录可访问（服务端校验开关与邀请码）
  { path: '/register', name: 'register', component: () => import('./views/RegisterView.vue') },
  { path: '/', redirect: () => lastPath() },
  { path: '/workbench', name: 'workbench', component: () => import('./views/WorkbenchView.vue') },
  {
    path: '/p/:pid',
    children: [
      // S5：`/p/:pid` 不再用 current_stage 猜落点 → 上次访问的 stage（wb.last）→ 否则 prepare。
      { path: '', name: 'project-root', redirect: (to) => ({
        name: 'stage-' + (wb.last && String(wb.last.pid) === String(to.params.pid) ? (wb.last.step || 'prepare') : 'prepare'),
        params: to.params
      }) },
      { path: 'prepare', name: 'stage-prepare', meta: { stage: 'prepare' },
        component: () => import('./stages/prepare/PrepareWorkbench.vue') },
      { path: 'slices', name: 'stage-slices', meta: { stage: 'slices' },
        component: () => import('./stages/slices/SliceWorkbench.vue') },
      { path: 'polish', name: 'stage-polish', meta: { stage: 'polish' },
        component: () => import('./stages/polish/PolishWorkbench.vue') },
      { path: 'polish/:clip', name: 'stage-polish-edit', meta: { stage: 'polish' },
        component: () => import('./stages/polish/PolishWorkbench.vue') },
      { path: 'polish/:clip/cover', name: 'stage-polish-cover', meta: { stage: 'polish' },
        component: () => import('./stages/polish/PolishWorkbench.vue') },
      { path: 'polish/:clip/export', name: 'stage-polish-export', meta: { stage: 'polish' },
        component: () => import('./stages/polish/PolishWorkbench.vue') },
      { path: 'settings', name: 'project-settings', meta: { title: '项目设置' }, component: () => import('./views/ProjectSettingsView.vue') }
    ]
  },
  { path: '/ingest', name: 'ingest', component: () => import('./views/IngestView.vue') },
  { path: '/settings', redirect: () => ({ name: 'settings-' + SETTINGS_SECTIONS[0].key }) },
  ...SETTINGS_ROUTES,

  // 未知路径 → 首页
  { path: '/:pathMatch(.*)*', redirect: '/workbench' }
]

const router = createRouter({
  history: createWebHashHistory(),
  routes
})

// 全局守卫：**没有免登录分支**（服务端 §3.5.1）。启动先问一次 `/api/me`，401 → 登录页记回跳。
router.beforeEach(async (to) => {
  if (to.name === 'login' || to.name === 'register') {
    if (!authState.ready) await loadMe()
    // 邀请码注册只在**多人形态**下存在：单人时登录页不露出入口，直接敲 `#/register`
    // 也不能端出表单（老邀请码可能还躺在账本里，而单人根本没有"第二个人"这回事）。
    // 判据与登录页/设置页同源（health 缓存里的 `multi_user`），读失败 = false = 单人。
    if (to.name === 'register' && !isAuthed()) {
      await multiUser()
      if (!multiUserKnown()) return { name: 'login' }
    }
    return isAuthed() ? { path: '/workbench' } : true
  }
  if (!authState.ready) await loadMe()
  if (!isAuthed()) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.meta?.admin && authState.user?.role !== 'admin') {
    return { path: '/workbench' }
  }
  // 服务端能力位（本地免登录 / 多人开关）**必须在任何视图挂载之前**就位：视图要靠它做**首帧**决策
  // （首页默认来源、设置页标签条收缩、系统页的邀请码/配额、入库的「指派给…」……），晚一步就会先闪一下
  // 另一种布局。它有缓存（store 内 pending），所以这里 await 不会每次导航都发请求；
  // 两个位共享同一份 health 缓存，第二个 await 只是取已知值。
  await localNoAuth()
  await multiUser()
  return true
})

export default router

// ---- 懒加载 chunk 失效兜底 ----
// dist 每次构建都会换 hash 名（vite 还会清空 outDir）。浏览器里跑着旧 index 时，
// 点侧栏/按钮切到**还没加载过的**路由 → import() 去取一个已被删掉的旧 chunk → 404，
// vue-router 中止这次导航（控制台会报 "Failed to fetch dynamically imported module"），
// 表现就是「点哪个按钮都不跳转，必须手动刷新」。这里检测到就自动硬刷一次拿新构建。
//
// sessionStorage 做一次性闸门：刷新后仍失败就不再刷（避免死循环）；
// 任意一次导航成功即清除，这样下一次发版还能再自动刷。
const RELOAD_KEY = 'yekitrim.chunkReload'
const CHUNK_ERR = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload|NOT_FOUND/i

router.onError((err) => {
  const msg = String((err && err.message) || err || '')
  if (!CHUNK_ERR.test(msg)) {
    console.error('[router] 导航失败：', err)
    return
  }
  let already = false
  try { already = sessionStorage.getItem(RELOAD_KEY) === '1' } catch {}
  if (already) {
    console.error('[router] 懒加载 chunk 仍取不到（已自动刷新过一次），请手动刷新：', err)
    return
  }
  try { sessionStorage.setItem(RELOAD_KEY, '1') } catch {}
  console.warn('[router] 前端已更新，自动刷新以取新构建…')
  window.location.reload()
})

router.afterEach(() => {
  try { sessionStorage.removeItem(RELOAD_KEY) } catch {}
})
