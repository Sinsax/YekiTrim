#!/usr/bin/env node
// N1 view reducer 断言（纯 Node，无 Vue / 无浏览器 / 无 Dhampir wasm）。
//
// 守什么（docs/plan/editor-extension-contract.md §2.4 / N1 验收 A）：
//   · playhead 整数帧 clamp、±1 帧 / ±1 秒（30 / 60 / 29.97fps）、Home/End、到结尾停；
//   · zoomAt 4..240 且指针锚点守恒；fit；8px 吸附换算（三种时基）；
//   · 选区多选、Shift 同轨区间、文档变更后剔除失效 id；
//   · 任意 view 命令不改入参（深冻结），doc / rev / history 快照不变。
//
// ⚠️ 不能在这里证明的：真实 Dhampir doc 字节 / rev / history 深度 —— Web 还没有
//    Dhampir 文档层编辑器；reduceView 根本不接收 doc，所以这里只能用冻结快照证明
//    它不碰。等文档层接入后，由那个 store 的集成测试补上。
//
// 运行：node webui/scripts/check-editor-view.mjs

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as V from '../src/polish/editor-view.js'

let passed = 0
const failures = []

function ok(name, fn) {
  try {
    fn()
    passed += 1
    console.log('  ok   ' + name)
  } catch (err) {
    failures.push(name)
    console.log('  FAIL ' + name)
    const text = String(err && (err.stack || err.message) || err)
    for (const line of text.split(String.fromCharCode(10))) console.log('         ' + line)
  }
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const key of Object.keys(value)) deepFreeze(value[key])
  }
  return value
}

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps
const at = (playhead, more = {}) => V.createEditorView({ playhead, ...more })

// ── 形状 / 常量 ────────────────────────────────────────────────────────────

ok('EditorView 形状与默认值 = 契约 §2.4', () => {
  const v = V.createEditorView()
  assert.deepEqual(Object.keys(v).sort(), ['playhead', 'playing', 'scrollX', 'selectedIds', 'snap', 'tool', 'zoomPxPerFrame'])
  assert.deepEqual(v, { selectedIds: [], playhead: 0, zoomPxPerFrame: 60, scrollX: 0, snap: true, tool: 'select', playing: false })
  assert.equal(V.createEditorView({ zoomPxPerFrame: 9999 }).zoomPxPerFrame, 240)
  assert.equal(V.createEditorView({ zoomPxPerFrame: 0 }).zoomPxPerFrame, 4)
  assert.equal(V.createEditorView({ tool: 'lasso' }).tool, 'select')
  assert.deepEqual(V.createEditorView({ selectedIds: ['a', 'a', 2, '', null] }).selectedIds, ['a', '2'])
  assert.equal(V.VIEW_ZOOM_MIN, 4)
  assert.equal(V.VIEW_ZOOM_MAX, 240)
  assert.equal(V.VIEW_SNAP_PX, 8)
})

// ── 播放头 ──────────────────────────────────────────────────────────────────

ok('clampPlayhead：整数帧、负数 / 越界 / NaN', () => {
  assert.equal(V.clampPlayhead(-1, 100), 0)
  assert.equal(V.clampPlayhead(101, 100), 100)
  assert.equal(V.clampPlayhead(10.4, 100), 10)
  assert.equal(V.clampPlayhead(10.5, 100), 11)
  assert.equal(V.clampPlayhead(NaN, 100), 0)
  assert.equal(V.clampPlayhead(50, 0), 0)
  assert.equal(V.clampPlayhead(50, -9), 0)
  assert.equal(V.clampPlayhead(50), 50)
  assert.equal(V.clampPlayhead(3.2), 3)
  assert.equal(V.clampPlayhead(9, 8.9), 8)
})

