<template>
  <StageWorkbench stage="polish" :pid="pid">
    <div class="polish-main">
      <div v-if="clipsError" class="error-banner">
        <Icon name="alert" :size="15" />
        <span class="flex-1">切片列表读取失败：{{ clipsError }}</span>
        <button class="mini-btn flex-none" @click="load({ silent: true })">重试</button>
      </div>

      <div v-else-if="loading && !clips.length" class="card card-blk polish-empty">读取中…</div>

      <div v-else-if="!clips.length" class="card card-blk polish-empty">
        <b>还没有可出片的片段</b>
        <p class="muted small">先到「切片」页剪出片段，再回来精修</p>
        <router-link class="btn btn-primary" :to="{ name: 'stage-slices', params: { pid } }">去切片</router-link>
      </div>

      <template v-else>
        <!-- 紧凑片段操作条：片段标题只在这里出现一次（不另摆长路径大字卡）。 -->
        <header class="card polish-bar">
          <div class="polish-bar-left">
            <div v-if="clipPos.total > 1 && clipPos.i >= 0" class="clip-nav">
              <button class="mini-btn" :disabled="!clipPos.prev" title="上一个片段" aria-label="上一个片段" @click="gotoClip(clipPos.prev)">‹</button>
              <span class="muted small mono">{{ clipPos.i + 1 }} / {{ clipPos.total }}</span>
              <button class="mini-btn" :disabled="!clipPos.next" title="下一个片段" aria-label="下一个片段" @click="gotoClip(clipPos.next)">›</button>
            </div>
            <b v-if="clipTitle && ready" class="polish-title" :title="dir">{{ clipTitle }}</b>
            <b v-else class="polish-title">{{ clipName ? '片段' : '未选片段' }}</b>
          </div>
          <div class="polish-bar-right">
            <nav v-if="clipName && !clipMissing" class="mode-tabs" aria-label="精修模式">
              <router-link
                v-for="m in MODE_TABS"
                :key="m.key"
                class="mini-btn"
                :class="{ selected: mode === m.key }"
                :to="{ name: m.route, params: { pid, clip: clipName } }"
              >{{ m.label }}</router-link>
            </nav>
            <button
              v-if="isDrawer && showEditLayout"
              class="mini-btn"
              type="button"
              :aria-expanded="drawerOpen"
              @click="drawerOpen = true"
            >属性 / 设置</button>
            <button class="mini-btn polish-asset-open" type="button" title="打开素材库（视频 / 贴纸 / 音效 / 字体）" @click="assetDockRef?.open('')">素材库</button>
          </div>
        </header>

        <!-- 横向片段切换条：编辑 / 封面 / 导出三模式共用，跨片段做封面与导出不用来回退页。 -->
        <PolishRail
          :rows="clipRows"
          :current="clipName"
          :loading="loading"
          :error="clipsError"
          @goto="gotoClip"
          @init="initClipByName"
          @retry="load({ silent: true })"
        />

        <div v-if="!clipName" class="card card-blk polish-empty">
          <b>选择一个片段开始编辑</b>
          <p class="muted small">点上方片段条切换；或直接进入第一个片段。</p>
          <button class="btn btn-primary" type="button" @click="gotoClip(clipRows[0].name)">编辑「{{ clipRows[0].title }}」</button>
        </div>

        <div v-else-if="clipMissing" class="card card-blk polish-empty">
          <b>片段不存在</b>
          <p class="muted small">「{{ clipName }}」不在这个项目的片段列表里。</p>
          <button v-if="clipRows[0]" class="btn btn-primary" type="button" @click="gotoClip(clipRows[0].name)">改选「{{ clipRows[0].title }}」</button>
        </div>

        <template v-else>
          <div v-if="cfgError && ready" class="error-banner">
            <Icon name="alert" :size="15" />
            <span class="flex-1">片段配置刷新失败，显示的是上一次的数据：{{ cfgError }}</span>
            <button class="mini-btn flex-none" @click="load({ silent: true })">重试</button>
          </div>
          <div v-if="subsError" class="error-banner">
            <Icon name="alert" :size="15" />
            <span class="flex-1">{{ subsError }}</span>
          </div>

          <div v-if="cfgError && !ready" class="card card-blk polish-empty">
            <b>片段配置读取失败</b>
            <p class="muted small">{{ cfgError }}</p>
            <p class="muted small">工程文件可能还在，先重试，别点初始化。</p>
            <button class="btn btn-primary" @click="load()">重试</button>
          </div>

          <div v-else-if="!ready" class="card card-blk polish-empty">
            <b>未初始化精修项目</b>
            <p class="muted small">解析字幕与弹幕，创建工程文件</p>
            <button class="btn btn-primary" :disabled="scopeBusy" :title="scopeBusy ? '该片段正在' + scopeBusyText : ''" @click="initProject">初始化</button>
          </div>

          <!-- 编辑模式才分「主列 + 右属性栏」；封面 / 导出模式整块占满主区宽。 -->
          <div v-else class="polish-body" :class="{ 'with-aside': mode === 'edit' && !isDrawer }">
            <div class="polish-stage-col">
              <!-- v-show 切模式：不卸载 EditorHost，#dhampir-canvas 只 attach 一次。 -->
              <EditorHost
                ref="editorRef"
                v-show="mode === 'edit'"
                :active="mode === 'edit'"
                :pid="pid"
                :dir="dir"
                :cfg="cfg"
                :persisted-cfg="persistedCfg"
                :subs="subs"
                :persisted-subs="persistedSubs"
                :dm="dm"
                :karaoke-cues="karaokeCues"
                :fonts="fonts"
                :font-fallback="fontFallback"
                :font-emoji="fontEmoji"
                :src-fps="srcFps"
                :lanes-on="lanesOn"
                :editor-store="editorStore"
                :editor-commands="editorCommands"
                :current-time="currentTime"
                :playing="previewPlaying"
                :reprocess-busy="scopeBusy"
                :lane-open="openLane"
                :point-result="pointResult"
                :point-mode="pointMode"
                :point="draftPos"
                :point-label="pointLabel"
                :select-mode="!!selectRegion"
                :select-rect="selRect"
                :select-label="selLabel"
                @time="onPreviewTime"
                @playing="onPreviewPlaying"
                @seek="seekTo"
                @toggle="togglePreviewPlay"
                @preview="onTimelinePreview"
                @saved="onEditSaved"
                @done="onEditDone"
                @reprocess="runProcessJob"
                @retried="onTimelineRetried"
                @redo-segment="redoSegment"
                @lane-open="onLaneOpenInHost"
                @toggle-lane="toggleLane"
                @point-pick="onPointPickMode"
                @point="onPointPick"
                @select-rect="onSelectRect"
              />
              <PolishCoverMode
                v-show="mode === 'cover'"
                :pid="pid"
                :dir="dir"
                @changed="load({ silent: true })"
              />
              <PolishExportMode
                v-show="mode === 'export'"
                :pid="pid"
                :dir="dir"
                :clip-name="clipName"
                :clip-entry="clipEntry"
                :busy="scopeBusy"
                @reload="load({ silent: true })"
              />
            </div>

            <!-- 右属性栏：DOM 位置固定不变（#polish-props-dock 稳定，Teleport 目标永不漂移），
                 宽屏用 position:sticky 在第二列；窄屏用 CSS position:fixed 做抽屉（top:58px 让开 .crumbs），
                 全程用 v-show 不卸载。不用动态 Teleport disabled，避免跨断点切换时挂载点失效。 -->
            <div
              v-if="isDrawer && showAside"
              class="polish-drawer-mask"
              aria-hidden="true"
              @click="closeDrawer"
            ></div>
            <aside
              id="polish-aside-panel"
              ref="asideRef"
              v-show="showAside"
              class="polish-aside"
              :class="{ 'is-drawer': isDrawer }"
              aria-label="片段属性与设置"
              :role="isDrawer ? 'dialog' : undefined"
              :aria-modal="isDrawer ? 'true' : undefined"
              :tabindex="isDrawer ? -1 : undefined"
            >
              <div class="dock-head">
                <span class="dock-cap">片段设置</span>
                <button
                  v-if="isDrawer"
                  class="stage-collapse"
                  type="button"
                  aria-label="关闭属性面板"
                  title="关闭"
                  @click="closeDrawer"
                >×</button>
              </div>
              <div class="polish-dock">
                <div class="dock-tabs">
                  <button class="mini-btn" :class="{ selected: dockTab === 'props' }" @click="dockTab = 'props'">属性</button>
                  <button class="mini-btn" :class="{ selected: dockTab === 'settings' }" @click="dockTab = 'settings'">画面与轨道</button>
                  <button class="mini-btn" :class="{ selected: dockTab === 'llm' }" @click="dockTab = 'llm'">LLM 预设</button>
                </div>

                <!-- 三个 pane 全部 v-show（不卸载）：#polish-props-dock 必须一直在 document 里 -->
                <div v-show="dockTab === 'props'" class="dock-pane">
                  <!-- ⚠️ 必须是空容器：TimelineEditor 用 Teleport 把块属性面板插到这里（propsTarget）。 -->
                  <div id="polish-props-dock" class="props-dock-host"></div>
                </div>

                <div v-show="dockTab === 'settings'" class="dock-pane">
                  <section class="card dock-card">
                    <PolishStageSettings
                      :pid="pid"
                      :dir="dir"
                      :cfg="cfg"
                      :fonts="fonts"
                      :lanes-on="lanesOn"
                      :ready="ready"
                      :cfg-error="cfgError"
                      :fonts-error="fontsError"
                      :select-region="selectRegion"
                      :rect-text="rectText"
                      :sticker-cfg="stickerCfg"
                      :sticker-pos-pct="stickerPosPct"
                      :draft-pos-pct="draftPosPct"
                      :point-edit="pointEdit"
                      :sticker-busy="stickerBusy"
                      @reload="load({ silent: true })"
                      @reload-fonts="loadFonts"
                      @toggle-lane="toggleLane"
                      @toggle-select="toggleSelect"
                      @apply-select="applySelect"
                      @clear-select="clearSelect"
                      @toggle-sticker-mode="toggleStickerMode"
                      @start-point-edit="startManualPickOneStep"
                      @cancel-point-edit="cancelPointEdit"
                      @save-point-edit="savePointEdit"
                    />
                  </section>
                </div>

                <div v-show="dockTab === 'llm'" class="dock-pane">
                  <PolishLlmPreset :pid="pid" :dir="dir" :busy="scopeBusy" :segments="cfg?.segments || []" @reload="reloadAfterLlm" />
                </div>
              </div>
            </aside>
          </div>
        </template>
      </template>
    </div>

    <AssetDock ref="assetDockRef" :pid="pid" />

    <template #taskbar>
      <StageTaskBar :scope-keys="scopeKeys" />
    </template>
  </StageWorkbench>
