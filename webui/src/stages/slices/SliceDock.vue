<template>
  <section class="cut-settings" data-cap="slices.settings">
    <h2 class="dock-h">阶段设置 · 剪出</h2>
    <p class="hint">写入本工程 <span class="mono">yekitrim.toml</span> 的 <span class="mono">[cutting]</span>。</p>
    <p v-if="cuttingError" class="dock-err">剪出设置读取失败：{{ cuttingError }}</p>
    <label>输出目录
      <input v-model="cuttingForm.output_dir" type="text" placeholder="./output">
    </label>
    <label class="check-line">
      <input v-model="cuttingForm.overwrite" type="checkbox">
      覆盖已有文件
    </label>
    <button
      class="btn btn-primary dock-save"
      type="button"
      :disabled="cuttingSaving || !!cuttingError || !cuttingLoaded"
      @click="submitCutting"
    >{{ cuttingSaving ? '保存中…' : '保存剪出设置' }}</button>
  </section>
</template>

<script setup>
/**
 * 切片阶段「剪出」设置表单（P1 弹窗内使用）：
 * 只保留 cutting（output_dir / overwrite）项目级设置；
 * 事件属性编辑统一走卡片墙上的「编辑」弹窗，不再另写第二套表单。
 */
import { reactive, watch } from 'vue'

const props = defineProps({
  cutting: { type: Object, required: true },
  cuttingLoaded: { type: Boolean, default: false },
  cuttingSaving: { type: Boolean, default: false },
  cuttingError: { type: String, default: '' }
})
const emit = defineEmits(['save-cutting'])

const cuttingForm = reactive({ output_dir: './output', overwrite: false })
watch(() => props.cutting, (c) => {
  if (!c) return
  cuttingForm.output_dir = c.output_dir ?? './output'
  cuttingForm.overwrite = !!c.overwrite
}, { immediate: true, deep: true })

function submitCutting() {
  emit('save-cutting', { output_dir: cuttingForm.output_dir, overwrite: !!cuttingForm.overwrite })
}
</script>

<style scoped>
.cut-settings { display: flex; flex-direction: column; gap: 6px; }
.dock-h { margin: 0 0 4px; font-size: 13px; font-weight: 700; color: var(--ink-dim); }
.cut-settings label { font-size: 12px; color: var(--ink-dim); margin-top: 4px; }
.dock-save { width: 100%; justify-content: center; margin-top: 8px; }
.check-line { display: flex; align-items: center; gap: 6px; }
.check-line input[type="checkbox"] { width: auto; flex: none; margin: 0; }
.dock-err { font-size: 12px; color: var(--red-deep); margin: 0; }
.hint { font-size: 12px; color: var(--ink-dim); margin: 0; }
</style>
