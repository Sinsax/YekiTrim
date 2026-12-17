<template>
  <!-- ⚠️ 定位与堆叠**只有 app.css 一份**（`.toast-wrap` + `.toast`）。
       这里曾经也写了一遍 `.toast`（卡片底/边距），而全局那份带着 `position:fixed; left:50%` ——
       两套各覆盖一半属性，子元素仍是 fixed、脱离容器的 flex 流，多条消息会全部叠在屏幕中央。 -->
  <TransitionGroup
    name="toast"
    tag="div"
    class="toast-wrap"
    aria-live="polite"
    aria-atomic="false"
    @before-leave="pinLeavingToast"
  >
    <div
      v-for="t in toastState.items"
      :key="t.id"
      class="toast"
      :class="t.type"
      :role="t.type === 'err' ? 'alert' : 'status'"
    >{{ t.message }}</div>
  </TransitionGroup>
</template>

<script setup>
import { toastState } from '../stores/toast'

// Leave 时先把 toast 钉在当前位置再脱离文档流（.toast-leave-active 是 position:fixed）：
// 否则 flex 列会把脱离流的唯一子项摆到列首，关闭的瞬间会跳一下。宽度也钉住，免得
// shrink-to-fit 把换行文案挤窄。
// ⚠️ 必须用**视口坐标**（fixed），不是相对父容器的 top：≤760px 时 .toast-wrap 改成 bottom
//    锚定，离开项 absolute 后父容器会塌缩 —— 相对父容器的 top 会让离开项下跳约 47px、甚至跌出视口。
function pinLeavingToast(el) {
  const rect = el.getBoundingClientRect()
  el.style.left = `${rect.left}px`
  el.style.top = `${rect.top}px`
  el.style.right = 'auto'
  el.style.width = `${rect.width}px`
}
</script>

<style scoped>
/* 进入 / 离开 / 剩余项位移：过渡类由 <TransitionGroup name="toast"> 加在 .toast 上。
   全局 .toast 的 toast-in 关键帧会和 enter 过渡同时改 opacity/transform，所以在这里关掉；
   定位 / 语义色 / 堆叠仍只在 app.css。 */
.toast { animation:none; }
.toast-move,
.toast-enter-active,
.toast-leave-active { transition:opacity var(--dur-base) var(--ease-out), transform var(--dur-base) var(--ease-out); }
.toast-enter-from { opacity:0; transform:translateY(-6px); }
.toast-leave-to { opacity:0; transform:translateY(-6px) scale(.98); }
/* 离开项脱离文档流 → 剩余项立即上移，走 .toast-move 的位移过渡。
   ⚠️ 必须 fixed + 视口坐标（left/top/width 由 before-leave 钉住）：窄屏 wrap 是 bottom 锚定、
   高度会塌缩，用父容器坐标会下跳。 */
.toast-leave-active { position:fixed; pointer-events:none; }
@media (prefers-reduced-motion: reduce) {
  .toast-move, .toast-enter-active, .toast-leave-active { transition:none; }
}
</style>
