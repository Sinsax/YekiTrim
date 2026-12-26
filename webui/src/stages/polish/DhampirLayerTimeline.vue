<template>
  <div class="dl-timeline">
    <div class="dl-toolbar">
      <div class="dl-heading">
        <b>文档层</b>
        <span class="muted small">Dhampir doc · 命令走 wasm 校验 · 内存会话（不落盘）</span>
      </div>
      <div class="dl-tools">
        <span v-if="docLoaded" class="muted small mono dl-stat">{{ statText }}</span>
        <button class="mini-btn" :disabled="!docLoaded" title="把全部帧塞进当前可视宽度" @click="doFit">适应</button>
        <button class="mini-btn" :class="{ selected: view.snap }" title="拖动播放头时吸附 8px（Alt 临时关）" @click="toggleSnap">吸附 {{ view.snap ? '开' : '关' }}</button>
        <button class="mini-btn" title="重新读取当前 Dhampir 文档（只读）" @click="refreshDoc">刷新文档</button>
      </div>
    </div>

    <div v-if="docError" class="error-banner dl-error">
      <Icon name="alert" :size="15" />
      <span class="flex-1">{{ docError }}</span>
    </div>
    <div v-else-if="!docLoaded" class="dl-empty muted small">
      还没读到 Dhampir 文档（预览可能仍在载入）。
      <button class="mini-btn" @click="refreshDoc">重试</button>
    </div>

    <template v-else>
      <div class="dl-readout muted small">
        <span>播放头 <b class="mono">{{ view.playhead }}</b> / {{ endFrame }} 帧</span>
        <span>缩放 <b class="mono">{{ zoomLabel }}</b> px/帧</span>
        <span>已选 <b class="mono">{{ view.selectedIds.length }}</b> 层</span>
        <span v-if="view.playing">▶ 仅时间轴播放（不驱动预览）</span>
        <span v-else>Space 仅切本视图播放态</span>
      </div>

      <div class="dl-edit">
        <div class="dl-edit-head">
          <b>文档编辑</b>
          <span class="muted small">命令走 wasm rev 校验 · 只改内存 PROJECT（不落盘）</span>
          <span class="muted small mono">rev {{ editState ? editState.rev : '—' }}</span>
          <button class="mini-btn" :disabled="commandBusy || !canUndo" :title="undoTitle" @click="dispatchCommand('history.undo', {}, 'toolbar')">撤销</button>
          <button class="mini-btn" :disabled="commandBusy || !canRedo" :title="redoTitle" @click="dispatchCommand('history.redo', {}, 'toolbar')">重做</button>
          <span v-if="clipboard" class="muted small">剪贴板 {{ clipboard.layers.length }} 层</span>
        </div>
        <div class="dl-edit-row">
          <span class="dl-target muted small">编辑目标 <b class="mono">{{ targetId || '（未选层）' }}</b>{{ multiHint }}</span>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.split（S）：在播放头切分选中层" @click="dispatchCommand('timeline.split', { layer: targetId, at: view.playhead })">切分</button>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.trim edge=in：入点修到播放头" @click="dispatchCommand('timeline.trim', { layer: targetId, edge: 'in', to: view.playhead })">左修</button>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.trim edge=out：出点修到播放头" @click="dispatchCommand('timeline.trim', { layer: targetId, edge: 'out', to: view.playhead })">右修</button>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.move：把选中层移到播放头" @click="dispatchCommand('timeline.move', { layer: targetId, to: view.playhead })">移到播放头</button>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.remove（Delete）" @click="dispatchCommand('timeline.remove', { layer: targetId })">删除</button>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.remove ripple=true（Shift+Delete）" @click="dispatchCommand('timeline.remove', { layer: targetId, ripple: true })">波纹删除</button>
          <button class="mini-btn" :disabled="commandBusy || !commandEnabled('clipboard.copy')" :title="commandReason('clipboard.copy') || 'clipboard.copy（Mod+C）'" @click="dispatchCommand('clipboard.copy', {}, 'toolbar')">复制</button>
          <button class="mini-btn" :disabled="commandBusy || !commandEnabled('clipboard.cut')" :title="commandReason('clipboard.cut') || 'clipboard.cut（Mod+X）'" @click="dispatchCommand('clipboard.cut', {}, 'toolbar')">剪切</button>
          <button class="mini-btn" :disabled="commandBusy || !commandEnabled('clipboard.paste')" :title="commandReason('clipboard.paste') || 'clipboard.paste（Mod+V）'" @click="dispatchCommand('clipboard.paste', {}, 'toolbar')">粘贴</button>
          <button class="mini-btn" :disabled="commandBusy || !commandEnabled('clipboard.duplicate')" :title="commandReason('clipboard.duplicate') || 'clipboard.duplicate（原层之后）'" @click="dispatchCommand('clipboard.duplicate', {}, 'toolbar')">创建副本</button>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.ripple_trim edge=in" @click="dispatchCommand('timeline.ripple_trim', { layer: targetId, edge: 'in', to: view.playhead })">波纹左修</button>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.ripple_trim edge=out" @click="dispatchCommand('timeline.ripple_trim', { layer: targetId, edge: 'out', to: view.playhead })">波纹右修</button>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.roll：切点滚到播放头" @click="dispatchCommand('timeline.roll', { layer: targetId, to: view.playhead })">卷动</button>
          <label class="dl-by muted small">by <input v-model.number="byFrames" class="dl-num" type="number" min="1" step="1" aria-label="by 帧数"> 帧</label>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.slip by=-by" @click="dispatchCommand('timeline.slip', { layer: targetId, by: -byFrames })">滑移 −</button>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.slip by=+by" @click="dispatchCommand('timeline.slip', { layer: targetId, by: byFrames })">滑移 ＋</button>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.slide by=-by" @click="dispatchCommand('timeline.slide', { layer: targetId, by: -byFrames })">滑动 −</button>
          <button class="mini-btn" :disabled="!canEdit" title="timeline.slide by=+by" @click="dispatchCommand('timeline.slide', { layer: targetId, by: byFrames })">滑动 ＋</button>
        </div>

        <details v-if="rawCommandEnabled" class="dl-raw">
          <summary class="muted small">高级：任意命令 JSON（commandSpecs {{ commandSpecs.length }} 条）</summary>
          <div class="dl-raw-row">
            <select v-model="rawCommand" class="dl-select" aria-label="commandId">
              <option v-for="s in commandSpecs" :key="s.id" :value="s.id">{{ s.id }} · {{ s.title }}</option>
            </select>
            <button class="mini-btn" @click="fillRawArgs">填入默认参数</button>
            <button class="mini-btn" :disabled="commandBusy || !docLoaded" @click="runRaw">执行 JSON</button>
          </div>
          <textarea v-model="rawArgs" class="dl-json mono" rows="3" spellcheck="false" aria-label="命令参数 JSON"></textarea>
          <div v-if="rawError" class="err small">{{ rawError }}</div>
        </details>

        <div v-if="lastOutcome" class="dl-outcome" :class="{ bad: !lastOutcome.ok }">
          <span class="mono"><b>{{ lastOutcome.commandId }}</b></span>
          <span>{{ lastOutcome.ok ? '成功' : '失败' }}</span>
          <span v-if="lastOutcome.rev != null" class="mono">rev {{ lastOutcome.rev }}</span>
          <span v-if="lastOutcome.summary">{{ lastOutcome.summary }}</span>
          <ul v-if="lastOutcome.issues && lastOutcome.issues.length" class="dl-issues">
            <li v-for="(iss, i) in lastOutcome.issues" :key="i">{{ issueText(iss) }}</li>
          </ul>
        </div>
        <div v-if="commandError" class="err small">{{ commandError }}</div>
        <div v-if="!editorCommands" class="muted small">editorCommands 未接入：文档层不能 dispatch（只读）。</div>
      </div>

      <div class="dl-body">
        <div class="dl-labels" aria-hidden="true">
          <div class="dl-ruler-label muted small">帧</div>
          <div v-for="(track, ti) in tracks" :key="'lab' + ti" class="dl-lane-label" :title="trackTitle(track)">
            <b>{{ track.kind || 'track' }}</b>
            <span class="muted small mono">{{ track.id }}</span>
          </div>
        </div>
        <div ref="scrollerRef" class="dl-scroll" @scroll.passive="onScroll" @wheel="onWheel">
          <div ref="contentRef" class="dl-content" :style="{ width: contentWidth + 'px' }">
            <div ref="rulerRef" class="dl-ruler" @pointerdown="onRulerDown">
              <span v-for="t in ticks" :key="'tick' + t.frame" class="dl-tick" :style="{ left: t.left + 'px' }">{{ t.label }}</span>
            </div>
            <div v-for="(track, ti) in tracks" :key="'lane' + ti" class="dl-lane" @pointerdown="onLaneDown(ti, $event)" @contextmenu.prevent="onLaneContextMenu($event, ti)">
              <div
                v-for="layer in track.layers || []"
                :key="layer.id"
                class="dl-layer"
                :class="{ on: isSelected(layer), off: layer.enabled === false }"
                :style="layerStyle(layer)"
                :title="layerTitle(layer)"
                @pointerdown.stop="onLayerDown(ti, layer, $event)"
                @contextmenu.prevent.stop="onLayerContextMenu($event, layer, ti)"
              >
                <span class="dl-layer-id">{{ layer.id }}</span>
                <span class="dl-layer-range mono">{{ layer.start }}–{{ layer.end }}</span>
              </div>
            </div>
            <div v-if="guideFrame !== null" class="dl-guide" :style="{ left: guideLeft + 'px' }"></div>
            <div class="dl-playhead" :style="{ left: playheadLeft + 'px' }"></div>
          </div>
        </div>
      </div>

      <div
        v-if="contextMenu"
        class="dl-menu"
        role="menu"
        :style="{ left: contextMenu.x + 'px', top: contextMenu.y + 'px' }"
        @pointerdown.stop
        @contextmenu.prevent
      >
        <button
          v-for="(item, i) in contextMenu.items"
          :key="i"
          class="dl-menu-item"
          :class="{ disabled: !item.when }"
          role="menuitem"
          :disabled="!item.when"
          :title="item.when ? item.commandId : item.reason"
          @click="chooseMenuItem(item)"
        >
          <span class="dl-menu-title">{{ item.title }}</span>
          <span v-if="!item.when" class="dl-menu-reason">{{ item.reason }}</span>
          <span v-else-if="item.shortcut" class="muted small mono">{{ item.shortcut }}</span>
        </button>
      </div>

      <DhampirLayerInspector
        :doc="doc"
        :selected-ids="view.selectedIds"
        :playhead="view.playhead"
        :editor-schema="editorSchema"
        :busy="commandBusy"
        @dispatch="onInspectorDispatch"
      />

      <p class="hint muted small dl-hint">
        点击选当前帧最上层；Shift+点击同轨连选；Ctrl/Cmd+点击切换；Esc 或点空白清空。
        标尺拖动播放头；←/→ ±1 帧，Shift ±1 秒，Home/End；Space 播放/暂停（仅本视图，不驱动预览）。
        Ctrl/Cmd+滚轮以指针为锚缩放，Alt 临时关吸附。
        文档编辑：S 切分、Delete 删除、Shift+Delete 波纹删除、Ctrl/Cmd+Z 撤销、Ctrl/Cmd+Shift+Z 重做；
        Ctrl/Cmd+C/X/V 复制 / 剪切 / 粘贴，Ctrl/Cmd+A 全选，C / V 切工具，N 切吸附。右键空白处按点击帧出菜单。
        ⚠️ 编辑只改 wasm 内存 PROJECT（dhampir_command_apply，rev 校验由 wasm 做），**不写回 polish.toml / 工程文件**，刷新页面或重开工程即丢。
      </p>
    </template>
  </div>