ok('时间基换算：30 / 60 / 29.97fps', () => {
  assert.equal(V.secondStepFrames({ num: 30, den: 1 }), 30)
  assert.equal(V.secondStepFrames({ num: 60, den: 1 }), 60)
  assert.equal(V.secondStepFrames({ num: 30000, den: 1001 }), 30)
  assert.equal(V.secondStepFrames(null), 30)
  assert.ok(near(V.framesPerSecond({ num: 30000, den: 1001 }), 29.97002997002997, 1e-9))
  assert.equal(V.secondsToFrame(1, { num: 30000, den: 1001 }), 30)
  assert.ok(near(V.frameToSeconds(30, { num: 30000, den: 1001 }), 1.001))
  assert.equal(V.secondsToFrame(2.5, { num: 30, den: 1 }), 75)
  assert.equal(V.frameToSeconds(75, { num: 30, den: 1 }), 2.5)
  assert.equal(V.secondsToFrame('nope', { num: 30, den: 1 }), 0)
})

ok('stepFrame ±1 帧，stepSecond ±1 秒（30 / 60 / 29.97）', () => {
  const base = at(10)
  assert.equal(V.stepFrame(base, 1, 100).playhead, 11)
  assert.equal(V.stepFrame(base, -1, 100).playhead, 9)
  assert.equal(V.stepFrame(at(0), -1, 100).playhead, 0)
  assert.equal(V.stepFrame(at(100), 1, 100).playhead, 100)
  assert.equal(V.stepSecond(base, 1, 1000, { num: 30, den: 1 }).playhead, 40)
  assert.equal(V.stepSecond(base, 1, 1000, { num: 60, den: 1 }).playhead, 70)
  assert.equal(V.stepSecond(base, 1, 1000, { num: 30000, den: 1001 }).playhead, 40)
  assert.equal(V.stepSecond(at(999), 1, 1000, { num: 30, den: 1 }).playhead, 1000)
  assert.equal(V.stepSecond(at(10), -1, 1000, { num: 30, den: 1 }).playhead, 0)
  assert.equal(V.stepFrame(at(50), 1).playhead, 51)
})

ok('goStart / goEnd', () => {
  assert.equal(V.goStart(at(99)).playhead, 0)
  assert.equal(V.goEnd(at(0), 120).playhead, 120)
  assert.equal(V.reduceView(at(50), 'view.goEnd', {}, { endFrame: 120 }).playhead, 120)
  assert.equal(V.reduceView(at(50), 'view.goStart', {}, { endFrame: 120 }).playhead, 0)
})

ok('Space 播放/暂停：停在结尾再按从 0 开始', () => {
  const p = V.togglePlay(at(30), 100)
  assert.equal(p.playing, true)
  assert.equal(p.playhead, 30)
  assert.equal(V.togglePlay(p, 100).playing, false)
  const r = V.togglePlay(at(100), 100)
  assert.equal(r.playhead, 0)
  assert.equal(r.playing, true)
})

ok('到结尾停：advancePlayback / view.tick', () => {
  const playing = at(98, { playing: true })
  assert.equal(V.advancePlayback(playing, 1, 100).playhead, 99)
  assert.equal(V.advancePlayback(playing, 1, 100).playing, true)
  const end = V.advancePlayback(at(99, { playing: true }), 1, 100)
  assert.equal(end.playhead, 100)
  assert.equal(end.playing, false)
  const over = V.advancePlayback(at(99, { playing: true }), 5, 100)
  assert.equal(over.playhead, 100)
  assert.equal(over.playing, false)
  assert.equal(V.advancePlayback(at(99), 1, 100).playing, false)
  assert.equal(V.advancePlayback(playing, 0, 100).playhead, 98)
  const viaReducer = V.reduceView(at(99, { playing: true }), 'view.tick', { deltaFrames: 1 }, { endFrame: 100 })
  assert.equal(viaReducer.playhead, 100)
  assert.equal(viaReducer.playing, false)
})

// ── 缩放 ────────────────────────────────────────────────────────────────────

