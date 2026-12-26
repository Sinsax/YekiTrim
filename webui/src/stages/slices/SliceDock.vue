<template>
  <div class="slice-dock">
    <section class="card dock-card">
      <h2 class="dock-h">属性</h2>

      <template v-if="event">
        <div class="dock-sub">事件 #{{ event.rank }}</div>
        <form class="dock-form" @submit.prevent="submitEvent">
          <label>标题
            <input v-model="form.label" placeholder="事件标题">
          </label>
          <label>类型
            <select v-model="form.event_type">
              <option v-for="t in EVENT_TYPES" :key="t" :value="t">{{ TYPE_ZH[t] || t }}</option>
            </select>
          </label>
          <div class="row">
            <label class="flex-1 minw-120">开始（秒）
              <input v-model.number="form.start_sec" type="number" step="0.1" min="0">
            </label>
            <label class="flex-1 minw-120">结束（秒）
              <input v-model.number="form.end_sec" type="number" step="0.1" min="0">
            </label>
          </div>
          <label>详情
            <textarea v-model="form.summary" rows="3" placeholder="给片段写点备注，留空也行"></textarea>
          </label>
          <button class="btn btn-primary dock-save" type="submit">保存事件属性</button>
        </form>
      </template>

      <template v-else-if="clip">
        <div class="dock-sub">片段 {{ clip.name }}</div>
        <dl class="clip-info">
          <dt>标题</dt><dd>{{ clip.meta?.title || clip.name }}</dd>
          <dt>类型</dt><dd>{{ TYPE_ZH[clip.meta?.event_type] || clip.meta?.event_type || '—' }}</dd>
          <dt>详情</dt><dd>{{ clip.meta?.summary || '—' }}</dd>
          <dt>起止</dt><dd class="mono">{{ fmtSec(clip.meta?.original_start) }} → {{ fmtSec(clip.meta?.original_end) }}</dd>
        </dl>
        <p class="hint">片段属性是剪出时冻结的信息；要改标题/起止请选它对应的事件。</p>
      </template>

      <p v-else class="hint">在左栏未切事件池或卡片墙上选一条，这里显示它的属性。</p>
    </section>

    <section class="card dock-card" data-cap="slices.settings">
      <h2 class="dock-h">阶段设置 · 剪出</h2>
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
      <p class="hint">写入本工程 yekitrim.toml 的 [cutting]。</p>
    </section>
  </div>
</template>

<script setup>
/**
 * 切片工作台右 dock（S2）：
 * - 选中事件 → 可编辑属性（标题 / 类型 / 详情 / 起止）；选中片段 → 只读属性。
 * - 阶段设置 cutting（output_dir / overwrite）——写本工程 yekitrim.toml。
 */
import { reactive, watch } from 'vue'
import { EVENT_TYPES, TYPE_ZH } from '../../utils'

const props = defineProps({
  event: { type: Object, default: null },
  clip: { type: Object, default: null },
  cutting: { type: Object, required: true },
  cuttingLoaded: { type: Boolean, default: false },
  cuttingSaving: { type: Boolean, default: false },
  cuttingError: { type: String, default: '' }
})
const emit = defineEmits(['save-event', 'save-cutting'])

const form = reactive({ label: '', event_type: 'other', summary: '', start_sec: 0, end_sec: 0 })

watch(() => props.event, (ev) => {
  if (!ev) return
  form.label = ev.label || ''
  form.event_type = ev.event_type || 'other'
  form.summary = ev.summary || ''
  form.start_sec = Number(ev.start_sec) || 0
  form.end_sec = Number(ev.end_sec) || 0
}, { immediate: true })

const cuttingForm = reactive({ output_dir: './output', overwrite: false })
watch(() => props.cutting, (c) => {
  if (!c) return
  cuttingForm.output_dir = c.output_dir ?? './output'
  cuttingForm.overwrite = !!c.overwrite
}, { immediate: true, deep: true })

function submitEvent() {
  if (!props.event) return
  emit('save-event', { rank: props.event.rank, ...form })
}
function submitCutting() {
  emit('save-cutting', { output_dir: cuttingForm.output_dir, overwrite: !!cuttingForm.overwrite })
}
function fmtSec(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n.toFixed(1) + 's' : '—'
}
</script>

<style scoped>
.dock-card { padding: 12px 14px; }
.dock-h { margin: 0 0 8px; font-size: 12.5px; font-weight: 700; color: var(--ink-dim); }
.dock-sub { font-size: 11px; color: var(--ink-faint); margin-bottom: 6px; }
.dock-form { display: flex; flex-direction: column; gap: 6px; }
.dock-form label { font-size: 12px; color: var(--ink-dim); }
.dock-save { width: 100%; justify-content: center; margin-top: 4px; }
.check-line { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ink-dim); margin: 6px 0; }
.check-line input[type="checkbox"] { width: auto; flex: none; margin: 0; }
.dock-err { font-size: 12px; color: var(--red-deep); }
.clip-info { display: grid; grid-template-columns: 34px minmax(0, 1fr); gap: 4px 6px; margin: 0; font-size: 12px; }
.clip-info dt { color: var(--ink-faint); }
.clip-info dd { margin: 0; color: var(--ink); overflow-wrap: anywhere; }
.hint { font-size: 12px; color: var(--ink-dim); }
</style>
