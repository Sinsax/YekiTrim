// N1 view 命令 reducer — 纯函数，不 import Vue，也不读写 Dhampir 文档。
//
// 契约：docs/plan/editor-extension-contract.md §2.4 / N1
//   EditorView = { selectedIds, playhead, zoomPxPerFrame, scrollX, snap, tool, playing }
//   · playhead 是整数帧；zoomPxPerFrame 是 px/帧（4..240）；吸附阈值 8px。
//   · 视图态不进 ProjectDoc、不进 undo、不涨 rev（这里没有 doc 参数，也拿不到 doc）。
//
// ⚠️ 接线现状（2026-12-25，N1 第一刀）：
//   editor-store.js 的 view 仍服务 polish.toml 秒级时间轴：playhead 是秒，
//   zoomPxPerFrame 被 TimelineEditor 当 px/秒 的 scale 用。Web 也还没有 Dhampir
//   layer 文档（tracks/layers）与 layer 命中测试 ⇒ 点击选层 / 框选 / 吸附参考线
//   / 标尺拖播放头 / Ctrl+滚轮缩放 / 快捷键都还不能接。本模块只被
//   webui/scripts/check-editor-view.mjs import；不要把它接到秒级链路上（那会把秒当帧）。
//   最小后续切片：文档层编辑器（doc 同步 + pickLayerAt）→ 标尺/键盘 dispatch →
//   Ctrl/Cmd+滚轮 zoomAt → 拖动时 snapFrame / collectSnapTargets 画参考线。
//
// 约定：
//   · 所有函数返回新 view，不改入参；
//   · ctx 只带文档派生的只读值：{ endFrame, timebase:{num,den}, layerIds?, trackLayerIds?, viewportWidth? }；
//   · timebase 缺失时用 30fps 回落（与 PolishPreview / usePolishWorkbench 的现状一致）；
//   · 29.97fps（30000/1001）的 ±1 秒步长按时间码惯例取 30 帧（整数帧，不落半帧）。

export const VIEW_ZOOM_MIN = 4
export const VIEW_ZOOM_MAX = 240
export const VIEW_SNAP_PX = 8
export const VIEW_DEFAULT_ZOOM = 60
export const VIEW_DEFAULT_FPS = 30

const toNumber = (v, fallback) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

/** 播放头 → [0, endFrame] 的整数帧。缺 endFrame 只保证非负；NaN → 0。 */
export function clampPlayhead(value, endFrame) {
  let frame = Math.round(toNumber(value, 0))
  if (frame < 0) frame = 0
  if (endFrame != null) {
    const end = Number(endFrame)
    if (Number.isFinite(end)) frame = Math.min(frame, Math.max(0, Math.trunc(end)))
  }
  return frame
}

/** zoomPxPerFrame → [4, 240]；非数字回落 60（当前 UI 的默认）。 */
export function clampZoom(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return VIEW_DEFAULT_ZOOM
  return Math.min(VIEW_ZOOM_MAX, Math.max(VIEW_ZOOM_MIN, n))
}

export function normalizeTimebase(timebase) {
  if (!timebase || typeof timebase !== 'object') return null
  const num = Number(timebase.num)
  const den = Number(timebase.den)
  if (!(Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0)) return null
  return { num, den }
}

/** 真实帧率（浮点，仅用于换算显示；帧号始终是整数）。 */
export function framesPerSecond(timebase) {
  const tb = normalizeTimebase(timebase)
  return tb ? tb.num / tb.den : VIEW_DEFAULT_FPS
}

/**
 * ±1 秒对应的整数帧步长。
 * 29.97fps（30000/1001）按时间码惯例 = 30 帧（不是 29.97 帧，也不能落半帧）。
 */
export function secondStepFrames(timebase) {
  const tb = normalizeTimebase(timebase)
  if (!tb) return VIEW_DEFAULT_FPS
  return Math.max(1, Math.round(tb.num / tb.den))
}

export function secondsToFrame(seconds, timebase) {
  const tb = normalizeTimebase(timebase) || { num: VIEW_DEFAULT_FPS, den: 1 }
  return Math.round(toNumber(seconds, 0) * tb.num / tb.den)
}