ok('zoomAt：4..240 clamp + 指针锚点守恒', () => {
  const v = at(0, { zoomPxPerFrame: 60, scrollX: 300 })
  const out = V.zoomAt(v, 120, 120)
  assert.equal(out.zoomPxPerFrame, 120)
  assert.ok(near(out.scrollX, 720))
  assert.ok(near((out.scrollX + 120) / out.zoomPxPerFrame, (300 + 120) / 60))
  const back = V.zoomAt(out, 120, 60)
  assert.ok(near(back.scrollX, 300))
  assert.equal(V.zoomAt(v, 120, 1).zoomPxPerFrame, 4)
  assert.equal(V.zoomAt(v, 120, 999).zoomPxPerFrame, 240)
  const hi = V.zoomAt(v, 120, 999)
  assert.ok(near((hi.scrollX + 120) / hi.zoomPxPerFrame, 7))
  assert.equal(V.zoomAt(v, 123, 60).scrollX, 300)
  const edge = V.zoomAt(at(0, { zoomPxPerFrame: 60, scrollX: 0 }), 10, 30)
  assert.equal(edge.scrollX, 0)
  assert.equal(edge.zoomPxPerFrame, 30)
  assert.equal(V.zoomBy(v, 120, 2).zoomPxPerFrame, 120)
  assert.equal(V.zoomBy(v, 120, 0.5).zoomPxPerFrame, 30)
  assert.deepEqual(V.zoomBy(v, 120, 0), v)
})

ok('zoomFit / fitZoom', () => {
  assert.equal(V.fitZoom(1200, 300), 4)
  assert.equal(V.fitZoom(3000, 60), 50)
  assert.equal(V.fitZoom(100000, 300), 240)
  assert.equal(V.fitZoom(300, 300), 4)
  assert.equal(V.fitZoom(2400, 100, 200), 22)
  assert.equal(V.fitZoom(0, 100), 60)
  const fit = V.zoomFit(at(0, { zoomPxPerFrame: 120, scrollX: 500 }), 3000, 60)
  assert.equal(fit.zoomPxPerFrame, 50)
  assert.equal(fit.scrollX, 0)
})

ok('frameAtPointer：floor + clamp', () => {
  const v = at(0, { zoomPxPerFrame: 60, scrollX: 300 })
  assert.equal(V.frameAtPointer(v, 0), 5)
  assert.equal(V.frameAtPointer(v, 60), 6)
  assert.equal(V.frameAtPointer(v, 59.9), 5)
  assert.equal(V.frameAtPointer(v, -1000, 100), 0)
  assert.equal(V.frameAtPointer(v, 99999, 100), 100)
})

// ── 吸附 ────────────────────────────────────────────────────────────────────

ok('8px → 帧：snapThresholdFrames', () => {
  assert.ok(near(V.snapThresholdFrames(60), 8 / 60))
  assert.equal(V.snapThresholdFrames(4), 2)
  assert.ok(near(V.snapThresholdFrames(240), 1 / 30))
})

ok('snapFrame：30fps / 60fps / 29.97fps 的阈值边界', () => {
  assert.deepEqual(V.snapFrame(300.1, [0, 300, 600], 60), { frame: 300, snapped: true, target: 300 })
  assert.deepEqual(V.snapFrame(300.6, [0, 300, 600], 60), { frame: 301, snapped: false, target: null })
  assert.deepEqual(V.snapFrame(599.8, [600], 30), { frame: 600, snapped: true, target: 600 })
  assert.deepEqual(V.snapFrame(599.4, [600], 30), { frame: 599, snapped: false, target: null })
  assert.deepEqual(V.snapFrame(2996.8, [2997], 40), { frame: 2997, snapped: true, target: 2997 })
  assert.deepEqual(V.snapFrame(2996.4, [2997], 40), { frame: 2996, snapped: false, target: null })
  assert.deepEqual(V.snapFrame(2, [0, 12], 4), { frame: 0, snapped: true, target: 0 })
  assert.deepEqual(V.snapFrame(2.1, [0, 12], 4), { frame: 2, snapped: false, target: null })
})

ok('snapFrame：Alt 临时关 / enabled=false / 平手取小 target', () => {
  assert.deepEqual(V.snapFrame(300.1, [300], 60, { alt: true }), { frame: 300, snapped: false, target: null })
  assert.deepEqual(V.snapFrame(300.1, [300], 60, { enabled: false }), { frame: 300, snapped: false, target: null })
  assert.equal(V.snapFrame(5, [4, 6], 4).target, 4)
  assert.deepEqual(V.snapFrame(1, [10], 60), { frame: 1, snapped: false, target: null })
  assert.deepEqual(V.snapFrame(NaN, [0], 60), { frame: 0, snapped: false, target: null })
})