</template>

<script setup>
/**
 * Dhampir 文档层时间轴：N1 view 交互 + N2 文档命令（可编辑）。
 *
 * - 文档来源：EditorHost 的 getDoc()（-> PolishPreview.projectDoc() -> dhampir_project_doc）。
 * - 视图状态：本组件自己的 createEditorView()，所有变更走 editor-view.js 的 reduceView；
 *   不碰 EditorStore 的秒级 playhead。
 * - 文档编辑：按钮 / 快捷键 -> 现有 editorCommands.dispatch（commandId + args，baseRev 来自
 *   editorState()）-> wasm dhampir_command_apply（rev / 校验 / 原子性都在 wasm）。
 *   成功后 refreshDoc(true) + reconcileView（剔失效选区、clamp playhead），失败显示 issues。
 * - undo / redo：editorCommands.undo()/redo() -> PolishPreview.projectUndo/projectRedo
 *   -> dhampir_project_undo/redo；成功后同样刷新 doc/view。
 * - ⚠️ 持久化：只改 wasm 内存 PROJECT（HISTORY 也是内存）。**不写回 polish.toml / 工程文件**，
 *   刷新页面或重开工程即丢；不是持久化后端。
 * - 播放：Space 只驱动本视图的播放头时钟（rAF），**不驱动预览**；到 endFrame 自动停。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import Icon from '../../components/Icon.vue'
import { isEditableKeyEvent } from '../../utils'
import {
  allLayerIds, collectSnapTargets, createEditorView, frameAtPointer, frameToSeconds,
  framesPerSecond, normalizeTimebase, pickLayerAt, reconcileView, reduceView, rulerTicks,
  snapFrame, timelineEndFrame, trackLayerIds,
} from '../../polish/editor-view'
import { normalizeEditorSchema } from '../../polish/editor-schema'
import {
  buildLayerClipboard, clipboardPasteArgs, removeManyArgs, resolvePasteTrack, validateLayerClipboard,
} from '../../polish/editor-clipboard'
import {
  DEFAULT_KEYMAP, buildCommandContext, buildContextMenu, compileKeymap, composeCommandSpecs,
  evaluateWhen, matchKeymap, resolveCommandArgs, specsById, whenReason,
} from '../../polish/editor-command-registry'
import DhampirLayerInspector from './DhampirLayerInspector.vue'

/** N4 默认键位（chord → commandId + args）。同 chord 同 scope 冲突 → 模块加载即抛错。 */
const KEYMAP = compileKeymap(DEFAULT_KEYMAP)