</template>

<script setup>
/**
 * 精修工作台（P1 布局）：
 * - 顶部：紧凑片段操作条（翻页 + 标题 + 编辑/封面/导出 + 素材库）+ 横向片段条 `PolishRail`。
 * - 编辑模式：左主舞台（预览 + 通栏时间轴 `EditorHost`）+ 右 sticky 属性栏（336px）；
 *   ≤1200px 时属性栏变抽屉，选中时间轴块时自动切到「属性」并打开抽屉。
 * - 封面 / 导出模式：不渲染可见属性栏，封面设计器与导出页占满主区宽度。
 * - 属性 dock 容器：`#polish-props-dock` 空容器（TimelineEditor 的 Teleport 目标）。
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import StageWorkbench from '../../workbench/StageWorkbench.vue'
import StageTaskBar from '../../workbench/StageTaskBar.vue'
import PolishRail from './PolishRail.vue'
import EditorHost from './EditorHost.vue'
import AssetDock from './AssetDock.vue'
import PolishStageSettings from './PolishStageSettings.vue'
import PolishLlmPreset from './PolishLlmPreset.vue'
import PolishCoverMode from './PolishCoverMode.vue'
import PolishExportMode from './PolishExportMode.vue'
import Icon from '../../components/Icon.vue'
import { clipKey, dirKey } from '../../api/jobs'
import { setCrumbTail } from '../../stores/ui'
import { useOverlay } from '../../composables/useOverlay'
import { usePolishWorkbench } from './usePolishWorkbench'

const route = useRoute()
const pid = computed(() => String(route.params.pid || ''))
const clipName = computed(() => String(route.params.clip || ''))
const mode = computed(() => (route.name === 'stage-polish-cover' ? 'cover' : route.name === 'stage-polish-export' ? 'export' : 'edit'))
const MODE_TABS = [
  { key: 'edit', label: '编辑', route: 'stage-polish-edit' },
  { key: 'cover', label: '封面', route: 'stage-polish-cover' },
  { key: 'export', label: '导出与产物', route: 'stage-polish-export' }
]
const dockTab = ref('props')
const editorRef = ref(null)
const assetDockRef = ref(null)
const asideRef = ref(null)
const drawerOpen = ref(false)

const NARROW_Q = '(max-width: 1200px)'
const isDrawer = ref(typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(NARROW_Q).matches : false)
let mq = null
function onMq(e) {
  isDrawer.value = e.matches
  if (!e.matches) drawerOpen.value = false
}

const wb = usePolishWorkbench(pid, clipName, () => editorRef.value)
const {
  editorStore, editorCommands, dir, loadedClip, loading, ready, cfg, subs, dm, karaokeCues,
  clipRows, clipPos, clips, clipsError, clipMissing, subsError, cfgError, polishByDir,
  persistedCfg, persistedSubs, srcFps, fonts, fontsError, fontFallback, fontEmoji, lanesOn,
  openLane, pointResult, pointMode, draftPos, currentTime, previewPlaying,
  selectRegion, selRect, selLabel, rectText,
  toggleSelect, onSelectRect, applySelect, clearSelect,
  pointEdit, stickerCfg, stickerPosPct, draftPosPct, stickerBusy,
  toggleStickerMode, startManualPickOneStep, cancelPointEdit, savePointEdit,
  scopeBusy, scopeBusyText, load, loadFonts, gotoClip, initClipByName, initProject,
  onPreviewTime, onPreviewPlaying, seekTo, togglePreviewPlay,
  onEditSaved, onTimelinePreview, onEditDone, runProcessJob, onTimelineRetried, redoSegment,
  toggleLane, onLaneOpen, onPointPickMode, onPointPick
} = wb

const scopeKeys = computed(() => (clipName.value
  ? [clipKey(pid.value, clipName.value), dirKey(dir.value)]
  : []))
const clipTitle = computed(() => (
  clipRows.value.find((r) => r.name === (clipName.value || loadedClip.value))?.title
  || clipName.value || loadedClip.value || ''
))
const pointLabel = computed(() => '落点 · ' + draftPos.value.x + '% ' + draftPos.value.y + '%')
const clipEntry = computed(() => {
  const key = String(dir.value || '').replace(/\\/g, '/').toLowerCase()
  const polish = polishByDir.value[key] || null
  // ⚠️ 发布标题 / 主播名三态（publish_title_core / streamer_name / streamer_name_effective）
  // 只在 `/project-data/clips` 的行上；`/project-data/polish` 的条目只有产物状态。
  // 导出模式两个都要：合并（clips 行打底，polish 状态覆盖）。
  const row = clips.value.find((c) => c.name === (clipName.value || loadedClip.value)) || null
  if (!polish) return row
  return row ? { ...row, ...polish } : polish
})

/** 只在编辑模式、已选中已就绪片段时显示右属性栏。 */
const showEditLayout = computed(() => mode.value === 'edit' && !!clipName.value && ready.value && !clipMissing.value)
const showAside = computed(() => showEditLayout.value && (isDrawer.value ? drawerOpen.value : true))