const timeline = {
  markers: [{ id: 'm0', frame: 500 }],
  tracks: [
    {
      id: 'v1', kind: 'video', layers: [
        { id: 'a', start: 10, end: 20, recorded: { markers: [{ id: 'ma', frame: 5 }] } },
        { id: 'b', start: 30, end: 60 },
      ],
    },
    {
      id: 'v2', kind: 'video', layers: [
        { id: 'c', start: 40, end: 80, recorded: { markers: [{ id: 'mc', frame: 10 }] } },
      ],
    },
  ],
}

ok('collectSnapTargets：元素起止边 / 播放头 / 标记（层内相对 + 工程级）/ 0', () => {
  assert.deepEqual(
    V.collectSnapTargets({ timeline, playhead: 45 }),
    [0, 10, 15, 20, 30, 40, 45, 50, 60, 80, 500],
  )
  assert.deepEqual(
    V.collectSnapTargets({ timeline, playhead: 45, excludeId: 'a' }),
    [0, 30, 40, 45, 50, 60, 80, 500],
  )
  assert.deepEqual(V.collectSnapTargets({ timeline, playhead: null }), [0, 10, 15, 20, 30, 40, 50, 60, 80, 500])
  assert.deepEqual(V.collectSnapTargets({}), [0])
  assert.deepEqual(V.collectSnapTargets(), [0])
  assert.deepEqual(V.snapFrame(44.9, V.collectSnapTargets({ timeline, playhead: 45 }), 60), { frame: 45, snapped: true, target: 45 })
})

// ── 选择 ────────────────────────────────────────────────────────────────────

ok('selection：单选 / toggle / 全选 / 去重', () => {
  const v = V.createEditorView({ selectedIds: ['x'] })
  assert.deepEqual(V.selectOnly(v, 'a').selectedIds, ['a'])
  assert.deepEqual(V.selectOnly(v, null).selectedIds, [])
  assert.deepEqual(V.selectOnly(v, '').selectedIds, [])
  assert.deepEqual(V.toggleSelection(v, 'a').selectedIds, ['x', 'a'])
  assert.deepEqual(V.toggleSelection(V.createEditorView({ selectedIds: ['a', 'b'] }), 'a').selectedIds, ['b'])
  assert.deepEqual(V.setSelection(v, ['a', 'a', 2]).selectedIds, ['a', '2'])
  assert.deepEqual(V.selectAll(v, ['a', 'a', 'b']).selectedIds, ['a', 'b'])
  assert.deepEqual(V.clearSelection(v).selectedIds, [])
  assert.deepEqual(V.normalizeSelection(['a', 'a', '', null, 3]), ['a', '3'])
})

ok('Shift 同轨连选：rangeSelection（anchor→target，反向、additive、跨轨拒绝）', () => {
  const order = ['a', 'b', 'c', 'd']
  const v = V.createEditorView({ selectedIds: ['x'] })
  assert.deepEqual(V.rangeSelection(v, 'b', 'd', order).selectedIds, ['b', 'c', 'd'])
  assert.deepEqual(V.rangeSelection(v, 'd', 'b', order).selectedIds, ['b', 'c', 'd'])
  assert.deepEqual(V.rangeSelection(v, 'z', 'b', order).selectedIds, ['x'])
  assert.deepEqual(V.rangeSelection(v, 'b', 'z', order).selectedIds, ['x'])
  assert.deepEqual(V.rangeSelection(v, 'b', 'd', order, true).selectedIds, ['x', 'b', 'c', 'd'])
  assert.deepEqual(V.rangeSelection(v, 'b', 'b', order).selectedIds, ['b'])
})

ok('pruneSelection：剔除失效 id，保持选区顺序', () => {
  const v = V.createEditorView({ selectedIds: ['a', 'b', 'c', 'd'] })
  assert.deepEqual(V.pruneSelection(v, ['d', 'b', 'z']).selectedIds, ['b', 'd'])
  assert.deepEqual(V.pruneSelection(v, []).selectedIds, [])
  assert.equal(V.pruneSelection(v, undefined), v)
})