// 裸命令 JSON 执行框只给显式开启开发者开关的调试会话使用。
const rawCommandEnabled = (() => {
  try { return localStorage.getItem('yekitrim.experimental.rawCommand') === '1' } catch { return false }
})()

const props = defineProps({
  dir: { type: String, default: '' },
  active: { type: Boolean, default: false },
  /** () => string | object | null；由 EditorHost 透传 PolishPreview.projectDoc()。 */
  getDoc: { type: Function, default: null },
  /** usePolishWorkbench 的同一 editorCommands 客户端（dispatch / undo / redo / state / specs）。 */
  editorCommands: { type: Object, default: null },
})

const doc = shallowRef(null)
const docLoaded = ref(false)
const docError = ref('')
const view = ref(createEditorView())
const anchorId = ref(null)
const guideFrame = ref(null)
const autoFit = ref(true)
const scrollerRef = ref(null)
const contentRef = ref(null)
const rulerRef = ref(null)
const editState = ref(null)
const commandSpecs = ref([])
const editorSchema = ref(null)
const lastOutcome = ref(null)
const commandError = ref('')
const commandBusy = ref(false)
const byFrames = ref(10)
const rawCommand = ref('timeline.split')
const rawArgs = ref('{}')
const rawError = ref('')
/** N4 剪贴板：最近一次 copy 的载荷；不随 dir 清空（跨文档粘贴要靠它明确报错）。 */
const clipboard = ref(null)
/** N4 右键菜单：{ x, y, items } 或 null。 */
const contextMenu = ref(null)

const timeline = computed(() => (doc.value && doc.value.timeline) || null)
const tracks = computed(() => (Array.isArray(timeline.value && timeline.value.tracks) ? timeline.value.tracks : []))
const timebase = computed(() => normalizeTimebase(timeline.value && timeline.value.timebase) || { num: 30, den: 1 })
const endFrame = computed(() => timelineEndFrame(timeline.value))
const layerIds = computed(() => allLayerIds(timeline.value))
const ctx = computed(() => ({ endFrame: endFrame.value, timebase: timebase.value, layerIds: layerIds.value }))
const selectedSet = computed(() => new Set(view.value.selectedIds))
const snapTargets = computed(() => collectSnapTargets({ timeline: timeline.value }))
const ticks = computed(() => rulerTicks(view.value.zoomPxPerFrame, endFrame.value, timebase.value))
const contentWidth = computed(() => Math.max(120, (Math.max(1, endFrame.value) + 1) * view.value.zoomPxPerFrame))
const playheadLeft = computed(() => view.value.playhead * view.value.zoomPxPerFrame)
const guideLeft = computed(() => (guideFrame.value == null ? 0 : guideFrame.value * view.value.zoomPxPerFrame))
const zoomLabel = computed(() => {
  const z = view.value.zoomPxPerFrame
  return Math.abs(z - Math.round(z)) < 0.05 ? String(Math.round(z)) : z.toFixed(1)
})
const fpsLabel = computed(() => {
  const fps = framesPerSecond(timebase.value)
  return Number.isInteger(fps) ? String(fps) : String(Math.round(fps * 1000) / 1000)
})
const statText = computed(() => (
  tracks.value.length + ' 轨 · ' + layerIds.value.length + ' 层 · ' + endFrame.value + ' 帧 · ' + fpsLabel.value + ' fps'
))

const targetId = computed(() => view.value.selectedIds[0] || '')
const multiHint = computed(() => (view.value.selectedIds.length > 1
  ? '（多选 ' + view.value.selectedIds.length + ' 层，只取第一个）' : ''))
