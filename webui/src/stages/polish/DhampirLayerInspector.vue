<template>
  <section class="di">
    <div class="di-head">
      <b>属性面板</b>
      <span v-if="layer" class="muted small">{{ layer.id }} · {{ elementLabel }} · {{ layer.start }}–{{ layer.end }} 帧</span>
      <span v-else class="muted small">选中一层查看属性</span>
      <span v-if="busy" class="muted small">…</span>
    </div>

    <div v-if="!schema" class="muted small di-empty">schema 未载入（editorCommands.editorSchema 不可用）。</div>
    <div v-else-if="!layer" class="muted small di-empty">在上方时间轴选一层（点击 / Shift / Ctrl 多选；这里编辑第一个选中的层）。</div>
    <div v-else-if="!element" class="muted small di-empty">这一层没有 ElementTypeSpec（不是 video / image / audio / adjustment）。</div>

    <template v-else>
      <div v-for="group in elementGroups" :key="'eg-' + group.label" class="di-group">
        <div class="di-group-label muted small">{{ group.label }}</div>
        <div class="di-fields">
          <div v-for="field in group.fields" :key="'ef-' + field.path" class="di-field">
            <SchemaField
              :spec="field.spec"
              :model-value="field.value"
              :disabled="busy"
              @update:model-value="onFieldValue(field, $event)"
            />
            <button
              v-if="field.spec.animatable"
              class="di-diamond"
              :class="{ on: hasKeyAtPlayhead(field) }"
              :title="diamondTitle(field)"
              :aria-label="diamondTitle(field)"
              :disabled="busy"
              @click="toggleKeyAtPlayhead(field)"
            >{{ hasKeyAtPlayhead(field) ? '◆' : '◇' }}</button>
          </div>
        </div>
      </div>

      <div v-for="fx in effectGroups" :key="'fx-' + fx.index" class="di-effect">
        <div class="di-effect-head">
          <b>{{ fx.title }}</b>
          <span class="muted small mono">{{ fx.kind }} · #{{ fx.index }}</span>
        </div>
        <div v-if="!fx.params" class="muted small">没有该特效的 ParamSpec（schema 里没有这个 kind）。</div>
        <div v-for="group in fx.groups" :key="'fg-' + fx.index + '-' + group.label" class="di-group">
          <div class="di-group-label muted small">{{ group.label }}</div>
          <div class="di-fields">
            <div v-for="field in group.fields" :key="'ff-' + field.path" class="di-field">
              <SchemaField
                :spec="field.spec"
                :model-value="field.value"
                :disabled="busy"
                @update:model-value="onFieldValue(field, $event)"
              />
              <button
                v-if="field.spec.animatable"
                class="di-diamond"
                :class="{ on: hasKeyAtPlayhead(field) }"
                :title="diamondTitle(field)"
                :aria-label="diamondTitle(field)"
                :disabled="busy"
                @click="toggleKeyAtPlayhead(field)"
              >{{ hasKeyAtPlayhead(field) ? '◆' : '◇' }}</button>
            </div>
          </div>
        </div>
      </div>

      <details class="di-kf" :open="keyframeCurves.length > 0">
        <summary class="muted small">关键帧（{{ keyframeCurves.length }} 条曲线 / {{ keyframeTotal }} 个键）</summary>
        <div v-if="!keyframeCurves.length" class="muted small">还没有关键帧。点可动画参数旁的 ◇ 在播放头添加（frame 相对层内帧）。</div>
        <div v-for="curve in keyframeCurves" :key="'kc-' + curve.target" class="di-curve">
          <div class="di-curve-head">
            <b>{{ curve.label }}</b>
            <span class="muted small mono">{{ curve.target }}</span>
            <button class="mini-btn" :disabled="busy || !selectedKeys.length" @click="deleteSelected">删除所选 ({{ selectedKeys.length }})</button>
          </div>
          <div v-for="key in curve.keyframes" :key="'k-' + curve.target + '-' + key.frame" class="di-kf-row">
            <input
              type="checkbox"
              :checked="isKeySelected(curve.target, key.frame)"
              :aria-label="'选择 ' + curve.target + ' 第 ' + key.frame + ' 帧'"
              @change="toggleKeySelection(curve.target, key.frame, $event.target.checked)"
            >
            <label class="muted small">帧 <input class="di-num" type="number" :min="0" :max="duration - 1" :value="key.frame" :disabled="busy" @change="editFrame(curve, key, $event)"></label>
            <label class="muted small">值 <input class="di-num" type="number" :step="curve.step" :value="key.value" :disabled="busy" @change="editValue(curve, key, $event)"></label>
            <label class="muted small">缓动 <input class="di-easing" list="di-easing-list" :value="key.easing" :disabled="busy" @change="editEasing(curve, key, $event)"></label>
            <button class="mini-btn" :disabled="busy" @click="deleteKey(curve, key)">删</button>
          </div>
        </div>
        <datalist id="di-easing-list">
          <option v-for="e in easings" :key="e" :value="e" />
        </datalist>
      </details>
    </template>
  </section>
