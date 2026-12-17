/**
 * 数字滚动（v9 质感层）：读数从旧值滚到新值，而不是"啪"地跳过去。
 *
 * 只对**纯数字**生效 —— `—`、`1.2 GB`、`12/30` 这类带格式的字符串原样透传
 * （把 "1.2 GB" 拆开滚没有意义，而 `—` 表示"还没读到"，滚一个假数字反而是误导）。
 *
 * @param {() => number|string} source 取值函数（传 getter 而不是 ref：调用方多半要 `() => props.value`）
 * @param {{duration?: number}} [opts] 时长（毫秒），默认 640
 * @returns {import('vue').Ref<number|string>} 用来渲染的读数
 */
import { onBeforeUnmount, ref, watch } from 'vue'

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3)

/** 只有有限数字才滚；其余（字符串 / NaN / Infinity）一律透传 */
const asNumber = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function useCountUp(source, { duration = 640 } = {}) {
  // 首次挂载的数字从 0 起滚（所以初值给 0，而不是真实值）；非数字直接透传
  const initial = source()
  const shown = ref(asNumber(initial) === null ? initial : 0)
  const reduced = typeof window !== 'undefined'
    && !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  let raf = 0

  function stop() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  function run(from, to) {
    stop()
    if (reduced || from === to) {
      shown.value = to
      return
    }
    const start = performance.now()
    const step = (now) => {
      const p = Math.min(1, (now - start) / duration)
      shown.value = p >= 1 ? to : Math.round(from + (to - from) * easeOutCubic(p))
      raf = p >= 1 ? 0 : requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
  }

  watch(source, (next) => {
    const to = asNumber(next)
    if (to === null) {
      // 非数字：立刻透传（不做任何过渡），也把在飞的动画停掉
      stop()
      shown.value = next
      return
    }
    // 首次挂载从 0 起滚；之后从**当前显示值**接着滚（中途又变了也不跳回起点）
    const from = asNumber(shown.value) ?? 0
    run(from, to)
  }, { immediate: true })

  onBeforeUnmount(stop)
  return shown
}
