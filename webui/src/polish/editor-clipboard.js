// N4 剪贴板：层载荷的纯函数（不 import Vue、不碰 DOM、不读写 wasm）。
//
// 载荷形状（契约 §N4）:
//   { format: 'dhampir/layers', version: 1, timebase: { num, den }, layers: [...], assets?: [...] }
// 另带可选的 documentId（宿主传入的文档身份，如片段目录）：用于显式拒绝跨文档粘贴。
//
// 规则（规则本体在 Dhampir edit.rs::paste_layers —— 这里只做 UI 侧预检）：
//   · 只支持同文档、同 timebase；跨文档 / 跨时基明确报错，不做换算。
//   · 只改 id 与位置（Rust 做）；效果 / 关键帧 / 转场等字段原样带过。
//   · 重叠 / 未知素材由 Dhampir 整文档校验拒绝（layer_overlap / unknown_asset）。

import { normalizeTimebase, pickLayerAt } from './editor-view.js'

export const LAYER_CLIPBOARD_FORMAT = 'dhampir/layers'
export const LAYER_CLIPBOARD_VERSION = 1

function issue(code, path, message) {
  return { code, path, message }
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value))
}

/** 两个 timebase 是否逐值相等（num/den 都是有限正数）。 */
export function sameTimebase(a, b) {
  const an = normalizeTimebase(a)
  const bn = normalizeTimebase(b)
  return !!an && !!bn && an.num === bn.num && an.den === bn.den
}

/** 一层引用到的素材 id：source.asset_id + mask.asset_id（空串不算）。 */
export function referencedAssetIds(layers) {
  const ids = []
  const seen = new Set()
  const add = (value) => {
    if (value == null) return
    const id = String(value)
    if (!id || seen.has(id)) return
    seen.add(id)
    ids.push(id)
  }
  for (const layer of Array.isArray(layers) ? layers : []) {
    if (!layer || typeof layer !== 'object') continue
    if (layer.source && typeof layer.source === 'object') add(layer.source.asset_id)
    if (layer.mask && typeof layer.mask === 'object') add(layer.mask.asset_id)
  }
  return ids
}

/**
 * 从文档 + 选区构造剪贴板载荷。
 * 返回 { ok, clipboard?, issues }；不修改文档。
 * 层按文档顺序（轨序 → 层序）收集，不按选区点击顺序。
 */
export function buildLayerClipboard(doc, layerIds, options = {}) {
  const timeline = doc && doc.timeline
  if (!timeline) return { ok: false, issues: [issue('no_document', 'doc', '没有可复制的文档')] }
  const wanted = new Set((Array.isArray(layerIds) ? layerIds : []).map(String))
  const layers = []
  for (const track of Array.isArray(timeline.tracks) ? timeline.tracks : []) {
    for (const layer of Array.isArray(track && track.layers) ? track.layers : []) {
      if (layer && wanted.has(String(layer.id))) layers.push(clone(layer))
    }
  }
  if (!layers.length) {
    return { ok: false, issues: [issue('empty_selection', 'selection', '没有选中可复制的层')] }
  }
  const tb = normalizeTimebase(timeline.timebase)
  if (!tb) {
    return { ok: false, issues: [issue('invalid_timebase', 'timeline.timebase', '当前文档 timebase 不合法')] }
  }
  const byId = new Map((Array.isArray(doc.assets) ? doc.assets : []).map((asset) => [String(asset && asset.id), asset]))
  const assets = []
  for (const id of referencedAssetIds(layers)) {
    const asset = byId.get(id)
    if (asset) assets.push(clone(asset))
  }
  const clipboard = {
    format: LAYER_CLIPBOARD_FORMAT,
    version: LAYER_CLIPBOARD_VERSION,
    timebase: { num: tb.num, den: tb.den },
    layers,
    assets,
  }
  if (options.documentId != null && options.documentId !== '') clipboard.documentId = String(options.documentId)
  return { ok: true, clipboard, issues: [] }
}

/**
 * 把剪贴板载荷与当前文档对一遍：格式 / 版本 / timebase / 文档身份 / 素材引用。
 * 返回 { ok, issues }；issues 是 { code, path, message }（与 Dhampir Issue 同形）。
 */
