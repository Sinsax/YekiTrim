#!/usr/bin/env node
// Dhampir 文档层时间轴（N1 前置）静态 / 绑定 / 只读数据通路检查。
//
// 守什么：
//   A. 数据通路：PolishPreview.projectDoc() -> dhampir_project_doc（Dhampir 与 DOM 两条命名空间）；
//      EditorHost.projectDoc() 透传；dhampir-frame-eval.doc() 存在。
//   B. 独立页签：EditorHost 默认事件时间轴；TimelineEditor 与文档层都用 v-show（不卸载 / 不替换）。
//   C. 文档层组件：只读 doc；view 全部走 editor-view.js 的 reduceView；不碰 editor-store / doc 命令。
//   D. 模板绑定：@vue/compiler-sfc 编译无错、没有 _ctx.*（模板标识符都在 setup 里定义过）。
//   E. dhampir-frame-eval.doc() 的真函数冒烟。
//
// 运行：node webui/scripts/check-dhampir-layer-timeline.mjs

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDhampirFrameEval } from '../src/polish/dhampir-frame-eval.js'
import { createCommandLog, createEditorCommandClient } from '../src/polish/editor-commands.js'
import { buildLayerClipboard, validateLayerClipboard, resolvePasteTrack, clipboardPasteArgs } from '../src/polish/editor-clipboard.js'
import {
  DEFAULT_KEYMAP, compileKeymap, chordFromEvent, matchKeymap, composeCommandSpecs,
  buildCommandContext, buildContextMenu, resolveCommandArgs,
} from '../src/polish/editor-command-registry.js'

const WEBUI = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(join(WEBUI, 'package.json'))
const sfc = require('@vue/compiler-sfc')

let failed = 0
function check(name, ok, detail) {
  if (ok) console.log('  ok   ' + name)
  else {
    failed += 1
    console.log('  FAIL ' + name)
    if (detail) console.log('         ' + detail)
  }
}

const layerVue = readFileSync(join(WEBUI, 'src/stages/polish/DhampirLayerTimeline.vue'), 'utf8')
const editorHost = readFileSync(join(WEBUI, 'src/stages/polish/EditorHost.vue'), 'utf8')
const previewVue = readFileSync(join(WEBUI, 'src/components/PolishPreview.vue'), 'utf8')
const frameEval = readFileSync(join(WEBUI, 'src/polish/dhampir-frame-eval.js'), 'utf8')
const editorView = readFileSync(join(WEBUI, 'src/polish/editor-view.js'), 'utf8')
const polishWorkbench = readFileSync(join(WEBUI, 'src/stages/polish/PolishWorkbench.vue'), 'utf8')
const editorCommandsJs = readFileSync(join(WEBUI, 'src/polish/editor-commands.js'), 'utf8')

check('editor-view.js 导出 doc 派生纯函数（timelineEndFrame / trackLayerIds / allLayerIds / rulerTicks）',
  ['timelineEndFrame', 'trackLayerIds', 'allLayerIds', 'rulerTicks'].every((n) => new RegExp('export function ' + n + '\\(').test(editorView)))

// ── A. 只读 doc 数据通路 ────────────────────────────────────────────────────

const previewExpose = (previewVue.match(/defineExpose\(\{([\s\S]*?)\n\}\)/) || [])[1] || ''
const hostExpose = (editorHost.match(/defineExpose\(\{([\s\S]*?)\n\}\)/) || [])[1] || ''

check('PolishPreview 定义 projectDoc() 并调 dhampir_project_doc',
  /function projectDoc\(\)/.test(previewVue)
    && /dhampirPkgNs\.dhampir_project_doc/.test(previewVue)
    && /domFrameEval\.doc/.test(previewVue),
  '需要 dhampirPkgNs + domFrameEval.doc 两条命名空间回落')
check('PolishPreview defineExpose 含 projectDoc', /\bprojectDoc\b/.test(previewExpose))
check('EditorHost 定义 projectDoc() 并透传 previewRef.projectDoc',
  /function projectDoc\(\)/.test(editorHost) && /previewRef\.value\?\.projectDoc\?\.\(\)/.test(editorHost))
check('EditorHost defineExpose 含 projectDoc / getLayerTimeline',
  /\bprojectDoc\b/.test(hostExpose) && /\bgetLayerTimeline\b/.test(hostExpose))
check('dhampir-frame-eval 提供 doc() 只读入口（dhampir_project_doc）',
  /function doc\(\)/.test(frameEval) && /pkgNs\.dhampir_project_doc/.test(frameEval)
    && /\n\s*doc,\n/.test(frameEval))

// ── B. 独立页签，不替换 TimelineEditor ───────────────────────────────────────

const hasViewTabs = (s) => /const viewTab = ref\('events'\)/.test(s)
  && /<TimelineEditor[\s\S]{0,400}?v-show="viewTab === 'events'"/.test(s)
  && /<DhampirLayerTimeline[\s\S]{0,300}?v-show="viewTab === 'layers'"/.test(s)
  && !/v-if="viewTab/.test(s)

check('EditorHost：默认事件时间轴 + 文档层本地页签，二者 v-show 不卸载', hasViewTabs(editorHost))
check('EditorHost 仍保留 TimelineEditor / PolishPreview / props-target',
  editorHost.includes('<TimelineEditor') && editorHost.includes('<PolishPreview')
    && editorHost.includes('props-target="#polish-props-dock"'))
check('EditorHost 向文档层传 getDoc / active / dir',
  /:get-doc="projectDoc"/.test(editorHost) && /:active="viewTab === 'layers' && active"/.test(editorHost)
    && /<DhampirLayerTimeline[\s\S]{0,300}?:dir="dir"/.test(editorHost))
check('编辑模式 active 链：PolishWorkbench mode=edit → EditorHost → 文档层',
  /<EditorHost[\s\S]{0,400}?:active="mode === 'edit'"/.test(polishWorkbench)
    && /active: \{ type: Boolean, default: true \}/.test(editorHost))
