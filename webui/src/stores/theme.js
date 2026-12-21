// 主题（扁平浅色 / 扁平暗色）。
//
// 设计要点：
// 1. **首帧必须已定**：data-theme 要挂到 <html>，且在 Vue 挂载前设好。
//    main.js 在其它 import 前引入本模块，模块初始化时同步写 DOM。
// 2. **系统偏好作为默认**：没手动选过时跟随 prefers-color-scheme，系统切换实时跟随。
// 3. 用户手动选过之后，系统偏好不再覆盖（存 'light' / 'dark'）。
// 4. **切换动画**：支持 View Transition 的浏览器用圆形揭示（tokens.css 定义关键帧），
//    不支持或开启“减少动态效果”时直接切换，保证功能不受影响。

import { nextTick, reactive } from 'vue'

const LS_THEME = 'yekitrim.ui.theme'
const metaColor = (mode) => (mode === 'dark' ? '#202020' : '#F8F8F0')

const mq = (() => {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)')
  } catch {
    return null
  }
})()

/** 读用户的选择；没存过返回 null（表示“跟随系统”） */
function readTheme() {
  try {
    const v = localStorage.getItem(LS_THEME)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

/** 实际生效的主题 = 用户选择 ?? 系统偏好 ?? 亮色 */
function resolve() {
  const saved = readTheme()
  if (saved) return saved
  return mq && mq.matches ? 'dark' : 'light'
}

/** 写到 <html data-theme>；同时同步 <meta name="theme-color">（移动端地址栏） */
function apply(mode) {
  const el = document.documentElement
  el.setAttribute('data-theme', mode)
  el.style.colorScheme = mode
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', metaColor(mode))
}

const initial = resolve()
apply(initial)   // 同步执行，早于 Vue 挂载 —— 不闪白

export const ui = reactive({
  theme: initial,
  themeIsManual: readTheme() !== null
})

let revealSeq = 0

function prefersReducedMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

/** 从点击位置（键盘触发时从按钮中心）计算揭示圆的起点；拿不到就用视口中心 */
function revealPoint(origin) {
  const w = window.innerWidth || 1280
  const h = window.innerHeight || 720
  if (origin && typeof origin === 'object') {
    const keyboard = origin.detail === 0
    const el = origin.currentTarget || origin.target
    if (keyboard && el && typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect()
      if (r.width || r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }
    if (Number.isFinite(origin.clientX) && Number.isFinite(origin.clientY) && (origin.clientX || origin.clientY)) {
      return { x: origin.clientX, y: origin.clientY }
    }
  }
  return { x: w / 2, y: h / 2 }
}

/** 写入内存状态 + DOM + 本地偏好（不触发动画） */
function commit(next, remember) {
  ui.theme = next
  ui.themeIsManual = remember
  apply(next)
  try {
    if (remember) localStorage.setItem(LS_THEME, next)
    else localStorage.removeItem(LS_THEME)
  } catch {}
}

/** 统一改色入口：需要时包一层 View Transition 圆形揭示 */
function changeTheme(next, remember, origin) {
  if (next === ui.theme) {
    // 已是目标主题时仍要记住“手动选择”的语义（跟随系统切回同色），但不做无意义动画
    if (ui.themeIsManual !== remember) commit(next, remember)
    return
  }
  const root = document.documentElement
  const canReveal = typeof document.startViewTransition === 'function' && !prefersReducedMotion()
  if (!canReveal) {
    commit(next, remember)
    return
  }
  const seq = ++revealSeq
  const { x, y } = revealPoint(origin)
  const w = window.innerWidth || 1280
  const h = window.innerHeight || 720
  const radius = Math.ceil(Math.hypot(Math.max(x, w - x), Math.max(y, h - y)))
  root.style.setProperty('--theme-vt-x', `${Math.round(x)}px`)
  root.style.setProperty('--theme-vt-y', `${Math.round(y)}px`)
  root.style.setProperty('--theme-vt-r', `${radius}px`)
  root.dataset.themeReveal = 'running'
  let vt
  try {
    vt = document.startViewTransition(async () => {
      commit(next, remember)
      await nextTick()
      // 让 Vue 的图标/文案先一起进入新快照，再结束回调
    })
  } catch {
    commit(next, remember)
    root.removeAttribute('data-theme-reveal')
    return
  }
  vt.finished.catch(() => {}).finally(() => {
    if (seq !== revealSeq) return   // 用户快速连点时只清最后一次
    root.removeAttribute('data-theme-reveal')
    root.style.removeProperty('--theme-vt-x')
    root.style.removeProperty('--theme-vt-y')
    root.style.removeProperty('--theme-vt-r')
  })
}

/** 切到指定主题并记为用户选择 */
export function setTheme(mode, origin) {
  const m = mode === 'dark' ? 'dark' : 'light'
  changeTheme(m, true, origin)
}

/** 在浅/暗之间切换；可传入 click 事件作为揭示起点 */
export function toggleTheme(origin) {
  setTheme(ui.theme === 'dark' ? 'light' : 'dark', origin)
}

/** 交还给系统偏好（清掉手动选择）。
 *  ⚠️ 不能走 setTheme()：它会把值写回 localStorage，用户下次会被锁在手动档。 */
export function followSystemTheme() {
  const m = mq && mq.matches ? 'dark' : 'light'
  changeTheme(m, false)
}

// 系统偏好变化：仅在用户没手动选过时跟随，也走圆形揭示
if (mq) {
  const onChange = (e) => {
    if (ui.themeIsManual) return
    changeTheme(e.matches ? 'dark' : 'light', false)
  }
  if (mq.addEventListener) mq.addEventListener('change', onChange)
  else if (mq.addListener) mq.addListener(onChange)
}
