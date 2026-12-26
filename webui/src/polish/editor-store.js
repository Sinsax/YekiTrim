// EditorStore.view — 编辑器视图状态（不是文档状态，不落盘、不进 undo）。
//
// 依据 docs/plan/editor-extension-contract.md §2.4：
//   selectedIds / playhead / zoomPxPerFrame / scrollX / snap / tool / playing
// 全部由 Web 持有；Dhampir 的 ProjectDoc 不再保存 View。
// ⚠️ 这个 store 目前仍服务 polish.toml **秒级**时间轴：playhead 是秒（两位小数），
//    zoomPxPerFrame 被 TimelineEditor 当 px/秒 的 scale 用 —— 不是契约 §2.4 的帧域。
//    N1 的帧域纯 reducer 在 ./editor-view.js（整数帧 playhead / px/帧 / 8px 吸附），
//    要等 Dhampir 文档层编辑器落地才切换；在那之前别把两套单位混用。
// 目前接入：playhead、playing、selectedIds、zoom（TimelineEditor 的 scale 刻度）、scroll。
// snap / tool 先定义；当前编辑器还没有这两个交互，留给 N1 的 view 命令。
import { reactive } from 'vue'
import { clampZoom } from './editor-view'

export function createEditorView() {
  return {
    selectedIds: [],
    playhead: 0,
    zoomPxPerFrame: 60,
    scrollX: 0,
    snap: true,
    tool: 'select',
    playing: false,
  }
}

export function createEditorStore() {
  const view = reactive(createEditorView())
  const setPlayhead = (value) => {
    const n = Number(value)
    view.playhead = Number.isFinite(n) ? Math.max(0, Math.round(n * 100) / 100) : 0
  }
  const setPlaying = (value) => { view.playing = !!value }
  const setSelectedIds = (ids) => {
    view.selectedIds = Array.isArray(ids) ? [...new Set(ids.map(String))] : []
  }
  const setZoom = (value) => {
    const n = Number(value)
    if (Number.isFinite(n)) view.zoomPxPerFrame = clampZoom(n)
  }
  const setScroll = (value) => {
    const n = Number(value)
    view.scrollX = Number.isFinite(n) ? Math.max(0, n) : 0
  }
  const setSnap = (value) => { view.snap = !!value }
  const setTool = (value) => { view.tool = value === 'razor' ? 'razor' : 'select' }
  const resetView = () => { Object.assign(view, createEditorView()) }
  return {
    view, setPlayhead, setPlaying, setSelectedIds, setZoom, setScroll, setSnap, setTool, resetView,
  }
}
