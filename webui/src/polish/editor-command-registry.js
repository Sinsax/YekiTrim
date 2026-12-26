// N4 命令元数据 / 默认键位 / 右键菜单生成 —— 纯数据 + 纯函数，不 import Vue、不碰 DOM。
//
// 契约 §2.1 / §N4：
//   · 快捷键、右键菜单、命令面板/工具条都只存 { commandId, args, when }，不存 handler；
//     它们最终都调组件里的同一个 dispatchCommand(commandId, args, source)。
//   · doc 命令的 id / title / args schema 来自 wasm dhampir_command_specs()；
//     这里只补 UI 元数据（when / whenReason / 中文 label / 菜单顺序）。
//   · 默认键位表 DEFAULT_KEYMAP 是唯一一张表（chord → commandId + args）。
//     同 chord 且 scope 重叠 → compileKeymap 直接抛错（构建/加载即失败）。

import { resolvePasteTrack, validateLayerClipboard } from './editor-clipboard.js'

const hasSelection = (c) => !!(c && c.selectionCount > 0)
const hasActive = (c) => !!(c && c.activeLayer)
const activeCovers = (c) => hasActive(c) && Number(c.activeLayer.start) < c.at && c.at < Number(c.activeLayer.end)

function clipboardIssues(c) {
  if (!c || !c.clipboard) return [{ message: '剪贴板为空' }]
  return validateLayerClipboard(c.clipboard, c.doc, { documentId: c.documentId }).issues
}

function pasteTrackFor(c) {
  return resolvePasteTrack(c.doc, {
    selectedIds: c.selectedIds, at: c.at, trackId: c.menuTrackId || '',
  })
}

// ── doc 命令的 UI 元数据（when / 禁用原因 / 中文 label）────────────────────

const DOC_META = {
  'timeline.split': {
    label: '在播放头切分',
    when: activeCovers,
    whenReason: (c) => (!hasActive(c) ? '先选中一层' : '播放头不在选中层内'),
  },
  'timeline.trim': {
    label: '修剪到此处',
    when: hasActive,
    whenReason: () => '先选中一层',
  },
  'timeline.ripple_trim': {
    label: '波纹修剪到此处',
    when: hasActive,
    whenReason: () => '先选中一层',
  },
  'timeline.roll': {
    label: '卷动到播放头',
    when: hasActive,
    whenReason: () => '先选中一层',
  },
  'timeline.slip': {
    label: '滑移',
    when: (c) => hasActive(c) && !!c.activeLayer.source,
    whenReason: (c) => (hasActive(c) ? '只有素材层可滑移' : '先选中一层'),
  },
  'timeline.slide': {
    label: '滑动',
    when: hasActive,
    whenReason: () => '先选中一层',
  },
  'timeline.move': {
    label: '移到播放头',
    when: hasActive,
    whenReason: () => '先选中一层',
  },
  'timeline.remove': {
    label: '删除',
    when: hasSelection,
    whenReason: () => '没有选中层',
  },
  'timeline.removeMany': {
    label: '删除选中的层',
    when: hasSelection,
    whenReason: () => '没有选中层',
  },
}

// ── Web 侧命令（clipboard.* / history.* / view.*）────────────────────────

