/**
 * 卡片聚光（v9 质感层）：指针扫到哪张卡，哪张卡的表面就有一团跟着指针走的柔光。
 *
 * # 为什么是「一个全局监听 + 写 CSS 变量」，而不是给每张卡挂指令
 *
 * 卡片在全站到处都是（`.card` / `.pcard`），逐个挂 `v-spot` 要改几十处模板；
 * 而效果本身只需要**一个** `pointermove`（passive）+ 一次 `requestAnimationFrame`。
 * 这里把指针位置换算成「相对那张卡左上角的像素」写进 `--mx` / `--my`，
 * 剩下的交给 app.css 里那条 `radial-gradient(… at var(--mx) var(--my) …)`。
 *
 * # 三条约束
 *
 * 1. **不碰布局**：只写内联自定义属性，不改 class、不改尺寸 —— 卡片不需要 `position:relative`，
 *    所以不会影响任何绝对定位的子元素。
 * 2. **默认值在 CSS 里逐卡声明**（`.card { --mx:-999px }`）：自定义属性会继承，
 *    嵌套卡片若不自己声明就会继承外层的坐标、在没指针时也亮一团错位的光。
 * 3. **尊重「减少动态效果」**：系统开着就直接不装。
 *
 * @param {Document} [doc] 便于测试注入，默认 `document`
 * @returns {() => void} 卸载函数
 */
const TARGET = '.card, .pcard, [data-spot]'

export function installSpotlight(doc = document) {
  const win = doc.defaultView || window
  const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)')
  if (reduced?.matches) return () => {}

  /** 当前被照着的那张卡（换卡时要把上一张的坐标清掉，否则光会钉在原地） */
  let active = null
  let raf = 0
  /** 最近一次指针事件（rAF 里再读，避免每个事件都量一次布局） */
  let last = null

  function clear(el) {
    if (!el) return
    el.style.removeProperty('--mx')
    el.style.removeProperty('--my')
  }

  function apply() {
    raf = 0
    if (!last) return
    const el = last.target?.closest?.(TARGET) || null
    if (el !== active) {
      clear(active)
      active = el
    }
    if (!el) return
    const rect = el.getBoundingClientRect()
    el.style.setProperty('--mx', `${Math.round(last.x - rect.left)}px`)
    el.style.setProperty('--my', `${Math.round(last.y - rect.top)}px`)
  }

  function onMove(e) {
    // 触屏没有"悬停"，手指划过时让整面墙跟着闪反而像卡顿
    if (e.pointerType === 'touch') return
    last = { target: e.target, x: e.clientX, y: e.clientY }
    if (!raf) raf = win.requestAnimationFrame(apply)
  }

  function onLeave() {
    if (raf) win.cancelAnimationFrame(raf)
    raf = 0
    last = null
    clear(active)
    active = null
  }

  doc.addEventListener('pointermove', onMove, { passive: true })
  doc.documentElement.addEventListener('pointerleave', onLeave)
  win.addEventListener('blur', onLeave)

  return () => {
    doc.removeEventListener('pointermove', onMove)
    doc.documentElement.removeEventListener('pointerleave', onLeave)
    win.removeEventListener('blur', onLeave)
    onLeave()
  }
}