</template>

<script setup>
/**
 * DhampirLayerInspector —— N3 属性面板 + 关键帧编辑。
 *
 * - 字段全部来自 Dhampir `dhampir_editor_schema()` 的 `ElementTypeSpec.props` /
 *   `EffectSpec.params`（ParamSpec：label / type / min / max / step / group / animatable）。
 *   **没有按 kind 手写的表单**（grep 守卫：check-editor-schema.mjs）。
 * - 编辑只发意图：`timeline.setProps {layer, path, value}` /
 *   `timeline.setKeyframes {layer, target, keyframes}` → 父级 runCommand → wasm 校验 / rev / undo。
 * - 关键帧 frame 是**相对层内帧**（playhead - layer.start，clamp 到 0..duration-1）。
 * - 菱形只出现在 `animatable === true` 的数值参数旁；◆ = 播放头已有键，◇ = 可新增。
 */
import { computed, ref, watch } from 'vue'
import SchemaField from '../../workbench/SchemaField.vue'
import {
  COMMON_EASINGS, buildEffectGroups, buildElementGroups, elementSpecFor, keyframeAtFrame,
  keyframesForTarget, keyframeTargetLabel, localFrameAt, parseEffectPath, setKeyframesArgs,
  withKeyframe, withoutFrames,
} from '../../polish/editor-schema'

