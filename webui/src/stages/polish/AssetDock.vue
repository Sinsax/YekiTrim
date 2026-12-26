<template>
  <section class="card rail-card asset-dock">
    <div class="rail-head">
      <h2 class="rail-h">素材库</h2>
      <span class="muted small">4 类</span>
    </div>
    <div class="asset-tabs">
      <button
        v-for="t in TABS"
        :key="t.key"
        class="mini-btn asset-tab"
        type="button"
        :title="'打开素材库 · ' + t.label"
        @click="open(t.key)"
      >{{ t.label }}</button>
    </div>
    <button class="mini-btn rail-link" type="button" @click="open('')">打开素材库</button>

    <AppModal :show="show" title="素材库" wide @close="show = false">
      <AssetLibrary ref="libRef" :is-admin="admin" :pid="pid" />
    </AppModal>
  </section>
</template>

<script setup>
/**
 * 精修工作台左 rail 的 AssetDock（S4）：接现有素材库（同一服务、同一组件）。
 * 4 个类型入口 = 打开同一素材库 modal 并切到对应 kind（openKind 会强制展开，
 * 不能沿用首页 disclosure 的收起态）。
 */
import { computed, nextTick, ref } from 'vue'
import AppModal from '../../components/AppModal.vue'
import AssetLibrary from './AssetLibrary.vue'
import { isAdmin } from '../../stores/auth'

defineProps({
  pid: { type: [String, Number], default: '' }
})

const TABS = [
  { key: 'video', label: '视频' },
  { key: 'sticker', label: '贴纸' },
  { key: 'sfx', label: '音效' },
  { key: 'font', label: '字体' }
]
const show = ref(false)
const libRef = ref(null)
const admin = computed(() => isAdmin())

async function open(kind) {
  show.value = true
  await nextTick()
  libRef.value?.openKind?.(kind)
}
</script>

<style scoped>
.rail-card { padding: 12px 14px; }
.rail-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 8px; }
.rail-h { margin: 0; font-size: 12.5px; font-weight: 700; color: var(--ink-dim); }
.asset-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
.asset-tab { justify-content: center; padding: 3px 4px; font-size: 11.5px; }
.rail-link { width: 100%; justify-content: center; margin-top: 6px; }
</style>