export function frameToSeconds(frame, timebase) {
  const tb = normalizeTimebase(timebase) || { num: VIEW_DEFAULT_FPS, den: 1 }
  return toNumber(frame, 0) * tb.den / tb.num
}

function uniqueIds(ids) {
  const out = []
  if (!Array.isArray(ids)) return out
  const seen = new Set()
  for (const raw of ids) {
    if (raw == null) continue
    const id = String(raw)
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

/** 选区规范化：去重、转字符串、丢空值，保持原顺序。 */
export function normalizeSelection(ids) { return uniqueIds(ids) }

export function createEditorView(overrides = {}) {
  const src = overrides && typeof overrides === 'object' ? overrides : {}
  return {
    selectedIds: uniqueIds(src.selectedIds),
    playhead: clampPlayhead(src.playhead == null ? 0 : src.playhead),
    zoomPxPerFrame: src.zoomPxPerFrame == null ? VIEW_DEFAULT_ZOOM : clampZoom(src.zoomPxPerFrame),
    scrollX: Math.max(0, toNumber(src.scrollX, 0)),
    snap: src.snap == null ? true : !!src.snap,
    tool: src.tool === 'razor' ? 'razor' : 'select',
    playing: !!src.playing,
  }
}

// ── 播放头（整数帧）────────────────────────────────────────────────────────

export function setPlayhead(view, frame, endFrame) {
  return { ...view, playhead: clampPlayhead(frame, endFrame) }
}

export function stepFrame(view, delta = 1, endFrame) {
  return { ...view, playhead: clampPlayhead(view.playhead + toNumber(delta, 0), endFrame) }
}

export function stepSecond(view, delta = 1, endFrame, timebase) {
  const step = secondStepFrames(timebase) * toNumber(delta, 0)
  return { ...view, playhead: clampPlayhead(view.playhead + step, endFrame) }
}

export function goStart(view) {
  return { ...view, playhead: 0 }
}

export function goEnd(view, endFrame) {
  return { ...view, playhead: clampPlayhead(endFrame, endFrame) }
}

/** Space：播放/暂停。停在结尾时再按播放从 0 开始。 */
export function togglePlay(view, endFrame) {
  if (view.playing) return { ...view, playing: false }
  const end = Number(endFrame)
  if (endFrame != null && Number.isFinite(end) && view.playhead >= Math.max(0, Math.trunc(end))) {
    return { ...view, playhead: 0, playing: true }
  }
  return { ...view, playing: true }
}

/** 播放时钟推进一帧（调用方每帧/按 delta 调）。到结尾 clamp 并停。 */
export function advancePlayback(view, deltaFrames, endFrame) {
  if (!view.playing) return view
  const next = clampPlayhead(view.playhead + toNumber(deltaFrames, 0), endFrame)
  const end = Number(endFrame)
  if (endFrame != null && Number.isFinite(end) && next >= Math.max(0, Math.trunc(end))) {
    return { ...view, playhead: next, playing: false }
  }
  return { ...view, playhead: next }
}

// ── 缩放 / 滚动（px/帧）────────────────────────────────────────────────────

export function setScroll(view, scrollX) {
  return { ...view, scrollX: Math.max(0, toNumber(scrollX, 0)) }
}

/**
 * 以 pointerX（视口像素）为锚改 zoom：指针下的内容帧不变。
 *   anchorFrame = (scrollX + pointerX) / oldZoom
 *   newScrollX  = anchorFrame * newZoom - pointerX
 * scrollX 下限 0（不能滚到内容起点左边）；zoom 夹在 [4, 240]。
 */
export function zoomAt(view, pointerX, nextZoom) {
  const oldZoom = clampZoom(view.zoomPxPerFrame)
  const zoom = nextZoom == null ? oldZoom : clampZoom(nextZoom)
  const scroll = Math.max(0, toNumber(view.scrollX, 0))
  const px = Number(pointerX)
  if (zoom === oldZoom) return { ...view, zoomPxPerFrame: zoom, scrollX: scroll }
  if (!Number.isFinite(px)) return { ...view, zoomPxPerFrame: zoom, scrollX: scroll }
  const anchorFrame = (scroll + px) / oldZoom
  return { ...view, zoomPxPerFrame: zoom, scrollX: Math.max(0, anchorFrame * zoom - px) }
}

export function zoomBy(view, pointerX, factor) {
  const f = Number(factor)
  if (!Number.isFinite(f) || f <= 0) return view
  return zoomAt(view, pointerX, clampZoom(view.zoomPxPerFrame) * f)
}

/** 让 [0, endFrame] 塞进 viewportWidth 的 zoom；拿不到宽度/结尾 → 默认 60。 */
export function fitZoom(viewportWidth, endFrame, paddingPx = 0) {
  const width = Number(viewportWidth)
  const end = Number(endFrame)
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(end) || end <= 0) return VIEW_DEFAULT_ZOOM
  const pad = toNumber(paddingPx, 0)
  return clampZoom(Math.max(1, width - pad) / end)
}

export function zoomFit(view, viewportWidth, endFrame, paddingPx = 0) {
  return { ...view, zoomPxPerFrame: fitZoom(viewportWidth, endFrame, paddingPx), scrollX: 0 }
}

/** 视口像素 → 帧（floor）；用于标尺点击。越界由 clampPlayhead 处理。 */
export function frameAtPointer(view, pointerX, endFrame) {
  const zoom = clampZoom(view.zoomPxPerFrame)
  const x = toNumber(view.scrollX, 0) + toNumber(pointerX, 0)
  return clampPlayhead(Math.floor(x / zoom), endFrame)
}

// ── 吸附（阈值 8px，换算成帧）──────────────────────────────────────────────

export function snapThresholdFrames(zoomPxPerFrame) {
  return VIEW_SNAP_PX / clampZoom(zoomPxPerFrame)
}

/**
 * candidate（可带小数，拖动时）吸到最近 target。
 * 判据是像素距离 |candidate - target| * zoom <= 8px；平手取较小 target。
 * 返回 { frame, snapped, target }：target 是参考线的帧（没吸上 = null）。
 * 只算结果，不改 doc —— 参考线由调用方用 target 画。
 * options.alt = true（Alt 临时关）或 options.enabled = false ⇒ 不吸附，frame 仍取整。
 */
export function snapFrame(candidate, targets, zoomPxPerFrame, options = {}) {
  const zoom = clampZoom(zoomPxPerFrame)
  const raw = Number(candidate)
  const rounded = Number.isFinite(raw) ? Math.round(raw) : 0
  if (options.enabled === false || options.alt === true) return { frame: rounded, snapped: false, target: null }
  if (!Number.isFinite(raw)) return { frame: rounded, snapped: false, target: null }
  const list = Array.isArray(targets) ? targets : []
  let best = null
  for (const value of list) {
    const tf = Number(value)
    if (!Number.isFinite(tf)) continue
    const target = Math.round(tf)
    const dist = Math.abs(raw - target) * zoom
    if (dist > VIEW_SNAP_PX + 1e-9) continue
    if (!best || dist < best.dist - 1e-9 || (Math.abs(dist - best.dist) <= 1e-9 && target < best.target)) {
      best = { target, dist }
    }
  }
  if (!best) return { frame: rounded, snapped: false, target: null }
  return { frame: best.target, snapped: true, target: best.target }
}

/**
 * 吸附目标 = 元素起止边 + 元素内标记（相对 start，绝对帧 = start + frame）
 * + 工程级标记（绝对帧）+ 播放头 + 0。去重排序。
 * excludeId：拖动时把被拖层自己的边排除（否则吸到自己）。
 */
export function collectSnapTargets({ timeline, playhead, excludeId } = {}) {
  const out = new Set([0])
  if (Number.isFinite(Number(playhead))) out.add(Math.round(Number(playhead)))
  const excluded = excludeId == null ? null : String(excludeId)
  const tracks = timeline && Array.isArray(timeline.tracks) ? timeline.tracks : []
  for (const track of tracks) {
    const layers = track && Array.isArray(track.layers) ? track.layers : []
    for (const layer of layers) {
      if (!layer) continue
      if (excluded != null && String(layer.id) === excluded) continue
      if (Number.isFinite(Number(layer.start))) out.add(Math.round(Number(layer.start)))
      if (Number.isFinite(Number(layer.end))) out.add(Math.round(Number(layer.end)))
      const markers = layer.recorded && Array.isArray(layer.recorded.markers) ? layer.recorded.markers : []
      for (const marker of markers) {
        const f = Number(marker && marker.frame)
        if (Number.isFinite(f)) out.add(Math.round(Number(layer.start) + f))
      }
    }
  }
  const timelineMarkers = timeline && Array.isArray(timeline.markers) ? timeline.markers : []
  for (const marker of timelineMarkers) {
    const f = Number(marker && marker.frame)
    if (Number.isFinite(f)) out.add(Math.round(f))
  }
  return [...out].sort((a, b) => a - b)
}

// ── 选择（layer id 集合，允许跨轨多选）─────────────────────────────────────

export function setSelection(view, ids) {
  return { ...view, selectedIds: uniqueIds(ids) }
}

export function selectOnly(view, id) {
  return { ...view, selectedIds: id == null || id === '' ? [] : [String(id)] }
}

export function clearSelection(view) {
  return { ...view, selectedIds: [] }
}

export function selectAll(view, ids) {
  return { ...view, selectedIds: uniqueIds(ids) }
}

export function toggleSelection(view, id) {
  if (id == null || id === '') return view
  const sid = String(id)
  const current = Array.isArray(view.selectedIds) ? view.selectedIds : []
  return {
    ...view,
    selectedIds: current.includes(sid) ? current.filter((x) => x !== sid) : [...current, sid],
  }
}

/**
 * Shift+点击同轨连选：orderedIds 必须是同一轨的层序（调用方从文档取）。
 * anchor / target 不在这个轨里 ⇒ 原样返回（跨轨不做区间）。
 */
export function rangeSelection(view, anchorId, targetId, orderedIds, additive = false) {
  const order = uniqueIds(orderedIds)
  const a = anchorId == null ? '' : String(anchorId)
  const t = targetId == null ? '' : String(targetId)
  const ai = order.indexOf(a)
  const ti = order.indexOf(t)
  if (ai < 0 || ti < 0) return view
  const range = order.slice(Math.min(ai, ti), Math.max(ai, ti) + 1)
  const selectedIds = additive ? uniqueIds([...(view.selectedIds || []), ...range]) : range
  return { ...view, selectedIds }
}

/** 文档变更 / undo 后剔除失效 id（保持选区顺序）。 */
export function pruneSelection(view, validIds) {
  if (!Array.isArray(validIds)) return view
  const valid = new Set(uniqueIds(validIds))
  const current = Array.isArray(view.selectedIds) ? view.selectedIds : []
  return { ...view, selectedIds: current.filter((id) => valid.has(String(id))) }
}

/** 文档变更后的视图校正：选区剔除、播放头 clamp、结尾停播、zoom/scroll 归范围。 */
export function reconcileView(view, ctx = {}) {
  let next = view
  if (Array.isArray(ctx.layerIds)) next = pruneSelection(next, ctx.layerIds)
  const playhead = clampPlayhead(next.playhead, ctx.endFrame)
  const end = Number(ctx.endFrame)
  const atEnd = ctx.endFrame != null && Number.isFinite(end) && playhead >= Math.max(0, Math.trunc(end))
  return {
    ...next,
    selectedIds: uniqueIds(next.selectedIds),
    playhead,
    playing: atEnd ? false : !!next.playing,
    zoomPxPerFrame: clampZoom(next.zoomPxPerFrame),
    scrollX: Math.max(0, toNumber(next.scrollX, 0)),
    tool: next.tool === 'razor' ? 'razor' : 'select',
  }
}

// ── layer 命中（只读文档，不改）────────────────────────────────────────────

export function layerCovers(layer, frame) {
  if (!layer) return false
  const f = Number(frame)
  const start = Number(layer.start)
  const end = Number(layer.end)
  return Number.isFinite(f) && Number.isFinite(start) && Number.isFinite(end) && f >= start && f < end
}

/**
 * 当前帧最上层元素。与 dhampir-core compose.rs 同序：
 * tracks[0] 在最下面，越靠后越在上面；同轨不重叠，取第一条 covers 的。
 * 只返回引用信息（不返回可变 layer）；enabled=false 跳过。
 */
export function pickLayerAt(timeline, frame) {
  const tracks = timeline && Array.isArray(timeline.tracks) ? timeline.tracks : []
  let hit = null
  for (let ti = 0; ti < tracks.length; ti++) {
    const track = tracks[ti]
    const layers = track && Array.isArray(track.layers) ? track.layers : []
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li]
      if (!layer || layer.enabled === false) continue
      if (!layerCovers(layer, frame)) continue
      hit = {
        id: String(layer.id),
        trackId: track.id == null ? null : String(track.id),
        trackIndex: ti,
        layerIndex: li,
      }
      break
    }
  }
  return hit
}