// host_api::HistoryView 是 camelCase（canUndo / undoLabel）；兼容 snake_case 只作兜底。
const historyView = computed(() => editState.value?.history || {})
const canUndo = computed(() => !!(historyView.value.canUndo ?? historyView.value.can_undo))
const canRedo = computed(() => !!(historyView.value.canRedo ?? historyView.value.can_redo))
const undoLabel = computed(() => historyView.value.undoLabel || historyView.value.undo_label || '')
const redoLabel = computed(() => historyView.value.redoLabel || historyView.value.redo_label || '')
const undoTitle = computed(() => (undoLabel.value
  ? '撤销：' + undoLabel.value : '没有可撤销的步骤'))
const redoTitle = computed(() => (redoLabel.value
  ? '重做：' + redoLabel.value : '没有可重做的步骤'))
const canEdit = computed(() => (!!props.editorCommands && !!targetId.value && docLoaded.value && !commandBusy.value))

// N4：统一 CommandSpec 表（wasm 的 doc 命令 + Web 元数据）与 when 上下文。
const allSpecs = computed(() => composeCommandSpecs(commandSpecs.value))
const specMap = computed(() => specsById(allSpecs.value))
const commandContext = computed(() => buildCommandContext({
  doc: doc.value, view: view.value, canUndo: canUndo.value, canRedo: canRedo.value,
  clipboard: clipboard.value, documentId: props.dir, at: view.value.playhead,
}))
function commandEnabled(commandId) {
  const spec = specMap.value.get(commandId)
  return spec ? evaluateWhen(spec, commandContext.value) : false
}
function commandReason(commandId) {
  const spec = specMap.value.get(commandId)
  return spec ? whenReason(spec, commandContext.value) : '没有这个命令'
}

function msgOf(err) {
  return String((err && err.message) || err)
}

function layerIdOf(layer) {
  return layer && layer.id != null ? String(layer.id) : ''
}

function isSelected(layer) {
  return selectedSet.value.has(layerIdOf(layer))
}

function layerStyle(layer) {
  const zoom = view.value.zoomPxPerFrame
  const start = Number(layer.start) || 0
  const end = Number(layer.end) || start
  return { left: (start * zoom) + 'px', width: Math.max(2, (end - start) * zoom) + 'px' }
}

function layerTitle(layer) {
  const start = Number(layer.start) || 0
  const end = Number(layer.end) || 0
  const secs = frameToSeconds(end, timebase.value) - frameToSeconds(start, timebase.value)
  return layer.id + ' · ' + start + '–' + end + ' 帧（' + secs.toFixed(2) + 's）'
    + (layer.enabled === false ? ' · disabled' : '')
}

function trackTitle(track) {
  const layers = track && Array.isArray(track.layers) ? track.layers : []
  return (track && track.kind ? track.kind : 'track') + ' · ' + (track && track.id ? track.id : '')
    + ' · ' + layers.length + ' 层'
}

// ── 读 doc（只读）──────────────────────────────────────────────────────────

let lastRaw = ''
let retryTimer = 0

function refreshDoc(force = false) {
  const getter = props.getDoc
  if (typeof getter !== 'function') return
  let raw
  try { raw = getter() } catch (err) { docError.value = '读取 Dhampir 文档失败：' + msgOf(err); return }
  if (raw == null) raw = 'null'
  if (typeof raw !== 'string') {
    try { raw = JSON.stringify(raw) } catch (err) { docError.value = 'Dhampir 文档序列化失败：' + msgOf(err); return }
  }
  if (!force && raw === lastRaw && docLoaded.value) return
  lastRaw = raw
  if (!raw.trim() || raw.trim() === 'null') {
    doc.value = null
    docLoaded.value = false
    docError.value = ''
    editState.value = null
    return
  }
  let parsed
  try { parsed = JSON.parse(raw) } catch (err) { docError.value = 'Dhampir 文档不是合法 JSON：' + msgOf(err); return }
  if (!parsed || typeof parsed !== 'object' || !parsed.timeline) {
    docError.value = 'Dhampir 文档缺少 timeline'
    return
  }
  doc.value = parsed
  docLoaded.value = true
  docError.value = ''
  const ids = allLayerIds(parsed.timeline)
  if (anchorId.value && !ids.includes(anchorId.value)) anchorId.value = null
  view.value = reconcileView(view.value, { endFrame: timelineEndFrame(parsed.timeline), layerIds: ids })
  refreshEditorState()
  loadCommandSpecs()
  loadEditorSchema()
  nextTick(() => { ensureFit(); syncScroll() })
}

function refreshDocSoon(ms = 500) {
  if (retryTimer) window.clearTimeout(retryTimer)
  retryTimer = window.setTimeout(() => {
    retryTimer = 0
    if (props.active) refreshDoc()
  }, ms)
}

function refreshEditorState() {
  const ec = props.editorCommands
  if (!ec || typeof ec.editorState !== 'function') { editState.value = null; return }
  try {
    const st = ec.editorState()
    editState.value = st && typeof st === 'object' ? st : null
  } catch {
    editState.value = null
  }
}

function loadCommandSpecs() {
  const ec = props.editorCommands
  if (!ec || typeof ec.commandSpecs !== 'function') return
  try {
    const specs = ec.commandSpecs()
    if (!Array.isArray(specs)) return
    commandSpecs.value = specs
    if (specs.length && !specs.some((s) => s.id === rawCommand.value)) rawCommand.value = specs[0].id
  } catch { /* host 还没就绪；下次刷新再试 */ }
}

/** N3：属性面板 / 关键帧菱形的 schema（dhampir_editor_schema → ParamSpec 表）。 */
function loadEditorSchema() {
  const ec = props.editorCommands
  if (!ec || typeof ec.editorSchema !== 'function') { editorSchema.value = null; return }
  try {
    editorSchema.value = normalizeEditorSchema(ec.editorSchema())
  } catch { /* host 还没就绪；下次刷新再试 */ }
}

/** Inspector 只发意图：复用 runCommand（dispatch → wasm 校验 / rev / undo）。 */
function onInspectorDispatch(commandId, args, source = 'gesture') {
  dispatchCommand(commandId, args, source)
}

function issueText(issue) {
  if (!issue) return ''
  if (typeof issue === 'string') return issue
  const code = issue.code ? '[' + issue.code + '] ' : ''
  const path = issue.path ? issue.path + '：' : ''
  return code + path + (issue.message || JSON.stringify(issue))
}