ok('reconcileView：undo 后选区剔除 + playhead clamp + 结尾停播 + zoom 归范围', () => {
  const bad = V.createEditorView({ selectedIds: ['a', 'b'], playhead: 500, playing: true, zoomPxPerFrame: 1000, scrollX: -5 })
  const rec = V.reconcileView(bad, { endFrame: 100, layerIds: ['b'] })
  assert.equal(rec.playhead, 100)
  assert.equal(rec.playing, false)
  assert.deepEqual(rec.selectedIds, ['b'])
  assert.equal(rec.zoomPxPerFrame, 240)
  assert.equal(rec.scrollX, 0)
  const mid = V.reconcileView(V.createEditorView({ playhead: 50, playing: true }), { endFrame: 100, layerIds: [] })
  assert.equal(mid.playing, true)
})

// ── layer 命中（与 Dhampir compose 的轨序一致）──────────────────────────────

ok('pickLayerAt：当前帧最上层元素（tracks 越后越上；end 排他；enabled=false 跳过）', () => {
  assert.equal(V.pickLayerAt(timeline, 45).id, 'c')
  assert.equal(V.pickLayerAt(timeline, 15).id, 'a')
  assert.equal(V.pickLayerAt(timeline, 20), null)
  assert.equal(V.pickLayerAt(timeline, 80), null)
  assert.equal(V.pickLayerAt(timeline, 45).trackIndex, 1)
  assert.equal(V.pickLayerAt(timeline, 45).layerIndex, 0)
  const clone = JSON.parse(JSON.stringify(timeline))
  clone.tracks[1].layers[0].enabled = false
  assert.equal(V.pickLayerAt(clone, 45).id, 'b')
  assert.equal(V.pickLayerAt(null, 0), null)
  assert.equal(V.layerCovers({ start: 10, end: 20 }, 10), true)
  assert.equal(V.layerCovers({ start: 10, end: 20 }, 20), false)
})

ok('timelineEndFrame / layerIds：doc 派生（video 启用层最大 end；无 video 回落全部）', () => {
  assert.equal(V.timelineEndFrame(timeline), 80)
  const clone = JSON.parse(JSON.stringify(timeline))
  clone.tracks[1].layers[0].enabled = false
  assert.equal(V.timelineEndFrame(clone), 60)
  assert.equal(V.timelineEndFrame({ tracks: [{ kind: 'audio', layers: [{ id: 'x', start: 0, end: 999 }] }] }), 999)
  assert.equal(V.timelineEndFrame({}), 0)
  assert.equal(V.timelineEndFrame(null), 0)
  assert.deepEqual(V.trackLayerIds(timeline, 0), ['a', 'b'])
  assert.deepEqual(V.trackLayerIds(timeline, 1), ['c'])
  assert.deepEqual(V.trackLayerIds(timeline, 9), [])
  assert.deepEqual(V.allLayerIds(timeline), ['a', 'b', 'c'])
  assert.deepEqual(V.allLayerIds(null), [])
})

ok('rulerTicks：缩放时步长变、按帧/秒标刻度、上限 600 刻', () => {
  const tb = { num: 30, den: 1 }
  const low = V.rulerTicks(4, 300, tb)
  assert.equal(low[0].frame, 0)
  assert.equal(low[1].frame, 30)
  assert.equal(low[1].label, '1s')
  assert.equal(low.length, 11)
  const high = V.rulerTicks(240, 30, tb)
  assert.equal(high[1].frame, 1)
  assert.equal(high[1].label, '1f')
  assert.equal(high.length, 31)
  assert.ok(high[1].frame < low[1].frame)
  assert.deepEqual(V.rulerTicks(60, 0, tb), [])
  const ntsc = V.rulerTicks(4, 300, { num: 30000, den: 1001 })
  assert.equal(ntsc[1].label, '1s')
  assert.ok(Math.abs(ntsc[1].left - 120) < 1e-9)
  assert.ok(V.rulerTicks(4, 324000, tb).length <= 600)
})

