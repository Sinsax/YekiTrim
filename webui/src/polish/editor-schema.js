// N3：Dhampir editor schema → 属性面板字段 / 关键帧编辑的纯函数。
//
// 唯一 schema 真源 = Dhampir Rust（wasm 导出 dhampir_editor_schema()）。
// 这里**不写第二张表**：字段、范围、step、group、animatable 全部来自 ParamSpec；
// 也没有任何按特效 kind 的分支（grep 守卫：check-editor-schema.mjs）。
//
// 这个模块只做纯计算：不 import Vue / 不碰 DOM / 不发请求。

const NUMERIC_TYPES = new Set(['float', 'int'])

/** ParamSpec.type 是不是数值型（只有数值型有控件，且 animatable 只对数值为真）。 */
export function isNumericParam(spec) {
  return !!spec && NUMERIC_TYPES.has(String(spec.type || ''))
}

/** 把 wasm 返回的 schema 字符串/对象归一化成 { version, elements, effects }；空/坏 → null。 */
export function normalizeEditorSchema(raw) {
  let value = raw
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw) } catch { return null }
  }
  if (!value || typeof value !== 'object') return null
  const elements = Array.isArray(value.elements) ? value.elements : []
  const effects = Array.isArray(value.effects) ? value.effects : []
  if (!elements.length && !effects.length) return null
  return { version: Number(value.version) || 1, elements, effects }
}

/** 从现有 Layer 形状推元素 kind —— 与 Rust `element_kind` 同规则（不给文档加字段）。 */
export function elementKindOf(layer, doc) {
  if (!layer) return null
  if (layer.source) {
    const asset = (doc && Array.isArray(doc.assets) ? doc.assets : []).find((a) => a.id === layer.source.asset_id)
    if (!asset) return null
    if (asset.kind === 'video') return 'video'
    if (asset.kind === 'audio') return 'audio'
    if (asset.kind === 'image' || asset.kind === 'image_sequence') return 'image'
    return null
  }
  if (Array.isArray(layer.effects) && layer.effects.length) return 'adjustment'
  return null
}

/** 元素类型声明（按 kind 查 schema.elements）。 */
export function elementSpecFor(schema, layer, doc) {
  const kind = elementKindOf(layer, doc)
  if (!kind) return null
  return (schema && Array.isArray(schema.elements) ? schema.elements : []).find((e) => e.kind === kind) || null
}

/** 特效规格（按 effect.kind 查 schema.effects）。 */
export function effectSpecFor(schema, kind) {
  return (schema && Array.isArray(schema.effects) ? schema.effects : []).find((e) => e.kind === kind) || null
}

const LAYER_PROP_READERS = {
  opacity: (layer) => layer.opacity,
  x: (layer) => (layer.transform ? layer.transform.x : undefined),
  y: (layer) => (layer.transform ? layer.transform.y : undefined),
  scale: (layer) => (layer.transform ? layer.transform.scale : undefined),
  rotation: (layer) => (layer.transform ? layer.transform.rotation : undefined),
  corner_radius: (layer) => layer.corner_radius,
  gain: (layer) => layer.gain,
}