function setOutcome(commandId, args, result) {
  lastOutcome.value = {
    ok: !!(result && result.ok),
    commandId,
    args,
    summary: (result && result.summary) || '',
    rev: result && typeof result.rev === 'number' ? result.rev : null,
    issues: result && Array.isArray(result.issues) ? result.issues : [],
  }
  if (result && typeof result.rev === 'number') {
    editState.value = { rev: result.rev, history: result.history || editState.value?.history || {} }
  }
}

/** 真实 dispatch：editorCommands.dispatch -> dhampir_command_apply（baseRev 由 client 从 editorState 取）。 */
function runCommand(commandId, args, source = 'menu') {
  const ec = props.editorCommands
  if (!ec || typeof ec.dispatch !== 'function') {
    commandError.value = 'editorCommands 未接入：无法 dispatch'
    setOutcome(commandId, args, { ok: false, issues: [{ code: 'no_host', path: 'host', message: commandError.value }] })
    return
  }
  if (commandBusy.value) return
  commandBusy.value = true
  commandError.value = ''
  try {
    const result = ec.dispatch(commandId, args, { source })
    if (!result || typeof result !== 'object') {
      commandError.value = 'Dhampir commandApply 返回空（host 未就绪）'
      setOutcome(commandId, args, { ok: false, issues: [{ code: 'no_host', path: 'host', message: commandError.value }] })
      return
    }
    setOutcome(commandId, args, result)
    if (result.ok) {
      refreshDoc(true)
      refreshEditorState()
    }
  } catch (err) {
    commandError.value = msgOf(err)
    setOutcome(commandId, args, { ok: false, issues: [{ code: 'exception', path: 'host', message: commandError.value }] })
  } finally {
    commandBusy.value = false
  }
}

function historyStep(kind, source = 'menu') {
  const ec = props.editorCommands
  const commandId = kind === 'undo' ? 'history.undo' : 'history.redo'
  if (!ec) { commandError.value = 'editorCommands 未接入：无法 ' + kind; return }
  const fn = kind === 'undo' ? ec.undo : ec.redo
  if (typeof fn !== 'function') { commandError.value = 'editorCommands 没有 ' + kind + '()'; return }
  if (commandBusy.value) return
  commandBusy.value = true
  commandError.value = ''
  try {
    const result = fn({ source })
    if (!result || typeof result !== 'object') {
      commandError.value = 'Dhampir ' + kind + ' 返回空（host 未就绪）'
      setOutcome(commandId, {}, { ok: false, issues: [{ code: 'no_host', path: 'host', message: commandError.value }] })
      return
    }
    setOutcome(commandId, {}, result)
    if (result.ok) refreshDoc(true)
    refreshEditorState()
  } catch (err) {
    commandError.value = msgOf(err)
    setOutcome(commandId, {}, { ok: false, issues: [{ code: 'exception', path: 'host', message: commandError.value }] })
  } finally {
    commandBusy.value = false
  }
}

// ── N4：唯一 dispatch（键位 / 菜单 / 工具条 / 命令面板 / Inspector 都走这里）────────

function localOutcome(commandId, args, result) {
  const issues = Array.isArray(result && result.issues) ? result.issues : []
  lastOutcome.value = {
    ok: !!(result && result.ok), commandId, args,
    summary: (result && result.summary) || '',
    rev: null,
    issues,
  }
  commandError.value = lastOutcome.value.ok ? '' : (issueText(issues[0]) || '操作失败')
}

/**
 * 唯一 dispatch：同一个 commandId + args 不分入口。
 *   view.* → reduceView；history.* → wasm undo/redo；clipboard.* → Web 剪贴板；
 *   其余 → editorCommands.dispatch（wasm dhampir_command_apply，rev 校验在 wasm）。
 */
function dispatchCommand(commandId, args = {}, source = 'menu') {
  if (!commandId) return
  if (commandId === 'history.undo') return historyStep('undo', source)
  if (commandId === 'history.redo') return historyStep('redo', source)
  // 键位表只带 commandId（S / Delete…）：layer / at 这类参数在这里从上下文补齐。
  const resolved = resolveCommandArgs(commandId, args, commandContext.value)
  if (commandId.startsWith('view.')) return dispatchView(commandId, resolved)
  if (commandId === 'clipboard.copy') return clipboardCopy()
  if (commandId === 'clipboard.cut') return clipboardCut(source)
  if (commandId === 'clipboard.paste') return clipboardPaste(resolved, source)
  if (commandId === 'clipboard.duplicate') return clipboardDuplicate(source)
  return runCommand(commandId, resolved, source)
}

// ── N4：剪贴板（载荷/校验纯函数在 editor-clipboard.js；规则在 Dhampir edit.rs）────────

function clipboardCopy() {
  const built = buildLayerClipboard(doc.value, view.value.selectedIds, { documentId: props.dir })
  if (!built.ok) { localOutcome('clipboard.copy', {}, built); return false }
  clipboard.value = built.clipboard
  const tb = built.clipboard.timebase
  localOutcome('clipboard.copy', {}, {
    ok: true,
    summary: '已复制 ' + built.clipboard.layers.length + ' 层（' + tb.num + '/' + tb.den + '）',
  })
  return true
}

function clipboardCut(source = 'menu') {
  if (!clipboardCopy()) return
  const ids = view.value.selectedIds.slice()
  if (!ids.length) return
  // cut = copy + remove；多选时用一次原子的 removeMany。
  if (ids.length === 1) return runCommand('timeline.remove', { layer: ids[0] }, source)
  return runCommand('timeline.removeMany', removeManyArgs(ids), source)
}

