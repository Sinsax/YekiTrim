<template>
  <div class="editor-host">
    <!-- 预览：原样包住 PolishPreview（不换 key / 不重挂 —— #dhampir-canvas 一换就黑） -->
    <!-- ⚠️ 类名不能叫 .preview-card：app.css 里有一条同名的旧全局规则（display:flex / row）
         会把标题和舞台并排（标题被挤成三行）。用本组件独占的名字。 -->
    <section class="card editor-preview-card">
      <div class="row spread preview-head">
        <h2 class="m-0 card-h2"><Icon name="video" :size="16" /> 视频预览（preview 效果）</h2>
        <span class="muted small">字幕 · 贴纸 · 运镜 · 弹幕 · 音效</span>
      </div>
      <div class="preview-row">
        <!-- 左：时间轴块的属性面板挂载点（与旧版 PolishView 一致：块属性在视频左侧、与轨道/预览同屏） -->
        <div class="props-host">
          <!-- ⚠️ 必须是空容器：TimelineEditor 用 Teleport 把块属性面板插到这里（props-target）。 -->
          <div id="polish-props-dock" class="props-dock-host"></div>
        </div>
        <!-- 右：预览舞台 -->
        <div class="preview-stage">
          <PolishPreview
          ref="previewRef"
          :pid="pid"
          :dir="dir"
          :config="cfg"
          :persisted-config="persistedCfg"
          :subtitles="subs"
          :persisted-subtitles="persistedSubs"
          :danmaku="dm"
          :karaoke-cues="karaokeCues"
          :meta-duration="cfg?.duration || 0"
          :font-fallback="fontFallback"
          :emoji-family="fontEmoji"
          :fonts="fonts"
          :point-mode="pointMode"
          :point="point"
          :point-label="pointLabel"
          :select-mode="selectMode"
          :select-rect="selectRect"
          :select-label="selectLabel"
          @update:select-rect="(r) => emit('select-rect', r)"
          @time="(t) => emit('time', t)"
          @playing="(v) => emit('playing', v)"
          @update:point="(p) => emit('point', p)"
          />
        </div>
      </div>
    </section>

    <!-- 时间轴：原样包住 TimelineEditor；属性面板 Teleport 到新 dock 的空容器 -->
    <section class="card tl-card" data-cap="polish.timeline">
      <!-- 默认只渲染事件时间轴；实验文档层页签由 localStorage 开关开启；TimelineEditor 用 v-show 保持挂载。 -->
      <div v-if="docEditorEnabled" class="tl-view-tabs" role="tablist" aria-label="时间轴视图">
        <button
          class="mini-btn"
          role="tab"
          :aria-selected="viewTab === 'events'"
          :class="{ selected: viewTab === 'events' }"
          @click="viewTab = 'events'"
        >事件时间轴</button>
        <button
          v-if="docEditorEnabled"
          class="mini-btn"
          role="tab"
          :aria-selected="viewTab === 'layers'"
          :class="{ selected: viewTab === 'layers' }"
          @click="viewTab = 'layers'"
        >文档层（实验·不落盘）</button>
        <span v-if="docEditorEnabled" class="muted small">实验会话：改动只在内存，不写回工程</span>
      </div>
      <TimelineEditor
        ref="timelineRef"
        v-show="viewTab === 'events'"
        :dir="dir"
        :pid="pid"
        :current-time="currentTime"
        :playing="playing"
        :reprocess-busy="reprocessBusy"
        :lane-open="laneOpen"
        :lanes-on="lanesOn"
        :src-fps="srcFps"
        :editor-store="editorStore"
        :point-result="pointResult"
        props-target="#polish-props-dock"
        @seek="(t) => emit('seek', t)"
        @toggle="emit('toggle')"
        @preview="(p) => emit('preview', p)"
        @saved="emit('saved')"
        @done="(p) => emit('done', p)"
        @reprocess="emit('reprocess')"
        @retried="emit('retried')"
        @redo-segment="(i) => emit('redo-segment', i)"
        @lane-open="(l) => emit('lane-open', l)"
        @toggle-lane="(l) => emit('toggle-lane', l)"
        @point-pick="(on) => emit('point-pick', on)"
      >
        <template #head>
          <b>时间轴编辑器</b>
          <span class="muted small" title="特效轨先选细分类型；改动立即保存，后处理在结束编辑时跑">拖动移动 / 边缘缩放 / 双击删除 / ＋ 在播放头添加</span>
        </template>
      </TimelineEditor>
      <DhampirLayerTimeline
        v-if="docEditorEnabled"
        v-show="viewTab === 'layers'"
        ref="layerTimelineRef"
        :dir="dir"
        :active="viewTab === 'layers' && active"
        :raw-command-enabled="rawCommandEnabled"
        :get-doc="projectDoc"
        :editor-commands="editorCommands"
      />
    </section>
  </div>
</template>

<script setup>
/**
 * 精修编辑模式 EditorHost（S3）：原样包住现有 PolishPreview + TimelineEditor。
 * - 不持有文档事实源：cfg/subtitles 等由 usePolishWorkbench 持有，经 props 传入。
 * - 不重挂 canvas：换片段只改 props.dir（两组件各自 watch(dir) 就地换），没有 key。
 * - 块属性面板在视频预览左侧（预览卡内 .preview-row 左列 .props-host），Teleport 目标 = 空容器
 *   #polish-props-dock（显式 props-target；不改 TimelineEditor 默认值 '#tl-props-host'）。
 */
import { ref } from 'vue'
import Icon from '../../components/Icon.vue'
import PolishPreview from '../../components/PolishPreview.vue'
import TimelineEditor from '../../components/TimelineEditor.vue'
import DhampirLayerTimeline from './DhampirLayerTimeline.vue'