function closeDrawer() {
  drawerOpen.value = false
}

useOverlay({
  isOpen: () => isDrawer.value && showAside.value,
  onClose: closeDrawer,
  rootRef: asideRef,
  initialFocus: (root) => root?.querySelector?.('.stage-collapse') || null,
  restoreFocus: false
})

// 抽屉打开时锁住 `.main`（真正的页面滚动容器），关闭还原。
watch(showAside, (open) => {
  if (!isDrawer.value) return
  const el = document.querySelector('.main')
  if (el) el.style.overflowY = open ? 'hidden' : ''
}, { flush: 'post' })

// 选中时间轴块 → 切到「属性」页签；窄屏抽屉模式下自动把抽屉打开（修掉 1280 下点块无反馈）。
watch(() => (editorStore.view.selectedIds || []).join(','), (sig) => {
  if (!sig || mode.value !== 'edit') return
  dockTab.value = 'props'
  if (isDrawer.value) drawerOpen.value = true
})

/** 轨道名按钮：轨道专属面板已并入「画面与轨道」页签，切过去并清掉 laneOpen（否则会压住属性面板）。 */
function onLaneOpenInHost() {
  dockTab.value = 'settings'
  onLaneOpen('')
  if (isDrawer.value) drawerOpen.value = true
}