function clipboardPaste(args = {}, source = 'menu') {
  const at = Number.isFinite(Number(args.at)) ? Number(args.at) : view.value.playhead
  const checked = validateLayerClipboard(clipboard.value, doc.value, { documentId: props.dir })
  if (!checked.ok) {
    localOutcome('clipboard.paste', args, { ok: false, summary: '不能粘贴', issues: checked.issues })
    return
  }
  const track = resolvePasteTrack(doc.value, {
    selectedIds: view.value.selectedIds, at, trackId: args.trackId || '',
  })
  if (!track) {
    localOutcome('clipboard.paste', args, {
      ok: false, summary: '不能粘贴',
      issues: [{ code: 'no_such_track', path: 'clipboard.track', message: '没有可粘贴的轨道' }],
    })
    return
  }
  return runCommand('clipboard.paste', clipboardPasteArgs(clipboard.value, { track, at }), source)
}

function clipboardDuplicate(source = 'menu') {
  const ids = view.value.selectedIds.slice()
  if (!ids.length) return
  return runCommand('clipboard.duplicate', { layers: ids }, source)
}

// ── N4：右键菜单（从 CommandSpec 生成 {commandId,args,when}；when=false 禁用+原因）────────

function closeContextMenu() { contextMenu.value = null }

function openContextMenu(e, click) {
  contextMenu.value = {
    x: e.clientX, y: e.clientY,
    items: buildContextMenu(allSpecs.value, commandContext.value, click),
  }
}

function onLayerContextMenu(e, layer, ti) {
  const id = layerIdOf(layer)
  // 契约：右键已选中的层不改选区；未选中的层先单选它。
  if (!isSelected(layer)) {
    view.value = reduceView(view.value, 'view.select', { id }, ctx.value)
    anchorId.value = id
  }
  const frame = frameAtPointer(view.value, pointerXFromEvent(e), endFrame.value)
  openContextMenu(e, {
    onLayer: true, layerId: id, frame,
    trackId: String((tracks.value[ti] && tracks.value[ti].id) || ''),
  })
}

function onLaneContextMenu(e, ti) {
  const frame = frameAtPointer(view.value, pointerXFromEvent(e), endFrame.value)
  openContextMenu(e, {
    onLayer: false, frame,
    trackId: String((tracks.value[ti] && tracks.value[ti].id) || ''),
  })
}

function chooseMenuItem(item) {
  if (!item || !item.when) return
  closeContextMenu()
  dispatchCommand(item.commandId, item.args || {}, 'menu')
}

function onGlobalPointerDown(e) {
  if (!contextMenu.value) return
  const target = e.target
  if (target && typeof target.closest === 'function' && target.closest('.dl-menu')) return
  closeContextMenu()
}

function defaultArgsFor(commandId) {
  const layer = targetId.value
  const at = view.value.playhead
  switch (commandId) {
    case 'timeline.insert': {
      const asset = ((doc.value && doc.value.assets) || []).find((a) => a.kind === 'video') || {}
      const track = tracks.value.find((t) => t.kind === 'video') || tracks.value[0] || {}
      return { track: track.id || '', asset: asset.id || '', at, source_in: 0, length: Math.max(1, Math.min(30, endFrame.value - at || 30)) }
    }
    case 'timeline.trim':
    case 'timeline.ripple_trim':
      return { layer, edge: 'in', to: at }
    case 'timeline.split': return { layer, at }
    case 'timeline.move': return { layer, to: at }
    case 'timeline.remove': return { layer }
    case 'timeline.set_sequence': {
      const tb = (timeline.value && timeline.value.timebase) || { num: 30, den: 1 }
      const hints = (doc.value && doc.value.render_hints) || {}
      return { timebase: { num: tb.num, den: tb.den }, width: hints.width || 1920, height: hints.height || 1080 }
    }
    case 'timeline.roll': return { layer, to: at }
    case 'timeline.slip':
    case 'timeline.slide': return { layer, by: byFrames.value }
    case 'clipboard.paste': {
      const track = resolvePasteTrack(doc.value, { selectedIds: view.value.selectedIds, at })
      return clipboardPasteArgs(clipboard.value, { track, at })
    }
    case 'clipboard.duplicate': return { layers: view.value.selectedIds.slice() }
    case 'timeline.removeMany': return { layers: view.value.selectedIds.slice() }
    default: return {}
  }
}

function fillRawArgs() {
  rawError.value = ''
  try { rawArgs.value = JSON.stringify(defaultArgsFor(rawCommand.value), null, 2) }
  catch (err) { rawError.value = '生成默认参数失败：' + msgOf(err) }
}

function runRaw() {
  rawError.value = ''
  let args
  try { args = JSON.parse(rawArgs.value || '{}') } catch (err) { rawError.value = 'JSON 解析失败：' + msgOf(err); return }
  if (!args || typeof args !== 'object' || Array.isArray(args)) { rawError.value = 'args 必须是 JSON 对象'; return }
  dispatchCommand(rawCommand.value, args, 'palette')
}

// ── view dispatch / scroll / fit / zoom ────────────────────────────────────

function dispatchView(commandId, args = {}) {
  if (commandId === 'view.clearSelection') anchorId.value = null
  view.value = reduceView(view.value, commandId, args, ctx.value)
}

function syncScroll() {
  const sc = scrollerRef.value
  if (!sc) return
  const x = view.value.scrollX
  if (Math.abs(sc.scrollLeft - x) > 0.5) sc.scrollLeft = x
}

function onScroll(e) {
  const x = e.target.scrollLeft
  if (Math.abs(x - view.value.scrollX) < 0.5) return
  if (contextMenu.value) closeContextMenu()
  view.value = reduceView(view.value, 'view.setScroll', { scrollX: x }, ctx.value)
}

function ensureFit() {
  if (!autoFit.value || !props.active || !docLoaded.value) return
  const w = scrollerRef.value ? scrollerRef.value.clientWidth : 0
  if (!w || endFrame.value <= 0) return
  view.value = reduceView(view.value, 'view.zoomFit', { viewportWidth: w }, ctx.value)
  autoFit.value = false
  nextTick(syncScroll)
}

function doFit() {
  const w = scrollerRef.value ? scrollerRef.value.clientWidth : 0
  if (!w) return
  autoFit.value = false
  view.value = reduceView(view.value, 'view.zoomFit', { viewportWidth: w }, ctx.value)
  nextTick(syncScroll)
}