export const WEB_COMMAND_SPECS = [
  {
    id: 'clipboard.copy', title: 'Copy', label: '复制', scope: 'view',
    when: hasSelection, whenReason: () => '没有选中层',
  },
  {
    id: 'clipboard.cut', title: 'Cut', label: '剪切', scope: 'view',
    when: hasSelection, whenReason: () => '没有选中层',
  },
  {
    id: 'clipboard.paste', title: 'Paste', label: '粘贴到播放头', scope: 'view',
    when: (c) => clipboardIssues(c).length === 0 && !!pasteTrackFor(c),
    whenReason: (c) => {
      const issues = clipboardIssues(c)
      if (issues.length) return issues[0].message || '剪贴板不可用'
      return '没有可粘贴的轨道'
    },
  },
  {
    id: 'clipboard.duplicate', title: 'Duplicate', label: '创建副本（原层之后）', scope: 'view',
    when: hasSelection, whenReason: () => '没有选中层',
  },
  {
    id: 'history.undo', title: 'Undo', label: '撤销', scope: 'view',
    when: (c) => !!c.canUndo, whenReason: () => '没有可撤销的步骤',
  },
  {
    id: 'history.redo', title: 'Redo', label: '重做', scope: 'view',
    when: (c) => !!c.canRedo, whenReason: () => '没有可重做的步骤',
  },
  {
    id: 'view.playPause', title: 'Play/Pause', label: '播放 / 暂停', scope: 'view',
    when: () => true, whenReason: () => '',
  },
  { id: 'view.stepFrame', title: 'Step Frame', label: '逐帧', scope: 'view', when: () => true, whenReason: () => '' },
  { id: 'view.stepSecond', title: 'Step Second', label: '逐秒', scope: 'view', when: () => true, whenReason: () => '' },
  { id: 'view.goStart', title: 'Go Start', label: '到开头', scope: 'view', when: () => true, whenReason: () => '' },
  { id: 'view.goEnd', title: 'Go End', label: '到结尾', scope: 'view', when: () => true, whenReason: () => '' },
  {
    id: 'view.selectAll', title: 'Select All', label: '全选', scope: 'view',
    when: (c) => Array.isArray(c.layerIds) && c.layerIds.length > 0,
    whenReason: () => '文档没有层',
  },
  {
    id: 'view.clearSelection', title: 'Clear Selection', label: '清空选择', scope: 'view',
    when: hasSelection, whenReason: () => '没有选区',
  },
  { id: 'view.toggleSnap', title: 'Toggle Snap', label: '切换吸附', scope: 'view', when: () => true, whenReason: () => '' },
  { id: 'view.toolRazor', title: 'Razor Tool', label: '剃刀工具', scope: 'view', when: () => true, whenReason: () => '' },
  { id: 'view.toolSelect', title: 'Select Tool', label: '选择工具', scope: 'view', when: () => true, whenReason: () => '' },
  { id: 'view.setPlayhead', title: 'Set Playhead', label: '把播放头移到此帧', scope: 'view', when: () => true, whenReason: () => '' },
]

// ── N4 默认键位（契约表）──────────────────────────────────────────────────
// chord 规范：修饰键顺序 Mod → Alt → Shift，键名用 KeyboardEvent.key 的规范名
// （' ' 写 Space；Esc 写 Escape）。Mod = macOS Cmd / 其它 Ctrl。

export const DEFAULT_KEYMAP = Object.freeze([
  { chord: 'Space', commandId: 'view.playPause', args: {} },
  { chord: 'ArrowLeft', commandId: 'view.stepFrame', args: { delta: -1 } },
  { chord: 'ArrowRight', commandId: 'view.stepFrame', args: { delta: 1 } },
  { chord: 'Shift+ArrowLeft', commandId: 'view.stepSecond', args: { delta: -1 } },
  { chord: 'Shift+ArrowRight', commandId: 'view.stepSecond', args: { delta: 1 } },
  { chord: 'Home', commandId: 'view.goStart', args: {} },
  { chord: 'End', commandId: 'view.goEnd', args: {} },
  { chord: 'S', commandId: 'timeline.split', args: {} },
  { chord: 'Delete', commandId: 'timeline.remove', args: {} },
  { chord: 'Shift+Delete', commandId: 'timeline.remove', args: { ripple: true } },
  { chord: 'Mod+Z', commandId: 'history.undo', args: {} },
  { chord: 'Mod+Shift+Z', commandId: 'history.redo', args: {} },
  { chord: 'Mod+C', commandId: 'clipboard.copy', args: {} },
  { chord: 'Mod+X', commandId: 'clipboard.cut', args: {} },
  { chord: 'Mod+V', commandId: 'clipboard.paste', args: {} },
  { chord: 'Mod+A', commandId: 'view.selectAll', args: {} },
  { chord: 'Escape', commandId: 'view.clearSelection', args: {} },
  { chord: 'C', commandId: 'view.toolRazor', args: {} },
  { chord: 'V', commandId: 'view.toolSelect', args: {} },
  { chord: 'N', commandId: 'view.toggleSnap', args: {} },
])

// ── 键名 / chord 规范化 ───────────────────────────────────────────────────