check('文档层不是新路由：路由表没加 stage-polish-layer（避免动模式页签守卫）',
  !readFileSync(join(WEBUI, 'src/router.js'), 'utf8').includes('stage-polish-layer'))

// ── C. 组件：只读 doc、view 全走 reduceView ─────────────────────────────────

const usesViewOnly = (s) =>
  /from '\.\.\/\.\.\/polish\/editor-view'/.test(s)
  && /\breduceView\b/.test(s) && /\bcreateEditorView\b/.test(s)
  && /\bpickLayerAt\b/.test(s) && /\bsnapFrame\b/.test(s)
  && /\bcollectSnapTargets\b/.test(s) && /\brulerTicks\b/.test(s)
  && /\btimelineEndFrame\b/.test(s) && /\bmatchKeymap\b/.test(s) && /\bDEFAULT_KEYMAP\b/.test(s)
  && !/editor-store/.test(s) && !/editorStore/.test(s)
  && !/\.commandApply\s*\(/.test(s)
  && !/\bfetch\s*\(/.test(s) && !/localStorage/.test(s)

check('DhampirLayerTimeline：view 走 editor-view.js；不碰 editor-store / 不直连 commandApply / 无 IO',
  usesViewOnly(layerVue))

const commands = [
  'view.setPlayhead', 'view.zoomBy', 'view.zoomFit', 'view.toggleSnap',
  'view.rangeSelect', 'view.toggleSelect', 'view.select', 'view.clearSelection',
  'view.tick', 'view.playPause', 'view.setScroll',
]
check('DhampirLayerTimeline：N1 view 命令齐全', commands.every((c) => layerVue.includes(c)),
  '缺：' + commands.filter((c) => !layerVue.includes(c)).join(', '))

check('DhampirLayerTimeline：标尺拖动 / Ctrl 滚轮缩放 / Alt 关吸附 / Shift 连选',
  /@pointerdown="onRulerDown"/.test(layerVue)
    && /@wheel="onWheel"/.test(layerVue) && /e\.ctrlKey \|\| e\.metaKey/.test(layerVue)
    && /e\.preventDefault\(\)/.test(layerVue) && /e\.altKey/.test(layerVue)
    && /e\.shiftKey/.test(layerVue) && /matchKeymap\(KEYMAP, e, commandContext\.value, specMap\.value\)/.test(layerVue)
    && /isEditableKeyEvent\(e\)/.test(layerVue))
check('DhampirLayerTimeline：吸附只画参考线（guideFrame），不改 doc',
  /guideFrame/.test(layerVue) && /snapFrame\(/.test(layerVue) && /collectSnapTargets\(/.test(layerVue)
    && /dl-guide/.test(layerVue))
check('DhampirLayerTimeline：doc 由 getDoc 读入；无 fetch / 本地存储写回',
  /props\.getDoc/.test(layerVue) && /getDoc: \{ type: Function/.test(layerVue)
    && /doc\.value = parsed/.test(layerVue)
    && !/\bfetch\s*\(/.test(layerVue) && !/localStorage/.test(layerVue))

// ── C2. N2：真实 dispatch / undo-redo / 结果与 issues ───────────────────────

const n2Ids = ['timeline.split', 'timeline.trim', 'timeline.move', 'timeline.remove',
  'timeline.ripple_trim', 'timeline.roll', 'timeline.slip', 'timeline.slide']
check('N2：editorCommands.dispatch 走现有 command id（不直连 commandApply）',
  /props\.editorCommands/.test(layerVue) && /ec\.dispatch\(/.test(layerVue)
    && !/\.commandApply\s*\(/.test(layerVue) && n2Ids.every((c) => layerVue.includes(c)),
  '缺：' + n2Ids.filter((c) => !layerVue.includes(c)).join(', '))
check('N2：成功后 refreshDoc(true) + reconcileView；失败显示 issues',
  /refreshDoc\(true\)/.test(layerVue) && /reconcileView\(/.test(layerVue)
    && /lastOutcome\.issues/.test(layerVue) && /issueText\(/.test(layerVue))
check('N2：undo/redo 走 editorCommands.undo/redo，并刷新 doc/view',
  /ec\.undo/.test(layerVue) && /ec\.redo/.test(layerVue)
    && /historyStep\('undo', source\)/.test(layerVue) && /historyStep\('redo', source\)/.test(layerVue)
    && /function historyStep\(/.test(layerVue))
check('N2：editorCommands 从 PolishWorkbench → EditorHost → 文档层（同一实例）',
  /:editor-commands="editorCommands"/.test(polishWorkbench) && /:editor-commands="editorCommands"/.test(editorHost)
    && /editorCommands,/.test(polishWorkbench) && /editorCommands: \{ type: Object/.test(editorHost)
    && /editorCommands: \{ type: Object/.test(layerVue))
check('N2：PolishPreview 暴露 projectUndo/projectRedo（dhampir_project_undo/redo）',
  /function projectUndo\(\)/.test(previewVue) && /function projectRedo\(\)/.test(previewVue)
    && /dhampirPkgNs\.dhampir_project_undo/.test(previewVue) && /dhampirPkgNs\.dhampir_project_redo/.test(previewVue)
    && /\bprojectUndo\b/.test(previewExpose) && /\bprojectRedo\b/.test(previewExpose))
check('N2：DOM 求值腿也能 commandSpecs / editorState / commandApply / undo / redo',
  /function commandSpecs\(\)/.test(frameEval) && /function editorState\(\)/.test(frameEval)
    && /function commandApply\(/.test(frameEval) && /function undo\(\)/.test(frameEval) && /function redo\(\)/.test(frameEval))
check('N2：editorCommands 客户端有 undo/redo + history.undo/redo 日志',
  /undo\(options = \{\}\)/.test(editorCommandsJs) && /redo\(options = \{\}\)/.test(editorCommandsJs)
    && /history\.undo/.test(editorCommandsJs) && /history\.redo/.test(editorCommandsJs)
    && /historyStep\('projectUndo'/.test(editorCommandsJs))
check('N2：明确记录内存会话（不写回 polish.toml / 工程文件）',
  /不写回 polish\.toml/.test(layerVue) && /内存 PROJECT/.test(layerVue))

// ── C3. editorCommands 客户端：fake host（baseRev / 日志 / undo / redo）──────

{
  const log = createCommandLog()
  const calls = []
  let rev = 4
  const host = {
    commandSpecs: () => JSON.stringify([{ id: 'timeline.split', title: 'Split', scope: 'doc', args_schema: {} }]),
    editorState: () => JSON.stringify({ rev, history: { canUndo: false, canRedo: false } }),
    commandApply: (id, argsJson, baseRev) => {
      calls.push({ id, argsJson, baseRev })
      rev += 1
      return JSON.stringify({ ok: true, rev, summary: 's', issues: [], history: { canUndo: true, canRedo: false } })
    },
    projectUndo: () => { calls.push({ undo: true }); rev += 1; return JSON.stringify({ ok: true, summary: 'u', issues: [] }) },
    projectRedo: () => { calls.push({ redo: true }); rev += 1; return JSON.stringify({ ok: true, summary: 'r', issues: [] }) },
  }
  const client = createEditorCommandClient(host, { log })
  const res = client.dispatch('timeline.split', { layer: 'c', at: 75 }, { source: 'menu' })
  const undo = client.undo({ source: 'key' })
  const redo = client.redo({ source: 'key' })
  check('N2：editorCommands.dispatch 用 editorState.rev 作 baseRev 并记日志',
    res.ok && calls[0].baseRev === 4 && JSON.parse(calls[0].argsJson).at === 75
      && log.entries[0].status === 'applied' && log.entries[0].source === 'menu')
  check('N2：editorCommands undo/redo 走 projectUndo/projectRedo 并记 history.* 日志',
    undo.ok && redo.ok && calls.some((c) => c.undo) && calls.some((c) => c.redo)
      && log.entries.some((e) => e.commandId === 'history.undo' && e.status === 'applied')
      && log.entries.some((e) => e.commandId === 'history.redo' && e.status === 'applied'))
}

// ── C4. N4：剪贴板 / 默认键位 / 右键菜单 ────────────────────────────────────

{
  const n4Doc = {
    assets: [{ id: 'clip', kind: 'video', name: 'clip', uri: 'clip.mp4' }],
    timeline: {
      timebase: { num: 30, den: 1 },
      tracks: [
        { id: 'v1', kind: 'video', layers: [
          { id: 'a', start: 0, end: 30, source: { asset_id: 'clip', source_in: 0, source_rate: 1 } },
          {
            id: 'c', start: 60, end: 90, opacity: 0.75,
            source: { asset_id: 'clip', source_in: 0, source_rate: 1 },
            effects: [{ kind: 'gaussian_blur', params: { radius: 4 } }],
            keyframes: [{ frame: 0, target: 'opacity', value: 0.2, easing: 'linear' }],
            transition_in: { kind: 'cross_dissolve', duration: 5 },
          },
        ] },
        { id: 'v2', kind: 'video', layers: [{ id: 'd', start: 10, end: 50 }] },
      ],
    },
  }
  const n4View = { selectedIds: ['c'], playhead: 75, zoomPxPerFrame: 60, scrollX: 0, snap: true, tool: 'select', playing: false }
  const built = buildLayerClipboard(n4Doc, ['c'], { documentId: 'clip-a' })
  check('N4：copy 载荷 = {format,version,timebase,layers,assets?,documentId?}', built.ok
    && built.clipboard.format === 'dhampir/layers' && built.clipboard.version === 1
    && built.clipboard.timebase.num === 30 && built.clipboard.layers.length === 1
    && built.clipboard.documentId === 'clip-a'
    && built.clipboard.assets.some((a) => a.id === 'clip'), JSON.stringify(built.issues || []))
  const copiedLayer = built.clipboard && built.clipboard.layers[0]
  check('N4：copy 原样带过效果 / 关键帧 / 转场 / opacity', !!copiedLayer
    && copiedLayer.effects[0].kind === 'gaussian_blur'
    && copiedLayer.keyframes[0].target === 'opacity'
    && copiedLayer.transition_in.kind === 'cross_dissolve'
    && copiedLayer.opacity === 0.75)
  check('N4：copy 是深拷贝（改载荷不动原文档）',
    copiedLayer !== n4Doc.timeline.tracks[0].layers[1]
      && copiedLayer.effects !== n4Doc.timeline.tracks[0].layers[1].effects)
  check('N4：同文档同时基 → validate ok',
    validateLayerClipboard(built.clipboard, n4Doc, { documentId: 'clip-a' }).ok)
  check('N4：跨文档 → cross_document 明确报错',
    validateLayerClipboard(built.clipboard, n4Doc, { documentId: 'clip-b' }).issues
      .some((i) => i.code === 'cross_document'))
  check('N4：跨时基 → timebase_mismatch 明确报错（不换算）',
    validateLayerClipboard(built.clipboard,
      { ...n4Doc, timeline: { ...n4Doc.timeline, timebase: { num: 60, den: 1 } } },
      { documentId: 'clip-a' }).issues.some((i) => i.code === 'timebase_mismatch'))
  check('N4：未知素材 → unknown_asset',
    validateLayerClipboard(built.clipboard, { ...n4Doc, assets: [] }, { documentId: 'clip-a' })
      .issues.some((i) => i.code === 'unknown_asset'))
  check('N4：坏格式 / 空剪贴板 → 明确 issue',
    validateLayerClipboard({ format: 'nope' }, n4Doc).issues.some((i) => i.code === 'bad_clipboard_format')
      && validateLayerClipboard({ ...built.clipboard, layers: [] }, n4Doc).issues
        .some((i) => i.code === 'empty_clipboard'))
  check('N4：paste args = {layers,timebase,track,at}；at=播放头、track=播放头所在轨', (() => {
    const args = clipboardPasteArgs(built.clipboard, { track: 'v1', at: 120 })
    return Array.isArray(args.layers) && args.layers.length === 1 && args.track === 'v1' && args.at === 120
      && args.timebase.num === 30 && resolvePasteTrack(n4Doc, { selectedIds: ['c'], at: 75 }) === 'v1'
      && resolvePasteTrack(n4Doc, { selectedIds: [], at: 45 }) === 'v2'
      && resolvePasteTrack(n4Doc, { selectedIds: ['d'], at: 120 }) === 'v2'
      && resolvePasteTrack(n4Doc, { selectedIds: ['d'], at: 75, trackId: 'v1' }) === 'v1'
  })())

  const km = compileKeymap(DEFAULT_KEYMAP)
  const findKey = (chord) => km.find((e) => e.chord === chord)
  const table = [
    ['Space', 'view.playPause'], ['ArrowLeft', 'view.stepFrame'], ['ArrowRight', 'view.stepFrame'],
    ['Shift+ArrowLeft', 'view.stepSecond'], ['Shift+ArrowRight', 'view.stepSecond'],
    ['Home', 'view.goStart'], ['End', 'view.goEnd'], ['S', 'timeline.split'],
    ['Delete', 'timeline.remove'], ['Shift+Delete', 'timeline.remove'],
    ['Mod+Z', 'history.undo'], ['Mod+Shift+Z', 'history.redo'],
    ['Mod+C', 'clipboard.copy'], ['Mod+X', 'clipboard.cut'], ['Mod+V', 'clipboard.paste'],
    ['Mod+A', 'view.selectAll'], ['Escape', 'view.clearSelection'],
    ['C', 'view.toolRazor'], ['V', 'view.toolSelect'], ['N', 'view.toggleSnap'],
  ]
  check('N4：默认键位 20 条逐条等于契约表（commandId）',
    table.length === km.length && table.every(([chord, id]) => (findKey(chord) || {}).commandId === id),
    JSON.stringify(table.filter(([chord, id]) => (findKey(chord) || {}).commandId !== id)))
  check('N4：带参键位（±1 帧 / ±1 秒 / ripple）',
    findKey('ArrowLeft').args.delta === -1 && findKey('ArrowRight').args.delta === 1
      && findKey('Shift+ArrowLeft').args.delta === -1 && findKey('Shift+ArrowRight').args.delta === 1
      && findKey('Delete').args.ripple !== true && findKey('Shift+Delete').args.ripple === true)
  check('N4：chordFromEvent 归一（Mod=Ctrl/Cmd，空格，Esc）',
    chordFromEvent({ key: 'z', ctrlKey: true, shiftKey: true }) === 'Mod+Shift+Z'
      && chordFromEvent({ key: 'z', metaKey: true }) === 'Mod+Z'
      && chordFromEvent({ key: ' ' }) === 'Space'
      && chordFromEvent({ key: 'Escape' }) === 'Escape')
  check('N4：同 chord + 同 scope 冲突 → compileKeymap 抛错；异 scope 允许', (() => {
    let threw = false
    try { compileKeymap([{ chord: 'S', commandId: 'a' }, { chord: 's', commandId: 'b' }]) } catch { threw = true }
    let allowed = false
    try {
      allowed = compileKeymap([
        { chord: 'S', commandId: 'a' },
        { chord: 'S', commandId: 'b', scope: 'dialog' },
      ]).length === 2
    } catch { allowed = false }
    return threw && allowed
  })())

  const fakeWasmSpecs = [
    { id: 'timeline.split', title: 'Split', scope: 'doc', args_schema: {} },
    { id: 'timeline.remove', title: 'Remove', scope: 'doc', args_schema: {} },
  ]
  const specs = composeCommandSpecs(fakeWasmSpecs)
  const specById = new Map(specs.map((s) => [s.id, s]))
  const ctx = buildCommandContext({
    doc: n4Doc, view: n4View, canUndo: true, canRedo: false,
    clipboard: built.clipboard, documentId: 'clip-a',
  })
  check('N4：composeCommandSpecs 合并 wasm 命令与 Web 命令（含 when/defaultShortcuts）',
    specById.get('timeline.split').when(ctx) === true
      && specById.get('timeline.split').defaultShortcuts.includes('S')
      && specById.has('clipboard.paste') && specById.has('history.undo')
      && specById.get('clipboard.paste').when(ctx) === true
      && specById.get('history.redo').when(ctx) === false)
  check('N4：matchKeymap → S 切分；播放头不在层内时 when=false → null',
    (matchKeymap(km, { key: 's' }, ctx, specById) || {}).commandId === 'timeline.split'
      && matchKeymap(km, { key: 's' },
        buildCommandContext({ doc: n4Doc, view: { ...n4View, playhead: 10 }, clipboard: built.clipboard, documentId: 'clip-a' }),
        specById) === null
      && (matchKeymap(km, { key: 'Delete', shiftKey: true }, ctx, specById) || {}).args.ripple === true
      && (matchKeymap(km, { key: 'z', ctrlKey: true }, ctx, specById) || {}).commandId === 'history.undo'
      && matchKeymap(km, { key: 'z', ctrlKey: true, shiftKey: true }, ctx, specById) === null)
  check('N4：matchKeymap → Mod+C / Mod+V（剪贴板有效）走 commandId',
    (matchKeymap(km, { key: 'c', ctrlKey: true }, ctx, specById) || {}).commandId === 'clipboard.copy'
      && (matchKeymap(km, { key: 'v', ctrlKey: true }, ctx, specById) || {}).commandId === 'clipboard.paste'
      && matchKeymap(km, { key: 'v', ctrlKey: true },
        buildCommandContext({ doc: n4Doc, view: n4View, clipboard: null, documentId: 'clip-a' }), specById) === null)
  check('N4：resolveCommandArgs 从上下文补齐键位 args（S → {layer,at}）',
    JSON.stringify(resolveCommandArgs('timeline.split', {}, ctx)) === JSON.stringify({ layer: 'c', at: 75 })
      && JSON.stringify(resolveCommandArgs('timeline.remove', {}, ctx)) === JSON.stringify({ layer: 'c' })
      && JSON.stringify(resolveCommandArgs('timeline.remove', { ripple: true }, ctx)) === JSON.stringify({ layer: 'c', ripple: true })
      && JSON.stringify(resolveCommandArgs('timeline.move', {}, ctx)) === JSON.stringify({ layer: 'c', to: 75 }))

  const layerMenu = buildContextMenu(specs, ctx, { onLayer: true, frame: 70, trackId: 'v1' })
  const emptyMenu = buildContextMenu(specs, ctx, { onLayer: false, frame: 120, trackId: 'v1' })
  const splitLayer = layerMenu.find((i) => i.commandId === 'timeline.split')
  const splitEmpty = emptyMenu.find((i) => i.commandId === 'timeline.split')
  check('N4：键位 / 菜单 / 工具条得到同一份 split args（三入口同一 doc）',
    JSON.stringify(resolveCommandArgs('timeline.split', {}, ctx)) === JSON.stringify(splitLayer.args)
      && JSON.stringify({ layer: 'c', at: 75 }) === JSON.stringify(splitLayer.args))
  check('N4：右键菜单项 = {commandId,args,when}（并带 title/reason）',
    layerMenu.length > 0 && layerMenu.every((i) => typeof i.commandId === 'string'
      && i.args && typeof i.args === 'object' && typeof i.when === 'boolean'
      && typeof i.title === 'string' && typeof i.reason === 'string'))
  check('N4：层上右键 → at=播放头；空白右键 → at=点击帧',
    splitLayer.args.at === 75 && splitEmpty.args.at === 120,
    JSON.stringify({ layer: splitLayer.args, empty: splitEmpty.args }))
  check('N4：when=false 的菜单项带禁用原因',
    splitEmpty.when === false && splitEmpty.reason.length > 0
      && layerMenu.filter((i) => !i.when).every((i) => i.reason.length > 0))
  check('N4：右键空白的 paste args 用点击帧；跨文档时 when=false + 原因',
    (() => {
      const paste = emptyMenu.find((i) => i.commandId === 'clipboard.paste')
      const other = buildContextMenu(specs,
        buildCommandContext({ doc: n4Doc, view: n4View, clipboard: built.clipboard, documentId: 'clip-b' }),
        { onLayer: false, frame: 120, trackId: 'v1' }).find((i) => i.commandId === 'clipboard.paste')
      return paste.when === true && paste.args.at === 120 && paste.args.trackId === 'v1'
        && other.when === false && /文档/.test(other.reason)
    })())
  check('N4：history 读 camelCase（wasm HistoryView canUndo/undoLabel）——undo 的 when 才能为真',
    /history\?\.canUndo|historyView\.value\.canUndo/.test(layerVue)
      && /historyView\.value\.canUndo \?\? historyView\.value\.can_undo/.test(layerVue)
      && /historyView\.value\.undoLabel \|\| historyView\.value\.undo_label/.test(layerVue))
  check('N4：组件只有一个 dispatchCommand，键位 / 菜单 / 工具条 / 命令面板都走它',
    /function dispatchCommand\(/.test(layerVue)
      && /dispatchCommand\(hit\.commandId, hit\.args, 'key'\)/.test(layerVue)
      && /resolveCommandArgs\(commandId, args, commandContext\.value\)/.test(layerVue)
      && /dispatchCommand\(item\.commandId, item\.args \|\| \{\}, 'menu'\)/.test(layerVue)
      && /dispatchCommand\('[^']+', \{[^\n]*, 'toolbar'\)/.test(layerVue)
      && /dispatchCommand\(rawCommand\.value, args, 'palette'\)/.test(layerVue)
      && !/@click="runCommand\(/.test(layerVue) && !/editShortcut\(/.test(layerVue))
  check('N4：组件不再手写快捷键分支；用 matchKeymap + DEFAULT_KEYMAP',
    /matchKeymap\(KEYMAP, e, commandContext\.value, specMap\.value\)/.test(layerVue)
      && /const KEYMAP = compileKeymap\(DEFAULT_KEYMAP\)/.test(layerVue)
      && /isEditableKeyEvent\(e\)/.test(layerVue))
  check('N4：右键监听在层 / 轨道，菜单为 role=menu + disabled + reason',
    /@contextmenu\.prevent\.stop="onLayerContextMenu\(\$event, layer, ti\)"/.test(layerVue)
      && /@contextmenu\.prevent="onLaneContextMenu\(\$event, ti\)"/.test(layerVue)
      && /role="menuitem"/.test(layerVue) && /:disabled="!item\.when"/.test(layerVue)
      && /item\.reason/.test(layerVue))
}

// ── D. 模板绑定（@vue/compiler-sfc）─────────────────────────────────────────

let parseErrors = []
let templateErrors = []
let scriptError = ''
let ctxRefs = []
try {
  const { descriptor, errors } = sfc.parse(layerVue, { filename: 'DhampirLayerTimeline.vue' })
  parseErrors = errors || []
  if (!parseErrors.length) {
    const compiled = sfc.compileScript(descriptor, { id: 'layer-smoke' })
    const tpl = sfc.compileTemplate({
      source: descriptor.template.content,
      filename: 'DhampirLayerTimeline.vue',
      id: 'layer-smoke',
      compilerOptions: { bindingMetadata: compiled.bindings },
    })
    templateErrors = tpl.errors || []
    ctxRefs = [...new Set([...tpl.code.matchAll(/_ctx\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1]))]
  }
} catch (err) {
  scriptError = String((err && err.message) || err)
}

check('DhampirLayerTimeline：SFC 解析 / 脚本编译无错', parseErrors.length === 0 && !scriptError,
  scriptError || parseErrors.map((e) => e.message || String(e)).join(' | '))
check('DhampirLayerTimeline：模板编译无错', templateErrors.length === 0,
  templateErrors.map((e) => e.message || String(e)).join(' | '))
check('DhampirLayerTimeline：模板没有未定义绑定（_ctx.* 为空）', ctxRefs.length === 0, ctxRefs.join(', '))

// ── E. dhampir-frame-eval.doc() 冒烟 ────────────────────────────────────────

const fakeDoc = JSON.stringify({ project_schema: 2, timeline: { timebase: { num: 30, den: 1 }, tracks: [] } })
const fakeNs = {
  dhampir_project_open: () => JSON.stringify({ ok: true }),
  dhampir_project_frame: () => '{}',
  dhampir_project_doc: () => fakeDoc,
}
const evalr = createDhampirFrameEval(fakeNs)
check('createDhampirFrameEval().doc() 原样返回 dhampir_project_doc()',
  evalr.doc() === fakeDoc)
const evalNoDoc = createDhampirFrameEval({ ...fakeNs, dhampir_project_doc: undefined })
check('createDhampirFrameEval().doc() 缺导出时返回 null 字符串', evalNoDoc.doc() === 'null')

// ── F. 变异自证（内存改字符串，不写盘）──────────────────────────────────────

const mutatedTabs = editorHost.replace("v-show=\"viewTab === 'events'\"", "v-if=\"viewTab === 'events'\"")
check('[变异] 文档层页签改成 v-if → 判据翻面', hasViewTabs(mutatedTabs) === false)
const mutatedViewOnly = layerVue.replace("import { isEditableKeyEvent } from '../../utils'", "import { isEditableKeyEvent } from '../../utils'\nimport { createEditorStore } from '../../polish/editor-store'")
check('[变异] 组件 import editor-store → 判据翻面', usesViewOnly(mutatedViewOnly) === false)
const mutatedDispatch = layerVue.replace('ec.dispatch(', 'ec.commandApply(')
check('[变异] 组件绕过 editorCommands.dispatch 直调 commandApply → 判据翻面',
  /\.commandApply\s*\(/.test(mutatedDispatch))
const mutatedDoc = previewVue.replaceAll('dhampir_project_doc', 'dhampir_project_nope')
check('[变异] preview 的 dhampir_project_doc 改坏 → 判据翻面',
  !/dhampirPkgNs\.dhampir_project_doc/.test(mutatedDoc))

// ── 可选：Vite SSR 冒烟（node ... --ssr；gate 默认不跑）──────────────────────

if (process.argv.includes('--ssr')) {
  const { pathToFileURL } = await import('node:url')
  const { tmpdir } = await import('node:os')
  const viteMod = await import(pathToFileURL(require.resolve('vite')).href)
  const createServer = viteMod.createServer || viteMod.default?.createServer
  const server = await createServer({
    root: WEBUI,
    cacheDir: join(tmpdir(), 'yekitrim-vite-ssr-smoke'),
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'error',
  })
  try {
    const mod = await server.ssrLoadModule('/src/stages/polish/DhampirLayerTimeline.vue')
    const vue = await import(pathToFileURL(require.resolve('vue')).href)
    const ssr = await import(pathToFileURL(require.resolve('vue/server-renderer')).href)
    const doc = {
      project_schema: 2,
      timeline: {
        timebase: { num: 30, den: 1 },
        tracks: [
          { id: 'v1', kind: 'video', layers: [{ id: 'layer-a', start: 0, end: 100 }, { id: 'layer-b', start: 30, end: 60 }] },
          { id: 'v2', kind: 'video', layers: [{ id: 'layer-c', start: 40, end: 80 }] },
        ],
      },
    }
    const html = await ssr.renderToString(vue.createSSRApp(mod.default, {
      dir: 'ssr',
      active: true,
      getDoc: () => JSON.stringify(doc),
    }))
    check('SSR：带 doc 渲染出 layer id / 刻度 / 帧数读数',
      html.includes('layer-a') && html.includes('layer-c') && html.includes('dl-tick') && html.includes('100 帧'))
  } finally {
    await server.close()
  }
}

// ── 可选：真实 wasm 命令冒烟（node ... --wasm；gate 默认不跑）────────────────

if (process.argv.includes('--wasm')) {
  const { existsSync } = await import('node:fs')
  const { pathToFileURL } = await import('node:url')
  const dhampir = resolve(WEBUI, '..', '..', 'Dhampir')
  const pkgJs = join(dhampir, 'crates/dhampir-wasm/www/pkg/dhampir_wasm.js')
  const wasmPath = join(dhampir, 'crates/dhampir-wasm/www/pkg/dhampir_wasm_bg.wasm')
  const sample = join(dhampir, 'fixtures/sample-project.doc.json')
  if (!existsSync(pkgJs) || !existsSync(wasmPath) || !existsSync(sample)) {
    console.log('  SKIP --wasm：缺少 Dhampir wasm pkg 或 sample-project.doc.json')
  } else {
    const pkg = await import(pathToFileURL(pkgJs).href)
    pkg.initSync({ module: readFileSync(wasmPath) })
    check('WASM：host_api=9 且 commandSpecs=15 条', pkg.dhampir_host_api_version() === 9
      && JSON.parse(pkg.dhampir_command_specs()).length === 15)
    const sampleDoc = readFileSync(sample, 'utf8')
    const opened = JSON.parse(pkg.dhampir_project_open(sampleDoc))
    check('WASM：sample-project 载入成功', opened.ok === true, JSON.stringify(opened.issues || []).slice(0, 300))
    if (opened.ok) {
      const base = pkg.dhampir_project_doc()
      const st = JSON.parse(pkg.dhampir_editor_state())
      const split = JSON.parse(pkg.dhampir_command_apply('timeline.split', JSON.stringify({ layer: 'c', at: 75 }), st.rev))
      const after = pkg.dhampir_project_doc()
      check('WASM：dispatch split → ok / rev+1 / history.canUndo',
        split.ok === true && split.rev === st.rev + 1 && split.history && split.history.canUndo === true)
      check('WASM：split 后 doc 变了（c 被切成 c / c-b）',
        after !== base && after.includes('"c-b"'))
      const stale = JSON.parse(pkg.dhampir_command_apply('timeline.split', JSON.stringify({ layer: 'c', at: 75 }), st.rev))
      check('WASM：stale_document 拒绝且 doc 字节不变',
        stale.ok === false && stale.issues.some((i) => i.code === 'stale_document') && pkg.dhampir_project_doc() === after)
      const undo = JSON.parse(pkg.dhampir_project_undo())
      check('WASM：undo → ok 且 doc 字节恢复', undo.ok === true && pkg.dhampir_project_doc() === base)
      const redo = JSON.parse(pkg.dhampir_project_redo())
      check('WASM：redo → ok 且 doc 字节恢复', redo.ok === true && pkg.dhampir_project_doc() === after)

      // 经 editorCommands 客户端（与 UI 同一条路）再走一遍
      pkg.dhampir_project_open(sampleDoc)
      const client = createEditorCommandClient({
        commandSpecs: () => pkg.dhampir_command_specs(),
        editorState: () => pkg.dhampir_editor_state(),
        commandApply: (id, argsJson, baseRev) => pkg.dhampir_command_apply(id, argsJson, baseRev),
        projectUndo: () => pkg.dhampir_project_undo(),
        projectRedo: () => pkg.dhampir_project_redo(),
      })
      const cstate = client.editorState()
      const csplit = client.dispatch('timeline.split', { layer: 'c', at: 75 }, { source: 'menu' })
      check('WASM：editorCommands.dispatch → commandApply 成功（baseRev 自动）',
        csplit.ok === true && csplit.rev === cstate.rev + 1)
      const cundo = client.undo({ source: 'key' })
      check('WASM：editorCommands.undo → projectUndo 成功', cundo.ok === true)

      const sampleParsed = JSON.parse(sampleDoc)
      const sampleV1 = sampleParsed.timeline.tracks.find((t) => t.id === 'v1')
      const sampleC = sampleV1.layers.find((l) => l.id === 'c')
      const cases = [
        ['timeline.insert', { track: 'v1', asset: 'a.mp4', at: 90, source_in: 0, length: 10 }],
        ['timeline.trim', { layer: 'c', edge: 'in', to: 65 }],
        ['timeline.split', { layer: 'c', at: 75 }],
        ['timeline.move', { layer: 'd', to: 55 }],
        ['timeline.remove', { layer: 'd' }],
        ['timeline.set_sequence', { timebase: { num: 60, den: 1 }, width: 1280, height: 720 }],
        ['timeline.ripple_trim', { layer: 'b', edge: 'out', to: 50 }],
        ['timeline.roll', { layer: 'b', to: 65 }],
        ['timeline.slip', { layer: 'b', by: 5 }],
        ['timeline.slide', { layer: 'b', by: 5 }],
        ['timeline.setProps', { layer: 'c', path: 'opacity', value: 0.5 }],
        ['timeline.setKeyframes', { layer: 'c', target: 'opacity', keyframes: [{ frame: 0, value: 0.2 }, { frame: 5, value: 1 }] }],
        ['clipboard.paste', { layers: [sampleC], timebase: sampleParsed.timeline.timebase, track: 'v1', at: 120 }],
        ['clipboard.duplicate', { layers: ['c'] }],
        ['timeline.removeMany', { layers: ['a', 'c'] }],
      ]
      let roundtrip = 0
      for (const [id, args] of cases) {
        pkg.dhampir_project_open(sampleDoc)
        const before = pkg.dhampir_project_doc()
        const rev = JSON.parse(pkg.dhampir_editor_state()).rev
        const res = JSON.parse(pkg.dhampir_command_apply(id, JSON.stringify(args), rev))
        if (res.ok) {
          const un = JSON.parse(pkg.dhampir_project_undo())
          if (un.ok && pkg.dhampir_project_doc() === before) roundtrip += 1
        }
      }
      check('WASM：15 条命令逐条 ok + undo 后 doc 字节恢复', roundtrip === cases.length,
        roundtrip + '/' + cases.length)

      // ── N3：schema 属性 / 关键帧的 wasm 真校验 ─────────────────────────────
      pkg.dhampir_project_open(sampleDoc)
      const n3Before = pkg.dhampir_project_doc()
      const n3Rev = JSON.parse(pkg.dhampir_editor_state()).rev
      const n3Schema = JSON.parse(pkg.dhampir_editor_schema())
      check('WASM：dhampir_editor_schema 有 4 元素 / 16 特效，ParamSpec 带 label/range/step/animatable',
        n3Schema.elements.length === 4 && n3Schema.effects.length === 16
          && n3Schema.effects.every((e) => e.params.every((p) =>
            p.id && p.label && typeof p.min === 'number' && typeof p.max === 'number'
            && typeof p.step === 'number' && typeof p.animatable === 'boolean')))
      const outOfRange = JSON.parse(pkg.dhampir_command_apply(
        'timeline.setProps', JSON.stringify({ layer: 'c', path: 'opacity', value: 1.5 }), n3Rev))
      check('WASM：setProps 越界被宿主拒绝（prop_out_of_range）且 doc 字节不变',
        outOfRange.ok === false && outOfRange.issues.some((i) => i.code === 'prop_out_of_range')
          && pkg.dhampir_project_doc() === n3Before)
      const unknownPath = JSON.parse(pkg.dhampir_command_apply(
        'timeline.setProps', JSON.stringify({ layer: 'c', path: 'no.such.path', value: 0.5 }), n3Rev))
      check('WASM：setProps 未知 path 被宿主拒绝（unknown_prop_path）且 doc 字节不变',
        unknownPath.ok === false && unknownPath.issues.some((i) => i.code === 'unknown_prop_path')
          && pkg.dhampir_project_doc() === n3Before)
      const badKey = JSON.parse(pkg.dhampir_command_apply(
        'timeline.setKeyframes',
        JSON.stringify({ layer: 'c', target: 'opacity', keyframes: [{ frame: 99999, value: 0.5 }] }),
        n3Rev))
      check('WASM：setKeyframes 层内帧越界被宿主拒绝（keyframe_out_of_clip）且 doc 字节不变',
        badKey.ok === false && badKey.issues.some((i) => i.code === 'keyframe_out_of_clip')
          && pkg.dhampir_project_doc() === n3Before)
      const propOk = JSON.parse(pkg.dhampir_command_apply(
        'timeline.setProps', JSON.stringify({ layer: 'c', path: 'opacity', value: 0.5 }), n3Rev))
      const propDoc = pkg.dhampir_project_doc()
      const keyOk = JSON.parse(pkg.dhampir_command_apply(
        'timeline.setKeyframes',
        JSON.stringify({ layer: 'c', target: 'opacity', keyframes: [{ frame: 0, value: 0.2 }, { frame: 5, value: 1, easing: 'ease_in_out' }] }),
        propOk.rev))
      check('WASM：setProps / setKeyframes 成功且 rev 递增',
        propOk.ok === true && propOk.rev === n3Rev + 1 && keyOk.ok === true && keyOk.rev === n3Rev + 2
          && propDoc !== n3Before && pkg.dhampir_project_doc() !== propDoc)
      pkg.dhampir_project_undo()
      pkg.dhampir_project_undo()
      check('WASM：setProps + setKeyframes 两次 undo 后 doc 字节逐字节恢复',
        pkg.dhampir_project_doc() === n3Before)

      // ── N4：剪贴板 wasm 真校验 ─────────────────────────────────────────────
      pkg.dhampir_project_open(sampleDoc)
      const n4Base = pkg.dhampir_project_doc()
      const n4Rev0 = JSON.parse(pkg.dhampir_editor_state()).rev
      const n4Parsed = JSON.parse(n4Base)
      const n4V1 = n4Parsed.timeline.tracks.find((t) => t.id === 'v1')
      const n4C = n4V1.layers.find((l) => l.id === 'c')
      const n4Tb = n4Parsed.timeline.timebase
      const n4Args = { layers: [n4C], timebase: n4Tb, track: 'v1', at: 120 }
      const n4Paste = JSON.parse(pkg.dhampir_command_apply('clipboard.paste', JSON.stringify(n4Args), n4Rev0))
      const n4After = JSON.parse(pkg.dhampir_project_doc())
      const n4AfterLayers = n4After.timeline.tracks.find((t) => t.id === 'v1').layers
      const n4Pasted = n4AfterLayers.find((l) => l.start === 120 && l.end === 150)
      const n4AllIds = n4After.timeline.tracks.flatMap((t) => t.layers.map((l) => l.id))
      check('WASM：clipboard.paste ok / rev+1 / 新 id / 位置 120–150',
        n4Paste.ok === true && n4Paste.rev === n4Rev0 + 1 && !!n4Pasted && n4Pasted.id !== 'c'
          && new Set(n4AllIds).size === n4AllIds.length,
        JSON.stringify(n4Paste.issues || []).slice(0, 300))
      check('WASM：paste 原样带过 effects / keyframes / transition / opacity',
        !!n4Pasted
          && JSON.stringify(n4Pasted.effects) === JSON.stringify(n4C.effects)
          && JSON.stringify(n4Pasted.keyframes) === JSON.stringify(n4C.keyframes)
          && JSON.stringify(n4Pasted.transition_in) === JSON.stringify(n4C.transition_in)
          && n4Pasted.opacity === n4C.opacity)
      check('WASM：paste 后 undo → doc 字节恢复',
        JSON.parse(pkg.dhampir_project_undo()).ok === true && pkg.dhampir_project_doc() === n4Base)
      const n4Rev1 = JSON.parse(pkg.dhampir_editor_state()).rev
      const n4Mismatch = JSON.parse(pkg.dhampir_command_apply('clipboard.paste',
        JSON.stringify({ ...n4Args, timebase: { num: 60, den: 1 } }), n4Rev1))
      check('WASM：clipboard.paste 跨时基 → timebase_mismatch，doc 字节不变',
        n4Mismatch.ok === false && n4Mismatch.issues.some((i) => i.code === 'timebase_mismatch')
          && pkg.dhampir_project_doc() === n4Base)
      const n4Overlap = JSON.parse(pkg.dhampir_command_apply('clipboard.paste',
        JSON.stringify({ ...n4Args, at: 20 }), n4Rev1))
      check('WASM：clipboard.paste 重叠 → layer_overlap，doc 字节不变',
        n4Overlap.ok === false && n4Overlap.issues.some((i) => i.code === 'layer_overlap')
          && pkg.dhampir_project_doc() === n4Base)
      const n4Dup = JSON.parse(pkg.dhampir_command_apply('clipboard.duplicate', JSON.stringify({ layers: ['c'] }), n4Rev1))
      const n4DupDoc = JSON.parse(pkg.dhampir_project_doc())
      const n4DupLayer = n4DupDoc.timeline.tracks.find((t) => t.id === 'v1').layers.find((l) => l.id !== 'a' && l.id !== 'b' && l.id !== 'c')
      check('WASM：clipboard.duplicate → 原层之后 90–120，新 id',
        n4Dup.ok === true && !!n4DupLayer && n4DupLayer.start === 90 && n4DupLayer.end === 120
          && n4DupLayer.id !== 'c')
      pkg.dhampir_project_undo()
      check('WASM：duplicate undo → doc 字节恢复', pkg.dhampir_project_doc() === n4Base)
      const n4Rev2 = JSON.parse(pkg.dhampir_editor_state()).rev
      const n4Many = JSON.parse(pkg.dhampir_command_apply('timeline.removeMany', JSON.stringify({ layers: ['a', 'c'] }), n4Rev2))
      const n4ManyDoc = JSON.parse(pkg.dhampir_project_doc())
      check('WASM：timeline.removeMany 原子删除多选层',
        n4Many.ok === true
          && n4ManyDoc.timeline.tracks.find((t) => t.id === 'v1').layers.map((l) => l.id).join(',') === 'b')
      pkg.dhampir_project_undo()
      check('WASM：removeMany undo → doc 字节恢复', pkg.dhampir_project_doc() === n4Base)
    }
  }
}

// ── 汇总 ────────────────────────────────────────────────────────────────────

console.log('')
if (failed) {
  console.log('FAIL dhampir-layer-timeline: ' + failed + ' failed')
  process.exit(1)
}
console.log('ok dhampir-layer-timeline: all passed')