// ── 统一 reducer + N1 快捷键解析（纯映射，不含 DOM listener）────────────────

// ── 从 Dhampir doc 派生的只读视图数据（不写 doc）─────────────────────────────

/** 视频轨启用层的最大 end（与 compose::end_frame_v2 同口径）；没有视频层时回落全部层。 */
export function timelineEndFrame(timeline) {
  const tracks = timeline && Array.isArray(timeline.tracks) ? timeline.tracks : []
  let videoEnd = 0
  let anyEnd = 0
  for (const track of tracks) {
    const layers = track && Array.isArray(track.layers) ? track.layers : []
    for (const layer of layers) {
      if (!layer) continue
      const end = Number(layer.end)
      if (!Number.isFinite(end)) continue
      const rounded = Math.max(0, Math.round(end))
      anyEnd = Math.max(anyEnd, rounded)
      if (track.kind === 'video' && layer.enabled !== false) videoEnd = Math.max(videoEnd, rounded)
    }
  }
  return videoEnd || anyEnd
}

/** 同轨层 id 顺序（Shift 连选的 orderedIds）。 */
export function trackLayerIds(timeline, trackIndex) {
  const track = timeline && Array.isArray(timeline.tracks) ? timeline.tracks[trackIndex] : null
  const layers = track && Array.isArray(track.layers) ? track.layers : []
  return uniqueIds(layers.map((layer) => (layer && layer.id != null ? String(layer.id) : '')))
}