// ── reducer / 快捷键 / 冻结 ─────────────────────────────────────────────────

const v0 = V.createEditorView({ selectedIds: ['a'], playhead: 10, zoomPxPerFrame: 60, scrollX: 300 })
const ctx = {
  endFrame: 1000,
  timebase: { num: 30, den: 1 },
  layerIds: ['a', 'b', 'c'],
  trackLayerIds: ['a', 'b', 'c'],
  viewportWidth: 1200,
}
const calls = [
  ['view.setPlayhead', { frame: 55 }],
  ['view.stepFrame', { delta: 1 }],
  ['view.stepSecond', { delta: 1 }],
  ['view.goStart', {}],
  ['view.goEnd', {}],
  ['view.playPause', {}],
  ['view.tick', { deltaFrames: 1 }],
  ['view.clearSelection', {}],
  ['view.selectAll', {}],
  ['view.select', { id: 'b' }],
  ['view.toggleSelect', { id: 'a' }],
  ['view.rangeSelect', { anchorId: 'a', targetId: 'c' }],
  ['view.pruneSelection', {}],
  ['view.toggleSnap', {}],
  ['view.setSnap', { snap: false }],
  ['view.toolRazor', {}],
  ['view.toolSelect', {}],
  ['view.zoomAt', { pointerX: 120, zoom: 120 }],
  ['view.zoomBy', { pointerX: 120, factor: 2 }],
  ['view.zoomFit', { viewportWidth: 1200 }],
  ['view.setScroll', { scrollX: 55 }],
  ['view.reconcile', {}],
]

ok('reduceView：N1 全部命令都有真实分支', () => {
  assert.deepEqual(calls.map(([id]) => id).sort(), [...V.VIEW_COMMAND_IDS].sort())
  assert.equal(V.reduceView(v0, 'view.stepFrame', { delta: 1 }, ctx).playhead, 11)
  assert.equal(V.reduceView(v0, 'view.stepSecond', { delta: 1 }, ctx).playhead, 40)
  assert.equal(V.reduceView(v0, 'view.goEnd', {}, ctx).playhead, 1000)
  assert.equal(V.reduceView(v0, 'view.goStart', {}, ctx).playhead, 0)
  assert.equal(V.reduceView(v0, 'view.playPause', {}, ctx).playing, true)
  assert.equal(V.reduceView(v0, 'view.clearSelection', {}, ctx).selectedIds.length, 0)
  assert.deepEqual(V.reduceView(v0, 'view.selectAll', {}, ctx).selectedIds, ['a', 'b', 'c'])
  assert.equal(V.reduceView(v0, 'view.toolRazor', {}, ctx).tool, 'razor')
  assert.equal(V.reduceView(v0, 'view.toolSelect', {}, ctx).tool, 'select')
  assert.equal(V.reduceView(v0, 'view.toggleSnap', {}, ctx).snap, false)
  assert.equal(V.reduceView(v0, 'view.setSnap', { snap: false }, ctx).snap, false)
  assert.equal(V.reduceView(v0, 'view.zoomAt', { pointerX: 120, zoom: 120 }, ctx).zoomPxPerFrame, 120)
  assert.equal(V.reduceView(v0, 'view.zoomBy', { pointerX: 120, factor: 2 }, ctx).zoomPxPerFrame, 120)
  assert.equal(V.reduceView(v0, 'view.zoomFit', { viewportWidth: 1200 }, ctx).zoomPxPerFrame, 4)
  assert.equal(V.reduceView(v0, 'view.setPlayhead', { frame: 5000 }, ctx).playhead, 1000)
  assert.deepEqual(V.reduceView(v0, 'view.select', { id: 'b' }, ctx).selectedIds, ['b'])
  assert.deepEqual(V.reduceView(v0, 'view.toggleSelect', { id: 'a' }, ctx).selectedIds, [])
  assert.deepEqual(V.reduceView(v0, 'view.rangeSelect', { anchorId: 'a', targetId: 'c' }, ctx).selectedIds, ['a', 'b', 'c'])
  assert.deepEqual(V.reduceView(V.createEditorView({ selectedIds: ['a', 'z'] }), 'view.pruneSelection', {}, ctx).selectedIds, ['a'])
  const stopped = V.reduceView(at(999, { playing: true }), 'view.tick', { deltaFrames: 1 }, ctx)
  assert.equal(stopped.playhead, 1000)
  assert.equal(stopped.playing, false)
  assert.equal(V.reduceView(v0, 'view.setScroll', { scrollX: 55 }, ctx).scrollX, 55)
  assert.equal(V.reduceView(v0, 'view.unknown', {}, ctx), v0)
})