function normalizeKeyName(key) {
  const raw = String(key == null ? '' : key)
  if (raw === ' ' || raw === 'Spacebar' || raw === 'Space') return 'Space'
  if (raw === 'Esc' || raw === 'Escape') return 'Escape'
  if (raw.length === 1) return raw.toUpperCase()
  return raw
}

/** 'shift + arrowleft' / 'Ctrl+Z' 之类的写法 → 规范 chord（Mod+Shift+ArrowLeft）。 */
export function canonicalChord(chord) {
  const parts = String(chord == null ? '' : chord).split('+').map((part) => part.trim()).filter(Boolean)
  const key = normalizeKeyName(parts.pop() || '')
  if (!key) return ''
  const mods = new Set()
  for (const part of parts) {
    const m = part.toLowerCase()
    if (m === 'mod' || m === 'cmd' || m === 'command' || m === 'meta' || m === 'ctrl' || m === 'control') mods.add('Mod')
    else if (m === 'alt' || m === 'option') mods.add('Alt')
    else if (m === 'shift') mods.add('Shift')
    else mods.add(part)
  }
  const ordered = ['Mod', 'Alt', 'Shift'].filter((m) => mods.has(m))
  for (const other of mods) if (!ordered.includes(other)) ordered.push(other)
  return ordered.concat([key]).join('+')
}

/** KeyboardEvent → 规范 chord；没有 key 返回 ''。Mod 合并 Ctrl/Cmd。 */
export function chordFromEvent(event) {
  if (!event) return ''
  const key = normalizeKeyName(event.key)
  if (!key || key === 'Unidentified') return ''
  const mods = []
  if (event.ctrlKey || event.metaKey) mods.push('Mod')
  if (event.altKey) mods.push('Alt')
  if (event.shiftKey) mods.push('Shift')
  return mods.concat([key]).join('+')
}

function scopesOverlap(a, b) {
  const left = a == null ? 'timeline' : a
  const right = b == null ? 'timeline' : b
  if (left === right) return true
  if (left === '*' || right === '*') return true
  if (Array.isArray(left) && Array.isArray(right)) return left.some((x) => right.includes(x))
  if (Array.isArray(left)) return left.includes(right)
  if (Array.isArray(right)) return right.includes(left)
  return false
}

/**
 * 编译默认键位：规范化 chord、标 scope；**同 chord 且 scope 重叠 → 抛错**（构建失败）。
 * 默认 scope = 'timeline'（时间轴页签激活时）；不同 scope 的 chord 可以共存。
 */
export function compileKeymap(entries = DEFAULT_KEYMAP) {
  const seen = new Map()
  const compiled = []
  for (const entry of entries || []) {
    const chord = canonicalChord(entry && entry.chord)
    if (!chord) throw new Error('keymap: 空 chord')
    if (!entry.commandId) throw new Error('keymap: ' + chord + ' 缺 commandId')
    const scope = entry.scope == null ? 'timeline' : entry.scope
    const previous = seen.get(chord) || []
    const clash = previous.find((other) => scopesOverlap(other.scope, scope))
    if (clash) {
      throw new Error('keymap conflict: ' + chord + ' → ' + clash.commandId + ' / ' + entry.commandId)
    }
    previous.push({ scope, commandId: entry.commandId })
    seen.set(chord, previous)
    compiled.push({ ...entry, chord, scope, args: entry.args || {} })
  }
  return compiled
}

/** 当前 chord 的第一个 when=true 的条目；返回 { commandId, args } 或 null。 */
export function matchKeymap(keymap, event, ctx, specs) {
  const chord = chordFromEvent(event)
  if (!chord) return null
  const byId = specs instanceof Map ? specs : new Map((specs || []).map((spec) => [spec.id, spec]))
  for (const entry of keymap || []) {
    if (entry.chord !== chord) continue
    const spec = byId.get(entry.commandId)
    if (spec && !evaluateWhen(spec, { ...ctx, args: entry.args || {} })) continue
    return { commandId: entry.commandId, args: entry.args || {} }
  }
  return null
}

// ── 上下文 / when ─────────────────────────────────────────────────────────