/** 全部层 id（选区有效性 / pruneSelection 用）。 */
export function allLayerIds(timeline) {
  const tracks = timeline && Array.isArray(timeline.tracks) ? timeline.tracks : []
  const out = []
  for (const track of tracks) {
    const layers = track && Array.isArray(track.layers) ? track.layers : []
    for (const layer of layers) if (layer && layer.id != null) out.push(String(layer.id))
  }
  return uniqueIds(out)
}

/** 标尺刻度：minPx 控制最小间距，缩放时步长跟着变；太长的时间线用 600 刻上限兜底。 */
export function rulerTicks(zoomPxPerFrame, endFrame, timebase, minPx = 72) {
  const zoom = clampZoom(zoomPxPerFrame)
  const end = Math.max(0, Math.trunc(Number(endFrame) || 0))
  if (end <= 0) return []
  const raw = Math.max(1, Math.ceil((Number(minPx) || 72) / zoom))
  const needed = Math.max(raw, Math.ceil(end / 600))
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600, 10800, 21600, 43200]
  let step = steps.find((s) => s >= needed)
  if (!step) step = Math.ceil(needed / 43200) * 43200
  const fps = framesPerSecond(timebase)
  const out = []
  for (let frame = 0; frame <= end; frame += step) {
    const label = step >= fps
      ? String(Math.round((frame / fps) * 10) / 10) + 's'
      : frame + 'f'
    out.push({ frame, left: frame * zoom, label })
  }
  return out
}