// 换片段时收起窄屏抽屉、保持当前右栏页签（跨片段改画面参数不打断），并清理可能残留的滚动锁。
watch(clipName, () => {
  drawerOpen.value = false
  const el = document.querySelector('.main')
  if (el && isDrawer.value) el.style.overflowY = ''
})
watch(mode, (m) => {
  if (m !== 'edit') {
    drawerOpen.value = false
    const el = document.querySelector('.main')
    if (el && isDrawer.value) el.style.overflowY = ''
  }
})

/** LLM 任务完成：silent 重取 cfg 后还要让时间轴重读（它只 watch props.dir，不读 cfg）。 */
async function reloadAfterLlm() {
  await load({ silent: true })
  await editorRef.value?.reloadTimeline?.()
}

onMounted(() => {
  if (typeof window === 'undefined' || !window.matchMedia) return
  mq = window.matchMedia(NARROW_Q)
  isDrawer.value = mq.matches
  if (mq.addEventListener) mq.addEventListener('change', onMq)
  else if (mq.addListener) mq.addListener(onMq)
})

onUnmounted(() => {
  if (mq) {
    if (mq.removeEventListener) mq.removeEventListener('change', onMq)
    else if (mq.removeListener) mq.removeListener(onMq)
    mq = null
  }
  const el = document.querySelector('.main')
  if (el && isDrawer.value) el.style.overflowY = ''
})

