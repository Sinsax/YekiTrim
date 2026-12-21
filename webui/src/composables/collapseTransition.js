/**
 * 折叠区过渡钩子（v12）：给 v-show + <Transition> 的块按真实内容高度做动画。
 * 为什么不直接写 max-height：固定上界（如 1600px）比内容高很多时，前几十毫秒高度
 * 几乎不动，只剩透明度在变；这里先量 scrollHeight，再在下一帧改为 0 / 目标高度。
 * CSS 侧只负责 transition:height + opacity，结束后 Vue 调 after 钩子清掉内联样式。
 */
export function useCollapseTransition() {
  return {
    onBeforeEnter(el) {
      el.style.height = '0px'
      el.style.opacity = '0'
    },
    onEnter(el) {
      requestAnimationFrame(() => {
        el.style.height = `${el.scrollHeight}px`
        el.style.opacity = '1'
      })
    },
    onAfterEnter(el) {
      el.style.height = ''
      el.style.opacity = ''
    },
    onBeforeLeave(el) {
      el.style.height = `${el.scrollHeight}px`
      el.style.opacity = '1'
    },
    onLeave(el) {
      requestAnimationFrame(() => {
        el.style.height = '0px'
        el.style.opacity = '0'
      })
    },
    onAfterLeave(el) {
      el.style.height = ''
      el.style.opacity = ''
    }
  }
}