export const VIEW_COMMAND_IDS = Object.freeze([
  'view.setPlayhead', 'view.stepFrame', 'view.stepSecond', 'view.goStart', 'view.goEnd',
  'view.playPause', 'view.tick',
  'view.clearSelection', 'view.selectAll', 'view.select', 'view.toggleSelect', 'view.rangeSelect',
  'view.pruneSelection', 'view.toggleSnap', 'view.setSnap', 'view.toolRazor', 'view.toolSelect',
  'view.zoomAt', 'view.zoomBy', 'view.zoomFit', 'view.setScroll', 'view.reconcile',
])

/**
 * 唯一的 view dispatch 入口（与 doc 命令同一 shape：commandId + args + ctx）。
 * 不认识的 commandId 原样返回 view（调用方 / doc dispatch 会负责报错）。
 */
export function reduceView(view, commandId, args = {}, ctx = {}) {
  const a = args && typeof args === 'object' ? args : {}
  const c = ctx && typeof ctx === 'object' ? ctx : {}
  switch (commandId) {
    case 'view.setPlayhead': return setPlayhead(view, a.frame == null ? a.value : a.frame, c.endFrame)
    case 'view.stepFrame': return stepFrame(view, a.delta == null ? 1 : a.delta, c.endFrame)
    case 'view.stepSecond': return stepSecond(view, a.delta == null ? 1 : a.delta, c.endFrame, c.timebase)
    case 'view.goStart': return goStart(view)
    case 'view.goEnd': return goEnd(view, c.endFrame)
    case 'view.playPause': return togglePlay(view, c.endFrame)
    case 'view.tick': return advancePlayback(view, a.deltaFrames == null ? 0 : a.deltaFrames, c.endFrame)
    case 'view.clearSelection': return clearSelection(view)
    case 'view.selectAll': return selectAll(view, Array.isArray(a.ids) ? a.ids : (c.layerIds || []))
    case 'view.select': return selectOnly(view, a.id)
    case 'view.toggleSelect': return toggleSelection(view, a.id)
    case 'view.rangeSelect': return rangeSelection(view, a.anchorId, a.targetId, a.orderedIds || c.trackLayerIds || [], !!a.additive)
    case 'view.pruneSelection': return pruneSelection(view, a.validIds || c.layerIds)
    case 'view.toggleSnap': return { ...view, snap: !view.snap }
    case 'view.setSnap': return { ...view, snap: !!a.snap }
    case 'view.toolRazor': return { ...view, tool: 'razor' }
    case 'view.toolSelect': return { ...view, tool: 'select' }
    case 'view.zoomAt': {
      if (a.zoom == null && a.factor != null) return zoomBy(view, a.pointerX, a.factor)
      return zoomAt(view, a.pointerX, a.zoom == null ? view.zoomPxPerFrame : a.zoom)
    }
    case 'view.zoomBy': return zoomBy(view, a.pointerX, a.factor)
    case 'view.zoomFit': return zoomFit(view, a.viewportWidth == null ? c.viewportWidth : a.viewportWidth, c.endFrame, a.paddingPx)
    case 'view.setScroll': return setScroll(view, a.scrollX)
    case 'view.reconcile': return reconcileView(view, c)
    default: return view
  }
}

