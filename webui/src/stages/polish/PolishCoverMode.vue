<template>
  <div class="cover-mode" data-cap="polish.cover">
    <div class="card mode-head">
      <b>封面设计</b>
      <span class="muted small">封面标题 / 背景 / 图层；保存后产物会更新</span>
    </div>
    <CoverDesigner :dir="dir" :pid="pid" @changed="(v) => emit('changed', v)" />
  </div>
</template>

<script setup>
/** 精修封面模式（S4）：整块 CoverDesigner（原样复用，不塞进 320px dock）。 */
import CoverDesigner from '../../components/CoverDesigner.vue'
defineProps({
  pid: { type: [String, Number], required: true },
  dir: { type: String, required: true }
})
const emit = defineEmits(['changed'])
</script>

<style scoped>
.cover-mode { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.mode-head { display: flex; align-items: baseline; gap: 10px; padding: 10px 14px; }
</style>