function pointerXFromEvent(e) {
  const sc = scrollerRef.value
  if (!sc) return 0
  return e.clientX - sc.getBoundingClientRect().left
}

function onWheel(e) {
  if (!(e.ctrlKey || e.metaKey)) return
  e.preventDefault()
  if (!e.deltaY) return
  autoFit.value = false
  guideFrame.value = null
  const factor = Math.exp(-e.deltaY * 0.0015)
  view.value = reduceView(view.value, 'view.zoomBy', { pointerX: pointerXFromEvent(e), factor }, ctx.value)
}

function toggleSnap() {
  dispatchView('view.toggleSnap')
}

// ── 标尺：点 / 拖播放头（吸附只画参考线，不改 doc）──────────────────────────

let rulerUp = null

function applyRulerPointer(e) {
  const frame = frameAtPointer(view.value, pointerXFromEvent(e), endFrame.value)
  const result = snapFrame(frame, snapTargets.value, view.value.zoomPxPerFrame, {
    enabled: view.value.snap && !e.altKey,
  })
  view.value = reduceView(view.value, 'view.setPlayhead', { frame: result.frame }, ctx.value)
  guideFrame.value = result.snapped ? result.target : null
}

function onRulerDown(e) {
  if (e.button !== 0) return
  e.preventDefault()
  if (rulerUp) rulerUp()
  applyRulerPointer(e)
  const onMove = (ev) => applyRulerPointer(ev)
  const onUp = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    rulerUp = null
    guideFrame.value = null
  }
  rulerUp = onUp
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
}

// ── 选择：点最上层 / Shift 同轨连选 / Ctrl 切换 / 空白与 Esc 清空 ─────────────

function clearViewSelection() {
  view.value = reduceView(view.value, 'view.clearSelection', {}, ctx.value)
  anchorId.value = null
  guideFrame.value = null
}

function applySelection(targetId, trackIndex, e, topmostId) {
  if (e.shiftKey) {
    const order = trackLayerIds(timeline.value, trackIndex)
    const anchor = anchorId.value || targetId
    const next = reduceView(view.value, 'view.rangeSelect', { anchorId: anchor, targetId, orderedIds: order }, ctx.value)
    if (next === view.value) {
      view.value = reduceView(view.value, 'view.select', { id: targetId }, ctx.value)
      anchorId.value = targetId
    } else {
      view.value = next
    }
    return
  }
  if (e.ctrlKey || e.metaKey) {
    view.value = reduceView(view.value, 'view.toggleSelect', { id: targetId }, ctx.value)
    anchorId.value = targetId
    return
  }
  const id = topmostId || targetId
  view.value = reduceView(view.value, 'view.select', { id }, ctx.value)
  anchorId.value = id
}

function onLaneDown(ti, e) {
  if (e.button !== 0) return
  const frame = frameAtPointer(view.value, pointerXFromEvent(e), endFrame.value)
  const hit = pickLayerAt(timeline.value, frame)
  if (!hit) {
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey) clearViewSelection()
    return
  }
  applySelection(hit.id, hit.trackIndex, e, hit.id)
}

function onLayerDown(ti, layer, e) {
  if (e.button !== 0) return
  const frame = frameAtPointer(view.value, pointerXFromEvent(e), endFrame.value)
  const top = pickLayerAt(timeline.value, frame)
  applySelection(layerIdOf(layer), ti, e, top ? top.id : layerIdOf(layer))
}

// ── 键盘：只在本页签 active 时接管；输入框 / 按钮 / 链接让路 ────────────────

/**
 * N4 键位：DEFAULT_KEYMAP → matchKeymap → 同一 dispatch（只存 commandId + args，不写 handler）。
 * 只在本页签 active 时接管；输入框 / 按钮 / 链接让路（isEditableKeyEvent 守卫）。
 */
function onKeydown(e) {
  if (!props.active) return
  const sc = scrollerRef.value
  if (sc && sc.getClientRects().length === 0) return
  if (isEditableKeyEvent(e)) return
  const target = e.target
  if (target && typeof target.closest === 'function' && target.closest('button, a, [role="button"]')) return
  if (contextMenu.value && e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    closeContextMenu()
    return
  }
  const hit = matchKeymap(KEYMAP, e, commandContext.value, specMap.value)
  if (!hit) return
  e.preventDefault()
  e.stopPropagation()
  dispatchCommand(hit.commandId, hit.args, 'key')
}

// ── 本视图播放时钟（只动 view.playhead，不驱动预览）────────────────────────

let rafId = 0
let lastTs = 0
let accFrames = 0

function stopClock() {
  if (rafId) cancelAnimationFrame(rafId)
  rafId = 0
  lastTs = 0
  accFrames = 0
}

function startClock() {
  if (rafId) return
  lastTs = performance.now()
  accFrames = 0
  const step = (now) => {
    rafId = 0
    if (!view.value.playing) return
    const fps = framesPerSecond(timebase.value)
    accFrames += Math.max(0, now - lastTs) * fps / 1000
    lastTs = now
    const whole = Math.floor(accFrames)
    if (whole > 0) {
      accFrames -= whole
      view.value = reduceView(view.value, 'view.tick', { deltaFrames: whole }, ctx.value)
    }
    if (view.value.playing) rafId = requestAnimationFrame(step)
  }
  rafId = requestAnimationFrame(step)
}

watch(() => view.value.playing, (playing) => {
  if (playing) startClock()
  else stopClock()
})

watch(() => view.value.scrollX, syncScroll, { flush: 'post' })

// ── 生命周期 / 切换 / 换片段 ──────────────────────────────────────────────

let pollTimer = 0

function startPoll() {
  if (typeof window === 'undefined' || pollTimer) return
  pollTimer = window.setInterval(() => { if (props.active) { refreshDoc(); refreshEditorState() } }, 2000)
}

function stopPoll() {
  if (pollTimer) window.clearInterval(pollTimer)
  pollTimer = 0
}