defineProps({
  pid: { type: [String, Number], required: true },
  dir: { type: String, required: true },
  cfg: { type: Object, default: null },
  persistedCfg: { type: Object, default: null },
  subs: { type: Array, default: () => [] },
  persistedSubs: { type: Array, default: null },
  dm: { type: Array, default: () => [] },
  karaokeCues: { type: Array, default: () => [] },
  fonts: { type: Array, default: () => [] },
  fontFallback: { type: String, default: '' },
  fontEmoji: { type: String, default: '' },
  srcFps: { type: Number, default: 30 },
  lanesOn: { type: Object, default: () => ({}) },
  editorStore: { type: Object, default: null },
  /** usePolishWorkbench 里的同一个 editorCommands（doc 命令客户端；N2 文档层编辑用）。 */
  editorCommands: { type: Object, default: null },
  /** 父级（PolishWorkbench）当前是否在「编辑」模式：封面/导出时 EditorHost 被 v-show 隐藏。 */
  active: { type: Boolean, default: true },
  currentTime: { type: Number, default: 0 },
  playing: { type: Boolean, default: false },
  reprocessBusy: { type: Boolean, default: false },
  laneOpen: { type: String, default: '' },
  pointResult: { type: Object, default: null },
  pointMode: { type: Boolean, default: false },
  point: { type: Object, default: null },
  pointLabel: { type: String, default: '' },
  selectMode: { type: Boolean, default: false },
  selectRect: { type: Object, default: null },
  selectLabel: { type: String, default: '' }
})
const emit = defineEmits([
  'time', 'playing', 'seek', 'toggle', 'preview', 'saved', 'done', 'reprocess',
  'retried', 'redo-segment', 'lane-open', 'toggle-lane', 'point-pick', 'point', 'select-rect'
])

const previewRef = ref(null)
const timelineRef = ref(null)
const layerTimelineRef = ref(null)
// 文档层编辑器仍是只改 wasm 内存、不落盘的实验能力，默认不对普通用户露出。
// 开发者临时开启：localStorage.setItem('yekitrim.experimental.docEditor', '1') 后刷新。
const docEditorEnabled = (() => {
  try { return localStorage.getItem('yekitrim.experimental.docEditor') === '1' } catch { return false }
})()
const rawCommandEnabled = (() => {
  try { return localStorage.getItem('yekitrim.experimental.rawCommand') === '1' } catch { return false }
})()
const viewTab = ref('events')

/** 当前 Dhampir doc 的原始 JSON（PolishPreview 转发 dhampir_project_doc；无工程 = 'null'）。 */
function projectDoc() {
  return previewRef.value?.projectDoc?.() ?? 'null'
}

defineExpose({
  seek(sec) { previewRef.value?.seekTo?.(sec) },
  togglePlay() { previewRef.value?.togglePlay?.() },
  pause() { previewRef.value?.pause?.() },
  reloadTimeline() { return timelineRef.value?.reload?.() },
  getPreview() { return previewRef.value },
  getTimeline() { return timelineRef.value },
  getLayerTimeline() { return layerTimelineRef.value },
  projectDoc
})
</script>

<style scoped>
.editor-host { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.editor-preview-card { display: block; min-width: 0; }
.preview-head { margin-bottom: 10px; }
/* 预览卡网格：第 1–2 行左列是块属性、右列是视频舞台 + 播放控制；第 3 行横跨两列放状态栏
   （「近似预览 · 原因」与「DOM 近似 · …」整行全文不省略也能放下）。 */
.preview-row { display: grid; grid-template-columns: 232px minmax(0, 1fr); column-gap: 12px; row-gap: 8px; align-items: start; min-width: 0; }
/* 块属性列定宽 232px，与旧版一致：面板绝对定位撑满行高、内部滚动，长表单不会把预览/时间轴顶下去。 */
.props-host { grid-column: 1; grid-row: 1 / 3; position: relative; align-self: stretch; width: 232px; min-width: 0; }
.props-dock-host { width: 100%; min-width: 0; }
.props-host :deep(.props-panel) { position: absolute; inset: 0; width: auto; max-width: 100%; }
/* 让 PolishPreview 的 stage / controls / dhampir-bar 直接作为本网格的格子（根节点未被 JS 测量）。 */
.preview-stage { display: contents; }
.preview-stage :deep(.polish-preview) { display: contents; }
.preview-stage :deep(.stage) { grid-column: 2; grid-row: 1; }
.preview-stage :deep(.preview-controls) { grid-column: 2; grid-row: 2; margin-top: 0; flex-wrap: nowrap; gap: 6px; min-width: 0; }
.preview-stage :deep(.preview-controls .mini-btn) { flex: none; }
.preview-stage :deep(.preview-controls input[type="range"].flex-1) { flex: 1 1 30px; min-width: 24px; }
.preview-stage :deep(.preview-controls .time-label) { flex: none; min-width: 0; font-size: 11px; white-space: nowrap; }
.preview-stage :deep(.preview-controls .vol) { width: 40px; flex: none; }
.preview-stage :deep(.dhampir-bar) { grid-column: 1 / -1; grid-row: 3; margin-top: 0; width: 100%; }
.tl-card { min-width: 0; }
.tl-view-tabs { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
@media (max-width: 900px) {
  .preview-row { grid-template-columns: minmax(0, 1fr); }
  .props-host { grid-column: 1; grid-row: 4; width: 100%; height: 260px; }
  .preview-stage :deep(.stage), .preview-stage :deep(.preview-controls), .preview-stage :deep(.dhampir-bar) { grid-column: 1; }
}
</style>
