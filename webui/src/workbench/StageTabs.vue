<template>
  <nav class="stage-tabs" aria-label="阶段">
    <router-link
      v-for="(s, i) in tabs"
      :key="s.key"
      :to="s.to"
      class="stage-tab"
      :class="{ on: s.key === stage }"
      :aria-current="s.key === stage ? 'page' : undefined"
      :title="s.tech"
    >
      <span class="stage-tab-no" aria-hidden="true">{{ i + 1 }}</span>{{ s.name }}
    </router-link>
  </nav>
</template>

<script setup>
/**
 * 阶段页签（S1）：标签唯一来源 = utils.js::STEPS，当前阶段唯一来源 = route.meta.stage。
 *
 * 三个 stage-* 路由都在 router.js 里：/p/:pid/{prepare,slices,polish}。
 */
import { computed } from 'vue'
import { STEPS } from '../utils'

const props = defineProps({
  stage: { type: String, default: '' },
  pid: { type: [String, Number], required: true }
})

function targetOf(key) {
  const params = { pid: props.pid }
  if (key === 'prepare') return { name: 'stage-prepare', params }
  if (key === 'slices') return { name: 'stage-slices', params }
  return { name: 'stage-polish', params }
}

const tabs = computed(() => STEPS.map((s) => ({ ...s, to: targetOf(s.key) })))
</script>

<style scoped>
 .stage-tabs { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: var(--r-full);
   background: var(--bg-soft); border: 1px solid var(--line-soft); max-width: 100%; overflow-x: auto;
   /* ⚠️ crumbs 是 flex：不加 flex:none 时会被 .crumb-source 挤到 111px（1024 实测只剩第一颗页签） */
   flex: 0 0 auto; }
.stage-tab { display: inline-flex; align-items: center; gap: 5px; padding: 4px 12px; border-radius: var(--r-full);
  color: var(--ink-dim); font-size: 12.5px; line-height: 1.5; text-decoration: none; white-space: nowrap;
  transition: color var(--dur-fast) var(--ease), background-color var(--dur-fast) var(--ease); }
.stage-tab:hover { color: var(--ink); background: var(--card); }
.stage-tab.on { background: var(--card); color: var(--pink-text); font-weight: 600; box-shadow: var(--e-1); }
.stage-tab-no { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px;
  border-radius: var(--r-full); border: 1px solid var(--line); font-size: 10px; line-height: 1;
  color: var(--ink-faint); font-variant-numeric: tabular-nums; }
.stage-tab.on .stage-tab-no { border-color: var(--main); color: var(--pink-text); background: var(--main-soft); }
</style>
