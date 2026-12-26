<template>
  <div class="sf" :class="{ off: disabled }">
    <div class="sf-head">
      <span class="sf-label" :title="labelTitle">{{ spec.label || spec.id }}</span>
      <span v-if="spec.unit" class="sf-unit muted small">{{ spec.unit }}</span>
    </div>
    <div v-if="numeric" class="sf-row">
      <input
        v-if="hasRange"
        class="sf-range"
        type="range"
        :min="spec.min"
        :max="spec.max"
        :step="step"
        :value="draft"
        :disabled="disabled"
        :aria-label="(spec.label || spec.id) + ' 滑杆'"
        @input="onRangeInput"
        @change="commitDraft"
      >
      <input
        class="sf-num"
        type="number"
        :min="spec.min == null ? undefined : spec.min"
        :max="spec.max == null ? undefined : spec.max"
        :step="step"
        :value="draft"
        :disabled="disabled"
        :aria-label="spec.label || spec.id"
        @input="onNumInput"
        @change="commitDraft"
      >
    </div>
    <div v-else class="sf-unsupported muted small">不支持的控件类型：{{ spec.type || '未知' }}</div>
  </div>
</template>

<script setup>
/**
 * SchemaField —— N3 属性面板的唯一控件渲染器。
 *
 * 只读 ParamSpec（label / type / min / max / step / unit）；**没有任何按特效 kind 的分支**。
 * 数值控件 = 数字框 +（有 min 且有 max 时）滑杆。
 * 滑杆拖动只改本地 draft，`change`（松手）才 emit → 一次 dispatch 一步 undo。
 * 越界值不在这里夹：emit 原值，由 Dhampir 校验拒绝并回 issues。
 */
import { computed, nextTick, ref, watch } from 'vue'

const props = defineProps({
  spec: { type: Object, required: true },
  modelValue: { type: Number, default: 0 },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])

const numeric = computed(() => {
  const type = String((props.spec && props.spec.type) || '')
  return type === 'float' || type === 'int'
})
const hasRange = computed(() => numeric.value
  && props.spec.min != null && props.spec.max != null
  && Number.isFinite(Number(props.spec.min)) && Number.isFinite(Number(props.spec.max)))
const step = computed(() => {
  const s = Number(props.spec.step)
  if (Number.isFinite(s) && s > 0) return s
  return String(props.spec.type) === 'int' ? 1 : 0.01
})
const labelTitle = computed(() => {
  const spec = props.spec || {}
  const range = spec.min != null || spec.max != null
    ? ' 范围 ' + (spec.min == null ? '-∞' : spec.min) + ' .. ' + (spec.max == null ? '∞' : spec.max)
    : ''
  return (spec.label || spec.id) + range + ' · step ' + step.value + (spec.animatable ? ' · 可关键帧' : '')
})

const draft = ref(Number(props.modelValue))
watch(() => props.modelValue, (value) => { draft.value = Number(value) })

function onRangeInput(e) { draft.value = Number(e.target.value) }
function onNumInput(e) {
  const n = Number(e.target.value)
  if (Number.isFinite(n)) draft.value = n
}
function commitDraft() {
  const n = Number(draft.value)
  if (!Number.isFinite(n)) { draft.value = Number(props.modelValue); return }
  emit('update:modelValue', n)
  // 宿主拒绝时 modelValue 不变 ⇒ 回填旧值；成功时 modelValue 已更新（父级同步 refreshDoc）。
  nextTick(() => { draft.value = Number(props.modelValue) })
}
</script>

<style scoped>
.sf { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 140px; }
.sf.off { opacity: .55; }
.sf-head { display: flex; align-items: baseline; gap: 4px; min-width: 0; }
.sf-label { font-size: 11px; color: var(--ink-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sf-unit { flex: none; }
.sf-row { display: flex; align-items: center; gap: 4px; min-width: 0; }
.sf-range { flex: 1 1 auto; min-width: 40px; width: 100%; }
.sf-num { flex: none; width: 70px; font-size: 11px; padding: 2px 4px; border: 1px solid var(--line); border-radius: 4px; background: var(--card); color: var(--ink); }
.sf-unsupported { font-size: 11px; }
</style>