watch([clipTitle, ready], () => {
  setCrumbTail(ready.value ? clipTitle.value : '')
}, { immediate: true })
onUnmounted(() => setCrumbTail(''))
</script>

<style scoped>
.polish-main { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.polish-empty { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.polish-empty b { font-size: 15px; }
.polish-empty p { margin: 0; }
.polish-empty .btn { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.polish-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 9px 14px; }
.polish-bar-left, .polish-bar-right { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
.polish-title { font-size: 14px; min-width: 0; max-width: 36vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.clip-nav { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.mode-tabs { display: flex; gap: 4px; flex-wrap: nowrap; }
.mode-tabs .mini-btn { text-decoration: none; }

.polish-body { min-width: 0; }
.polish-body.with-aside { display: grid; grid-template-columns: minmax(0, 1fr) 336px; gap: 12px; align-items: start; }
.polish-stage-col { min-width: 0; }

.polish-aside { position: sticky; top: 70px; max-height: calc(100vh - 126px); overflow-y: auto;
  min-width: 0; border-radius: var(--r-md); }
.polish-aside.is-drawer { position: fixed; top: 58px; right: 0; bottom: 0; width: min(360px, 92vw); max-height: none;
  z-index: 55; background: var(--bg); border-left: 1px solid var(--line); border-radius: 0; padding: 10px 12px 20px;
  overflow-y: auto; box-shadow: var(--shadow-hover); }
.polish-drawer-mask { position: fixed; inset: 58px 0 0 0; z-index: 50; background: var(--scrim); }
.dock-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.dock-cap { font-size: 11px; letter-spacing: .06em; color: var(--ink-faint); }
.stage-collapse { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px;
  border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--card); color: var(--ink-dim); cursor: pointer; }

.polish-dock { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dock-tabs { display: flex; gap: 4px; }
.dock-tabs .mini-btn { flex: 1 1 0; justify-content: center; padding: 4px 4px; font-size: 11.5px; }
.dock-pane { min-width: 0; }
.dock-card { padding: 12px 14px; }
.props-dock-host { min-width: 0; }
/* 属性面板组件自带固定 232px 宽（贴纸选择器几何守卫依赖它不变）；在右侧栏里铺满列宽。 */
.props-dock-host :deep(.props-panel) { width: 100%; max-width: 100%; }
</style>