ok('viewShortcutFor：Space / ← → / Shift+← → / Home / End / Esc / Mod+A', () => {
  assert.deepEqual(V.viewShortcutFor(' '), { commandId: 'view.playPause', args: {} })
  assert.deepEqual(V.viewShortcutFor('ArrowLeft'), { commandId: 'view.stepFrame', args: { delta: -1 } })
  assert.deepEqual(V.viewShortcutFor('ArrowRight'), { commandId: 'view.stepFrame', args: { delta: 1 } })
  assert.deepEqual(V.viewShortcutFor('ArrowLeft', { shiftKey: true }), { commandId: 'view.stepSecond', args: { delta: -1 } })
  assert.deepEqual(V.viewShortcutFor('ArrowRight', { shiftKey: true }), { commandId: 'view.stepSecond', args: { delta: 1 } })
  assert.deepEqual(V.viewShortcutFor('Home'), { commandId: 'view.goStart', args: {} })
  assert.deepEqual(V.viewShortcutFor('End'), { commandId: 'view.goEnd', args: {} })
  assert.deepEqual(V.viewShortcutFor('Escape'), { commandId: 'view.clearSelection', args: {} })
  assert.deepEqual(V.viewShortcutFor('a', { ctrlKey: true }), { commandId: 'view.selectAll', args: {} })
  assert.equal(V.viewShortcutFor('ArrowLeft', { altKey: true }), null)
  assert.equal(V.viewShortcutFor(' ', { shiftKey: true }), null)
  assert.equal(V.viewShortcutFor('z', { ctrlKey: true }), null)
  assert.equal(V.viewShortcutFor('x'), null)
})

ok('任意 view 命令：入参深冻结不抛，doc / rev / history 快照不变', () => {
  const frozen = deepFreeze(V.createEditorView({ selectedIds: ['a'], playhead: 10, zoomPxPerFrame: 60, scrollX: 300 }))
  const before = JSON.stringify(frozen)
  const doc = deepFreeze({
    schema: 2,
    timeline: {
      timebase: { num: 30, den: 1 },
      tracks: [{ id: 'v1', layers: [{ id: 'a', start: 0, end: 100 }] }],
    },
  })
  const docBefore = JSON.stringify(doc)
  const state = deepFreeze({ rev: 7, historyDepth: 3 })
  const stateBefore = JSON.stringify(state)
  for (const [id, args] of calls) V.reduceView(frozen, id, args, { ...ctx, doc, state })
  assert.equal(JSON.stringify(frozen), before)
  assert.equal(JSON.stringify(doc), docBefore)
  assert.equal(JSON.stringify(state), stateBefore)
})

const viewSource = await readFile(new URL('../src/polish/editor-view.js', import.meta.url), 'utf8')
const viewCode = viewSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

ok('editor-view.js：零 import、无 Dhampir / IO / DOM（view 命令进不了 doc / undo）', () => {
  assert.equal(/\bimport\b/.test(viewCode), false)
  assert.equal(/\b(?:dhampir|fetch|localStorage|commandApply|commandSpecs|editorState)\b/i.test(viewCode), false)
  assert.equal(/\b(?:window|document|navigator)\b/.test(viewCode), false)
})

console.log('')
if (failures.length) {
  console.log('FAIL editor-view: ' + passed + ' passed, ' + failures.length + ' failed')
  for (const name of failures) console.log('  - ' + name)
  process.exit(1)
}
console.log('ok editor-view: ' + passed + ' passed')