/** 把 doc / view 归一化成 when 要读的 CommandContext（纯派生，不改入参）。 */
export function buildCommandContext(input = {}) {
  const doc = input.doc || null
  const view = input.view || { selectedIds: [], playhead: 0 }
  const selectedIds = Array.isArray(view.selectedIds) ? view.selectedIds.map(String) : []
  const timeline = doc && doc.timeline ? doc.timeline : null
  let activeLayer = null
  let activeTrackId = ''
  const layerIds = []
  if (timeline) {
    for (const track of Array.isArray(timeline.tracks) ? timeline.tracks : []) {
      for (const layer of Array.isArray(track && track.layers) ? track.layers : []) {
        if (!layer) continue
        layerIds.push(String(layer.id))
        if (!activeLayer && String(layer.id) === selectedIds[0]) {
          activeLayer = layer
          activeTrackId = track.id == null ? '' : String(track.id)
        }
      }
    }
  }
  const at = input.at == null ? (Number(view.playhead) || 0) : Number(input.at)
  return {
    doc, view, timeline, selectedIds, selectionCount: selectedIds.length,
    activeLayer, activeTrackId, layerIds, at,
    canUndo: !!input.canUndo, canRedo: !!input.canRedo,
    clipboard: input.clipboard || null,
    documentId: input.documentId == null ? '' : String(input.documentId),
  }
}

export function evaluateWhen(spec, ctx) {
  if (!spec) return false
  if (typeof spec.when === 'function') {
    try { return !!spec.when(ctx) } catch { return false }
  }
  return spec.when !== false
}

export function whenReason(spec, ctx) {
  if (!spec) return '没有这个命令'
  if (typeof spec.whenReason === 'function') {
    try { return spec.whenReason(ctx) || '当前不可用' } catch { return '当前不可用' }
  }
  return '当前不可用'
}

/**
 * 键位 / 菜单 / 工具条共用：把上下文派生的默认参数补进 args（显式给的优先）。
 * 键位表只存 commandId（如 S → timeline.split），layer / at 这类参数在这里从上下文补齐；
 * 菜单模板直接给出同样的 args，三条入口因此得到同一份 { commandId, args }。
 */
export function resolveCommandArgs(commandId, args, ctx) {
  const a = args && typeof args === 'object' ? args : {}
  const c = ctx || {}
  const activeId = c.activeLayer ? String(c.activeLayer.id) : ''
  const at = c.at == null ? 0 : c.at
  const layer = a.layer || activeId
  switch (commandId) {
    case 'timeline.split':
      return { layer, at: a.at == null ? at : a.at }
    case 'timeline.trim':
    case 'timeline.ripple_trim':
      return { layer, edge: a.edge || 'in', to: a.to == null ? at : a.to }
    case 'timeline.move':
    case 'timeline.roll':
      return { layer, to: a.to == null ? at : a.to }
    case 'timeline.slip':
    case 'timeline.slide':
      return { layer, by: a.by == null ? 10 : a.by }
    case 'timeline.remove':
      return a.ripple ? { layer, ripple: true } : { layer }
    case 'timeline.removeMany':
      return { layers: Array.isArray(a.layers) ? a.layers : (c.selectedIds || []) }
    case 'clipboard.duplicate':
      return { layers: Array.isArray(a.layers) ? a.layers : (c.selectedIds || []) }
    default:
      return a
  }
}

/** wasm commandSpecs（id/title/scope/args_schema）+ Web 元数据 → 统一 CommandSpec 表。 */
export function composeCommandSpecs(wasmSpecs) {
  const specs = []
  const seen = new Set()
  for (const raw of Array.isArray(wasmSpecs) ? wasmSpecs : []) {
    if (!raw || !raw.id) continue
    const meta = DOC_META[raw.id] || {}
    specs.push({
      id: raw.id,
      title: raw.title || raw.id,
      label: meta.label || raw.title || raw.id,
      scope: raw.scope || 'doc',
      argsSchema: raw.args_schema || raw.argsSchema || null,
      when: meta.when || (() => true),
      whenReason: meta.whenReason || (() => '当前不可用'),
    })
    seen.add(raw.id)
  }
  for (const spec of WEB_COMMAND_SPECS) {
    if (!seen.has(spec.id)) specs.push(spec)
    seen.add(spec.id)
  }
  for (const spec of specs) {
    spec.defaultShortcuts = DEFAULT_KEYMAP
      .filter((entry) => entry.commandId === spec.id)
      .map((entry) => canonicalChord(entry.chord))
  }
  return specs
}