function resetForNewClip() {
  if (view.value.playing) view.value = reduceView(view.value, 'view.playPause', {}, ctx.value)
  view.value = createEditorView()
  doc.value = null
  docLoaded.value = false
  docError.value = ''
  anchorId.value = null
  guideFrame.value = null
  autoFit.value = true
  lastOutcome.value = null
  commandError.value = ''
  rawError.value = ''
  editState.value = null
  lastRaw = ''
  closeContextMenu()
  // 剪贴板**不清**：换片段后粘贴要能明确报 cross_document（而不是悄悄清空）。
  if (props.active) {
    refreshDocSoon(500)
    nextTick(() => { ensureFit(); syncScroll() })
  }
}

watch(() => props.active, (on) => {
  if (on) {
    refreshDoc()
    refreshEditorState()
    loadCommandSpecs()
    loadEditorSchema()
    startPoll()
    nextTick(() => { ensureFit(); syncScroll() })
  } else {
    stopPoll()
    if (view.value.playing) view.value = reduceView(view.value, 'view.playPause', {}, ctx.value)
    guideFrame.value = null
    closeContextMenu()
  }
}, { immediate: true })

watch(() => props.dir, () => resetForNewClip())
watch(() => props.editorCommands, () => { loadCommandSpecs(); refreshEditorState(); loadEditorSchema() })

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('pointerdown', onGlobalPointerDown)
  refreshEditorState()
  loadCommandSpecs()
  loadEditorSchema()
  if (props.active) {
    refreshDoc()
    startPoll()
    nextTick(() => { ensureFit(); syncScroll() })
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pointerdown', onGlobalPointerDown)
  closeContextMenu()
  stopPoll()
  stopClock()
  if (retryTimer) window.clearTimeout(retryTimer)
  if (rulerUp) rulerUp()
})

defineExpose({
  refreshDoc,
  getView: () => view.value,
})
</script>

<style scoped>
.dl-timeline { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dl-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.dl-heading { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.dl-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dl-stat { white-space: nowrap; }
.dl-readout { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.dl-body { display: flex; align-items: flex-start; gap: 6px; min-width: 0; }
.dl-labels { flex: none; width: 104px; }
.dl-ruler-label { height: 22px; line-height: 22px; }
.dl-lane-label { height: 30px; display: flex; align-items: center; gap: 5px; overflow: hidden; white-space: nowrap; }
.dl-lane-label b { font-size: 11px; }
.dl-lane-label .mono { overflow: hidden; text-overflow: ellipsis; }
.dl-scroll { flex: 1 1 auto; min-width: 0; overflow-x: auto; overflow-y: hidden; border: 1px solid var(--line); border-radius: 6px; background: var(--bg-soft); }
.dl-content { position: relative; min-height: 24px; }
.dl-ruler { position: relative; height: 22px; border-bottom: 1px solid var(--line); cursor: col-resize; user-select: none; }
.dl-tick { position: absolute; top: 0; bottom: 0; padding-left: 3px; border-left: 1px solid var(--line); font-size: 10px; line-height: 22px; color: var(--ink-dim); white-space: nowrap; pointer-events: none; }
.dl-lane { position: relative; height: 30px; border-bottom: 1px solid var(--line-soft); }
.dl-lane:last-child { border-bottom: 0; }
.dl-layer { position: absolute; top: 4px; height: 22px; display: flex; align-items: center; gap: 5px; box-sizing: border-box; padding: 0 5px; border: 1px solid var(--line); border-radius: 4px; background: var(--card); color: var(--ink); font-size: 11px; overflow: hidden; cursor: pointer; }
.dl-layer:hover { border-color: var(--main); }
.dl-layer.on { border-color: var(--main); background: var(--main-soft); box-shadow: 0 0 0 1px var(--main); }
.dl-layer.off { opacity: .45; }
.dl-layer-id { font-weight: 600; white-space: nowrap; }
.dl-layer-range { font-size: 10px; color: var(--ink-dim); white-space: nowrap; }
.dl-playhead { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--main); pointer-events: none; z-index: 4; }
.dl-guide { position: absolute; top: 0; bottom: 0; width: 0; border-left: 1px dashed var(--main); opacity: .85; pointer-events: none; z-index: 3; }
.dl-hint { margin: 0; }
.dl-empty { display: flex; align-items: center; gap: 8px; padding: 6px 0; }
.dl-error { margin: 0; }
.dl-edit { border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; background: var(--bg-soft); display: flex; flex-direction: column; gap: 6px; }
.dl-edit-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dl-edit-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.dl-target { margin-right: 4px; }
.dl-by { display: inline-flex; align-items: center; gap: 3px; }
.dl-num { width: 52px; font-size: 11px; padding: 2px 4px; border: 1px solid var(--line); border-radius: 4px; background: var(--card); color: var(--ink); }
.dl-raw summary { cursor: pointer; }
.dl-raw-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 4px 0; }
.dl-select { font-size: 11px; max-width: 100%; }
.dl-json { width: 100%; box-sizing: border-box; font-size: 11px; resize: vertical; background: var(--card); color: var(--ink); border: 1px solid var(--line); border-radius: 4px; }
.dl-outcome { border-left: 3px solid var(--main); padding: 3px 7px; background: var(--bg-soft); display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; font-size: 12px; }
.dl-outcome.bad { border-left-color: var(--red); background: var(--red-soft); color: var(--red-deep); }
.dl-issues { margin: 3px 0 0; padding-left: 18px; flex-basis: 100%; }
.dl-issues li { margin: 1px 0; }
.dl-menu { position: fixed; z-index: 60; min-width: 220px; max-width: 340px; display: flex; flex-direction: column; padding: 4px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); box-shadow: 0 6px 24px rgba(0, 0, 0, .25); }
.dl-menu-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 4px 8px; border: 0; border-radius: 4px; background: transparent; color: var(--ink); font-size: 12px; text-align: left; cursor: pointer; }
.dl-menu-item:hover:not(:disabled) { background: var(--bg-soft); }
.dl-menu-item.disabled, .dl-menu-item:disabled { color: var(--ink-dim); cursor: not-allowed; }
.dl-menu-title { white-space: nowrap; }
.dl-menu-reason { font-size: 10px; color: var(--ink-dim); }
</style>