/** 读一个 layer 级属性；缺失用 ParamSpec.default（老文档没有 transform 也能显示）。 */
export function layerPropValue(layer, id, fallback = 0) {
  const reader = LAYER_PROP_READERS[id]
  const value = reader && layer ? reader(layer) : undefined
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

const EFFECT_PATH_RE = /^effect\.(\d+)\.(.+)$/

/** 解析 `effect.<i>.<param>` 路径 → { index, param } 或 null。 */
export function parseEffectPath(path) {
  const m = EFFECT_PATH_RE.exec(String(path || ''))
  if (!m) return null
  return { index: Number(m[1]), param: m[2] }
}

/** 读一个字段的当前静态值：layer 属性 或 effect.<i>.<param>（缺失回落 ParamSpec.default）。 */
export function fieldValueAt(layer, path, spec) {
  const fallback = spec && Number.isFinite(Number(spec.default)) ? Number(spec.default) : 0
  if (!layer) return fallback
  const eff = parseEffectPath(path)
  if (eff) {
    const effect = Array.isArray(layer.effects) ? layer.effects[eff.index] : null
    const raw = effect && effect.params ? effect.params[eff.param] : undefined
    const n = Number(raw)
    return raw != null && Number.isFinite(n) ? n : fallback
  }
  return layerPropValue(layer, path, fallback)
}

/** 属性面板的 layer 级分组（按 ParamSpec.group；顺序 = schema.props 顺序）。 */
export function buildElementGroups(schema, layer, doc) {
  const element = elementSpecFor(schema, layer, doc)
  if (!element) return []
  const groups = new Map()
  for (const prop of element.props || []) {
    const label = prop.group || '属性'
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push({ path: prop.id, spec: prop, value: fieldValueAt(layer, prop.id, prop) })
  }
  return [...groups.entries()].map(([label, fields]) => ({ label, fields }))
}

/** 每个 effect 的参数字段（同样按 ParamSpec.group 分组）。不认识的 kind → 空参数。 */
export function buildEffectGroups(schema, layer) {
  const effects = layer && Array.isArray(layer.effects) ? layer.effects : []
  return effects.map((effect, index) => {
    const spec = effectSpecFor(schema, effect.kind)
    const groups = new Map()
    for (const param of spec ? spec.params || [] : []) {
      const path = 'effect.' + index + '.' + param.id
      const label = param.group || '参数'
      if (!groups.has(label)) groups.set(label, [])
      groups.get(label).push({ path, spec: param, value: fieldValueAt(layer, path, param) })
    }
    return {
      index,
      kind: effect.kind,
      title: (spec && spec.title) || effect.kind,
      menuGroup: (spec && spec.menu_group) || '',
      params: spec && spec.params ? spec.params.length : 0,
      groups: [...groups.entries()].map(([label, fields]) => ({ label, fields })),
    }
  })
}

/** 关键帧 target 的显示名（从同一张 ParamSpec 表来）。 */
export function keyframeTargetLabel(schema, layer, doc, target) {
  const eff = parseEffectPath(target)
  if (eff) {
    const effect = layer && Array.isArray(layer.effects) ? layer.effects[eff.index] : null
    const spec = effect ? effectSpecFor(schema, effect.kind) : null
    const param = spec ? (spec.params || []).find((p) => p.id === eff.param) : null
    return param ? param.label : target
  }
  const element = elementSpecFor(schema, layer, doc)
  const prop = element ? (element.props || []).find((p) => p.id === target) : null
  return prop ? prop.label : target
}

/** 播放头 → 层内帧（相对 layer.start，clamp 到 [0, duration-1]）。 */
export function localFrameAt(layer, playhead) {
  if (!layer) return 0
  const duration = Math.max(0, Number(layer.end) - Number(layer.start))
  if (duration <= 0) return 0
  const local = Math.round(Number(playhead) - Number(layer.start))
  return Math.max(0, Math.min(duration - 1, Number.isFinite(local) ? local : 0))
}

/** 取某 target 的关键帧（按 frame 升序；缺 target 视为旧格式的 opacity）。 */
export function keyframesForTarget(layer, target) {
  const list = layer && Array.isArray(layer.keyframes) ? layer.keyframes : []
  return list
    .filter((key) => (key.target || 'opacity') === target)
    .slice()
    .sort((a, b) => Number(a.frame) - Number(b.frame))
}

/** 该 target 在某一层内帧上是否已有关键帧。 */
export function keyframeAtFrame(list, frame) {
  return (list || []).find((key) => Number(key.frame) === Number(frame)) || null
}

/** 同帧替换 / 新帧插入，返回新数组（不改入参）。 */
export function withKeyframe(list, frame, value, easing = 'linear') {
  const rest = (list || []).filter((key) => Number(key.frame) !== Number(frame))
  const next = rest.concat([{ frame: Number(frame), value: Number(value), easing: easing || 'linear' }])
  next.sort((a, b) => a.frame - b.frame)
  return next
}

/** 删掉指定 frame 集合的关键帧，返回新数组。 */
export function withoutFrames(list, frames) {
  const drop = new Set(Array.from(frames || []).map((f) => Number(f)))
  return (list || []).filter((key) => !drop.has(Number(key.frame)))
}

/** `timeline.setKeyframes` 的 args（target 顶层给出，keyframes 不带 target）。 */
export function setKeyframesArgs(layerId, target, list) {
  return {
    layer: layerId,
    target,
    keyframes: (list || []).map((key) => ({
      frame: Number(key.frame),
      value: Number(key.value),
      easing: key.easing || 'linear',
    })),
  }
}

/** 关键帧编辑的常见缓动（datalist 提示；真值仍由 Dhampir easing 解析校验）。 */
export const COMMON_EASINGS = ['linear', 'ease_in', 'ease_out', 'ease_in_out', 'back_out']