const props = defineProps({
  doc: { type: Object, default: null },
  selectedIds: { type: Array, default: () => [] },
  playhead: { type: Number, default: 0 },
  editorSchema: { type: Object, default: null },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['dispatch'])

const schema = computed(() => props.editorSchema)
const layer = computed(() => {
  if (!props.doc || !Array.isArray(props.selectedIds) || !props.selectedIds.length) return null
  const id = props.selectedIds[0]
  const tracks = (props.doc.timeline && props.doc.timeline.tracks) || []
  for (const track of tracks) {
    for (const candidate of track.layers || []) {
      if (candidate && candidate.id === id) return candidate
    }
  }
  return null
})
const element = computed(() => (schema.value ? elementSpecFor(schema.value, layer.value, props.doc) : null))
const elementLabel = computed(() => (element.value && element.value.label) || '未知元素')
const elementGroups = computed(() => (schema.value ? buildElementGroups(schema.value, layer.value, props.doc) : []))
const effectGroups = computed(() => (schema.value ? buildEffectGroups(schema.value, layer.value) : []))
const duration = computed(() => Math.max(1, Number(layer.value && layer.value.end) - Number(layer.value && layer.value.start) || 1))
const easings = COMMON_EASINGS

// 关键帧多选：`${target}\u0000${frame}` 的数组（Set 直接 mutate 不触发 Vue 的浅层依赖）。
const selectedKeys = ref([])
function keyId(target, frame) { return target + '\u0000' + String(frame) }
function isKeySelected(target, frame) { return selectedKeys.value.includes(keyId(target, frame)) }
function toggleKeySelection(target, frame, on) {
  const id = keyId(target, frame)
  const rest = selectedKeys.value.filter((item) => item !== id)
  selectedKeys.value = on ? rest.concat([id]) : rest
}
watch(() => (layer.value && layer.value.id) || '', () => { selectedKeys.value = [] })

/** 某 target 的 ParamSpec（从同一张 schema 表查；找不到 = null）。 */
function targetSpec(target) {
  const eff = parseEffectPath(target)
  if (eff) {
    const effect = layer.value && Array.isArray(layer.value.effects) ? layer.value.effects[eff.index] : null
    const fxSpec = effect && schema.value
      ? schema.value.effects.find((item) => item.kind === effect.kind)
      : null
    return fxSpec ? (fxSpec.params || []).find((param) => param.id === eff.param) || null : null
  }
  const el = element.value
  return el ? (el.props || []).find((param) => param.id === target) || null : null
}

const keyframeCurves = computed(() => {
  if (!layer.value) return []
  const targets = new Set()
  for (const key of layer.value.keyframes || []) targets.add(key.target || 'opacity')
  return [...targets].sort().map((target) => {
    const list = keyframesForTarget(layer.value, target)
    const spec = targetSpec(target)
    return {
      target,
      label: keyframeTargetLabel(schema.value, layer.value, props.doc, target),
      step: spec && Number.isFinite(Number(spec.step)) ? Number(spec.step) : 0.01,
      keyframes: list.map((key) => ({
        frame: Number(key.frame),
        value: Number(key.value),
        easing: key.easing || 'linear',
      })),
    }
  })
})
const keyframeTotal = computed(() => keyframeCurves.value.reduce((n, curve) => n + curve.keyframes.length, 0))

function dispatchKeyframes(target, list) {
  if (!layer.value) return
  emit('dispatch', 'timeline.setKeyframes', setKeyframesArgs(layer.value.id, target, list), 'gesture')
}

function hasKeyAtPlayhead(field) {
  if (!layer.value) return false
  const local = localFrameAt(layer.value, props.playhead)
  return !!keyframeAtFrame(keyframesForTarget(layer.value, field.path), local)
}
function diamondTitle(field) {
  if (!layer.value) return '关键帧'
  const local = localFrameAt(layer.value, props.playhead)
  return hasKeyAtPlayhead(field)
    ? '播放头（层内第 ' + local + ' 帧）已有关键帧；点击删除'
    : '在播放头（层内第 ' + local + ' 帧）添加关键帧，值 ' + field.value
}
function toggleKeyAtPlayhead(field) {
  if (!layer.value || props.busy) return
  const local = localFrameAt(layer.value, props.playhead)
  const list = keyframesForTarget(layer.value, field.path)
  const next = keyframeAtFrame(list, local)
    ? withoutFrames(list, [local])
    : withKeyframe(list, local, field.value, 'linear')
  dispatchKeyframes(field.path, next)
}

function onFieldValue(field, value) {
  if (!layer.value) return
  emit('dispatch', 'timeline.setProps', { layer: layer.value.id, path: field.path, value }, 'gesture')
}

function editFrame(curve, key, e) {
  const next = Number(e.target.value)
  if (!Number.isFinite(next)) return
  const list = keyframesForTarget(layer.value, curve.target).map((item) => ({ ...item }))
  const index = list.findIndex((item) => Number(item.frame) === Number(key.frame))
  if (index < 0) return
  list[index] = { ...list[index], frame: Math.round(next) }
  dispatchKeyframes(curve.target, list)
}
function editValue(curve, key, e) {
  const next = Number(e.target.value)
  if (!Number.isFinite(next)) return
  const list = keyframesForTarget(layer.value, curve.target).map((item) => ({ ...item }))
  const index = list.findIndex((item) => Number(item.frame) === Number(key.frame))
  if (index < 0) return
  list[index] = { ...list[index], value: next }
  dispatchKeyframes(curve.target, list)
}
function editEasing(curve, key, e) {
  const list = keyframesForTarget(layer.value, curve.target).map((item) => ({ ...item }))
  const index = list.findIndex((item) => Number(item.frame) === Number(key.frame))
  if (index < 0) return
  list[index] = { ...list[index], easing: String(e.target.value || 'linear') }
  dispatchKeyframes(curve.target, list)
}
function deleteKey(curve, key) {
  dispatchKeyframes(curve.target, withoutFrames(keyframesForTarget(layer.value, curve.target), [key.frame]))
}
function deleteSelected() {
  if (!layer.value || !selectedKeys.value.length) return
  const groups = new Map()
  for (const id of selectedKeys.value) {
    const cut = id.indexOf('\u0000')
    if (cut < 0) continue
    const target = id.slice(0, cut)
    const frame = Number(id.slice(cut + 1))
    if (!groups.has(target)) groups.set(target, [])
    groups.get(target).push(frame)
  }
  for (const [target, frames] of groups) {
    dispatchKeyframes(target, withoutFrames(keyframesForTarget(layer.value, target), frames))
  }
  selectedKeys.value = []
}
</script>

<style scoped>
.di { border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; background: var(--bg-soft); display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.di-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.di-empty { padding: 2px 0; }
.di-group { display: flex; flex-direction: column; gap: 3px; }
.di-group-label { font-size: 10px; letter-spacing: .04em; }
.di-fields { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: flex-end; }
.di-field { display: flex; align-items: flex-end; gap: 3px; flex: 1 1 180px; min-width: 0; }
.di-diamond { flex: none; border: 1px solid var(--line); border-radius: 4px; background: var(--card); color: var(--ink-dim); font-size: 13px; line-height: 1; padding: 3px 5px; cursor: pointer; }
.di-diamond.on { color: var(--main); border-color: var(--main); background: var(--main-soft); }
.di-effect { border-top: 1px dashed var(--line); padding-top: 5px; display: flex; flex-direction: column; gap: 4px; }
.di-effect-head { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
.di-kf { border-top: 1px dashed var(--line); padding-top: 4px; }
.di-kf summary { cursor: pointer; }
.di-curve { margin: 4px 0; }
.di-curve-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.di-kf-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin: 2px 0; }
.di-num { width: 58px; font-size: 11px; padding: 1px 3px; border: 1px solid var(--line); border-radius: 4px; background: var(--card); color: var(--ink); }
.di-easing { width: 96px; font-size: 11px; padding: 1px 3px; border: 1px solid var(--line); border-radius: 4px; background: var(--card); color: var(--ink); }
</style>