export function validateLayerClipboard(clipboard, doc, options = {}) {
  const issues = []
  if (!clipboard || typeof clipboard !== 'object' || Array.isArray(clipboard)) {
    return { ok: false, issues: [issue('bad_clipboard', 'clipboard', '剪贴板不是对象')] }
  }
  if (clipboard.format !== LAYER_CLIPBOARD_FORMAT) {
    issues.push(issue('bad_clipboard_format', 'clipboard.format', '剪贴板格式不是 ' + LAYER_CLIPBOARD_FORMAT))
  }
  if (Number(clipboard.version) !== LAYER_CLIPBOARD_VERSION) {
    issues.push(issue('unsupported_clipboard_version', 'clipboard.version', '不支持的剪贴板版本：' + clipboard.version))
  }
  const layers = Array.isArray(clipboard.layers) ? clipboard.layers : []
  if (!layers.length) issues.push(issue('empty_clipboard', 'clipboard.layers', '剪贴板里没有层'))
  const docTb = normalizeTimebase(doc && doc.timeline && doc.timeline.timebase)
  const cbTb = normalizeTimebase(clipboard.timebase)
  if (!cbTb) {
    issues.push(issue('bad_clipboard_timebase', 'clipboard.timebase', '剪贴板缺少合法 timebase'))
  } else if (!docTb) {
    issues.push(issue('invalid_timebase', 'timeline.timebase', '当前文档 timebase 不合法'))
  } else if (!sameTimebase(cbTb, docTb)) {
    issues.push(issue('timebase_mismatch', 'clipboard.timebase',
      '剪贴板时基 ' + cbTb.num + '/' + cbTb.den + ' 与当前文档 ' + docTb.num + '/' + docTb.den + ' 不一致（不做换算）'))
  }
  if (clipboard.documentId && options.documentId && String(clipboard.documentId) !== String(options.documentId)) {
    issues.push(issue('cross_document', 'clipboard.documentId', '剪贴板来自另一个文档，不支持跨文档粘贴'))
  }
  const assetIds = new Set((Array.isArray(doc && doc.assets) ? doc.assets : []).map((asset) => String(asset && asset.id)))
  for (const id of referencedAssetIds(layers)) {
    if (!assetIds.has(id)) {
      issues.push(issue('unknown_asset', 'clipboard.layers',
        '剪贴板引用的素材 ' + id + ' 不在当前文档（可能是跨文档粘贴）'))
    }
  }
  return { ok: issues.length === 0, issues }
}

/**
 * 粘贴目标轨道（契约：paste 放播放头所在轨道）：
 *   显式轨道（空白处右键的那条轨）→ 播放头下最上层所在轨 → 选中层所在轨 → 第一条轨。
 * 空文档返回 ''。
 */
export function resolvePasteTrack(doc, options = {}) {
  const timeline = doc && doc.timeline
  const tracks = timeline && Array.isArray(timeline.tracks) ? timeline.tracks : []
  if (!tracks.length) return ''
  const explicit = options.trackId
  if (explicit != null && explicit !== '') {
    const hit = tracks.find((track) => String(track && track.id) === String(explicit))
    if (hit) return String(hit.id)
  }
  const at = Number(options.at)
  if (Number.isFinite(at)) {
    const hit = pickLayerAt(timeline, at)
    if (hit && hit.trackId != null) return String(hit.trackId)
  }
  const wanted = new Set((Array.isArray(options.selectedIds) ? options.selectedIds : []).map(String))
  for (const track of tracks) {
    for (const layer of Array.isArray(track && track.layers) ? track.layers : []) {
      if (layer && wanted.has(String(layer.id))) return String(track.id)
    }
  }
  return String(tracks[0].id)
}

/** 粘贴命令的 args（clipboard.paste）。调用前应先 validateLayerClipboard。 */
export function clipboardPasteArgs(clipboard, options = {}) {
  return {
    layers: clone(clipboard && clipboard.layers) || [],
    timebase: clone(clipboard && clipboard.timebase) || null,
    track: options.track == null ? '' : String(options.track),
    at: Number(options.at) || 0,
  }
}

/** 剪切 / 删除多选：args 里的层 id 列表（timeline.removeMany）。 */
export function removeManyArgs(layerIds) {
  return { layers: (Array.isArray(layerIds) ? layerIds : []).map(String) }
}
