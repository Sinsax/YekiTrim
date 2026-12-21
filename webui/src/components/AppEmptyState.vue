<template>
  <div class="empty-state card card-blk">
    <div v-if="icon" class="es-icon"><Icon :name="icon" :size="22" /></div>
    <b class="es-title">{{ title }}</b>
    <p v-if="description" class="es-desc">{{ description }}</p>
    <div v-if="primary || secondary" class="es-actions">
      <router-link v-if="primaryTo" class="btn btn-primary" :to="primaryTo">{{ primary }}</router-link>
      <button v-else-if="primary" class="btn btn-primary" @click="$emit('primary')">{{ primary }}</button>
      <router-link v-if="secondaryTo" class="btn" :to="secondaryTo">{{ secondary }}</router-link>
      <button v-else-if="secondary" class="btn" @click="$emit('secondary')">{{ secondary }}</button>
    </div>
  </div>
</template>

<script setup>
// 统一空态：无项目 / 项目 404 / 无可用来源 / 无片段 / 未初始化。
// 只负责"长什么样"；点哪个动作由父层给 to 或监听 primary/secondary 事件。
import Icon from './Icon.vue'

defineProps({
  icon: { type: String, default: '' },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  primary: { type: String, default: '' },
  secondary: { type: String, default: '' },
  primaryTo: { type: [String, Object], default: '' },
  secondaryTo: { type: [String, Object], default: '' }
})
defineEmits(['primary', 'secondary'])
</script>

<style scoped>
.empty-state {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  max-width: 560px;
  margin: 36px auto;
  padding: 30px 28px;
  text-align: center;
  animation: es-rise var(--dur-lg) var(--ease-out) backwards;
  transition: border-color var(--dur-base) var(--ease), box-shadow var(--dur-base) var(--ease);
}
/* 顶部一抹橙瞳柔光：先把视线引到图标，再落到标题（z-index:-1 后垫在内容之下、卡片底图之上） */
.empty-state::before {
  content: '';
  position: absolute;
  inset: -96px 10% auto;
  height: 240px;
  z-index: -1;
  border-radius: 50%;
  background: radial-gradient(closest-side, var(--main-glow), transparent 76%);
  opacity: .55;
  pointer-events: none;
  transition: opacity var(--dur-base) var(--ease), transform var(--dur-base) var(--ease);
}
.empty-state:hover, .empty-state:focus-within {
  border-color: var(--line-strong);
  box-shadow: var(--e-2), inset 0 1px 0 var(--sheen);
}
.empty-state:hover::before, .empty-state:focus-within::before { opacity: .82; transform: scale(1.06); }
.es-icon {
  position: relative;
  width: 52px;
  height: 52px;
  margin: 0 auto 14px;
  border-radius: var(--r-full);
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--main-soft);
  color: var(--pink-text);
  box-shadow: 0 0 0 6px var(--bg-soft), var(--e-1);
  transition: transform var(--dur-base) var(--ease), box-shadow var(--dur-base) var(--ease);
}
/* 图标 halo：外环之外再垫一圈橙瞳柔光，空态的视觉焦点落在图标上 */
.es-icon::before {
  content: '';
  position: absolute;
  inset: -22px;
  z-index: -1;
  border-radius: 50%;
  background: radial-gradient(circle, var(--main-glow), transparent 70%);
  opacity: .7;
  pointer-events: none;
  animation: es-halo-in var(--dur-xl) var(--ease-out) backwards;
  transition: opacity var(--dur-base) var(--ease), transform var(--dur-base) var(--ease);
}
.empty-state:hover .es-icon, .empty-state:focus-within .es-icon {
  transform: translateY(-1px) scale(1.04);
  box-shadow: 0 0 0 6px var(--bg-soft), var(--shadow-glow);
}
.empty-state:hover .es-icon::before, .empty-state:focus-within .es-icon::before {
  opacity: 1;
  transform: scale(1.12);
}
/* 标题用 --ink 而不是 --main-deep：空态是"页面状态"，不是品牌强调；
   橙色标题在暗色底上反而会跟主按钮抢注意力。 */
.es-title { display: block; font-size: var(--fs-lg); font-weight: var(--fw-semi); color: var(--ink); line-height: 1.4; }
.es-desc { margin: 8px auto 0; max-width: 42ch; color: var(--ink-dim); font-size: var(--fs-base); line-height: 1.7; }
.es-actions {
  display: flex;
  gap: 8px;
  justify-content: center;
  flex-wrap: wrap;
  margin-top: 18px;
}
@keyframes es-rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
@keyframes es-halo-in { from { opacity: 0; transform: scale(.72); } to { opacity: .7; transform: none; } }
/* v11 扁平化：空态靠布局与图标块聚焦，不铺柔光、不拨动卡片 */
.empty-state::before, .es-icon::before { content:none; display:none; }
.empty-state:hover, .empty-state:focus-within { box-shadow:none; border-color:var(--line-strong); }
.es-icon { border-radius:12px; box-shadow:none; }
.empty-state:hover .es-icon, .empty-state:focus-within .es-icon { transform:translateY(-1px); box-shadow:none; }
</style>