/**
 * N1 默认键位 → view 命令（纯映射；DOM listener / isEditableKeyEvent 由接入层负责）。
 * Space / ← → / Shift+← → / Home / End / Esc（契约 N1）；Mod+A = selectAll（N4 表）。
 * 带 Ctrl/Cmd/Alt 的其它组合一律 null，留给别的 scope，避免抢键。
 */
export function viewShortcutFor(key, modifiers = {}) {
  const k = String(key || '')
  const ctrl = !!modifiers.ctrlKey || !!modifiers.metaKey
  const alt = !!modifiers.altKey
  if (ctrl && !alt && (k === 'a' || k === 'A')) return { commandId: 'view.selectAll', args: {} }
  if (ctrl || alt) return null
  const shift = !!modifiers.shiftKey
  switch (k) {
    case ' ':
    case 'Space':
    case 'Spacebar':
      return shift ? null : { commandId: 'view.playPause', args: {} }
    case 'ArrowLeft':
      return shift ? { commandId: 'view.stepSecond', args: { delta: -1 } } : { commandId: 'view.stepFrame', args: { delta: -1 } }
    case 'ArrowRight':
      return shift ? { commandId: 'view.stepSecond', args: { delta: 1 } } : { commandId: 'view.stepFrame', args: { delta: 1 } }
    case 'Home':
      return { commandId: 'view.goStart', args: {} }
    case 'End':
      return { commandId: 'view.goEnd', args: {} }
    case 'Escape':
    case 'Esc':
      return { commandId: 'view.clearSelection', args: {} }
    default:
      return null
  }
}