export function specsById(specs) {
  return new Map((Array.isArray(specs) ? specs : []).map((spec) => [spec.id, spec]))
}

// ── 右键菜单：从 CommandSpec 生成 { commandId, args, when } ─────────────────

const layerIdOf = (c) => (c.activeLayer ? c.activeLayer.id : '')

/** 菜单模板（同一 commandId 可有多条，如 trim in/out、remove / ripple）。 */
export const CONTEXT_MENU_TEMPLATES = [
  { commandId: 'timeline.split', group: 'edit', order: 10, args: (c) => ({ layer: layerIdOf(c), at: c.at }) },
  { commandId: 'timeline.trim', group: 'edit', order: 20, label: '左修到此处', args: (c) => ({ layer: layerIdOf(c), edge: 'in', to: c.at }) },
  { commandId: 'timeline.trim', group: 'edit', order: 21, label: '右修到此处', args: (c) => ({ layer: layerIdOf(c), edge: 'out', to: c.at }) },
  { commandId: 'timeline.remove', group: 'edit', order: 30, args: (c) => ({ layer: layerIdOf(c) }) },
  { commandId: 'timeline.remove', group: 'edit', order: 31, label: '波纹删除', args: (c) => ({ layer: layerIdOf(c), ripple: true }) },
  { commandId: 'clipboard.copy', group: 'clipboard', order: 40 },
  { commandId: 'clipboard.cut', group: 'clipboard', order: 41 },
  { commandId: 'clipboard.duplicate', group: 'clipboard', order: 42 },
  { commandId: 'clipboard.paste', group: 'clipboard', order: 43, args: (c) => ({ at: c.at, trackId: c.menuTrackId || '' }) },
  { commandId: 'view.selectAll', group: 'view', order: 50 },
  { commandId: 'view.clearSelection', group: 'view', order: 51 },
  { commandId: 'view.toggleSnap', group: 'view', order: 52 },
  { commandId: 'view.playPause', group: 'view', order: 53 },
  { commandId: 'view.setPlayhead', group: 'view', order: 54, label: '把播放头移到此帧', args: (c) => ({ frame: c.at }) },
]

/**
 * 生成右键菜单项。click = { onLayer, frame, trackId? }。
 *   · 在层上右键：at = view.playhead（选区已由调用方决定是否变更）；
 *   · 在空白处右键：at = 点击帧（契约：点空白处用点击帧作 args）。
 * 每项 = { commandId, args, when, reason, title, group, order }；when=false 时 reason 非空。
 */
export function buildContextMenu(specs, ctx, click = {}) {
  const byId = specs instanceof Map ? specs : specsById(specs)
  const onLayer = !!click.onLayer
  const clickFrame = Number.isFinite(Number(click.frame)) ? Number(click.frame) : ctx.at
  const at = onLayer ? (ctx.view && Number(ctx.view.playhead)) || ctx.at : clickFrame
  const menuCtx = { ...ctx, at, clickFrame, menuTrackId: click.trackId == null ? '' : String(click.trackId) }
  const items = []
  for (const template of CONTEXT_MENU_TEMPLATES) {
    const spec = byId.get(template.commandId)
    if (!spec) continue
    let args = {}
    try { args = template.args ? template.args(menuCtx) || {} : {} } catch { args = {} }
    const withArgs = { ...menuCtx, args }
    const when = evaluateWhen(spec, withArgs)
    items.push({
      commandId: template.commandId,
      args,
      when,
      reason: when ? '' : whenReason(spec, withArgs),
      title: template.label || spec.label || spec.title || template.commandId,
      group: template.group,
      order: template.order,
      shortcut: spec.defaultShortcuts && spec.defaultShortcuts[0] ? spec.defaultShortcuts[0] : '',
    })
  }
  items.sort((a, b) => (a.group === b.group ? a.order - b.order : a.group < b.group ? -1 : 1))
  return items
}
