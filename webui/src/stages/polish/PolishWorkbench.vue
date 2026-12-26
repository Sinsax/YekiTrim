<template>
  <StageWorkbench stage="polish" :pid="pid">
    <template #rail>
      <PolishRail
        :rows="clipRows"
        :current="clipName"
        :loading="loading"
        :error="clipsError"
        @goto="gotoClip"
        @init="initClipByName"
        @retry="load({ silent: true })"
      />
      <AssetDock :pid="pid" />
    </template>

    <template #main>
      <div class="polish-main">
        <div v-if="clipsError" class="error-banner">
          <Icon name="alert" :size="15" />
          <span class="flex-1">切片列表读取失败：{{ clipsError }}</span>
          <button class="mini-btn flex-none" @click="load({ silent: true })">重试</button>
        </div>

        <div v-else-if="loading && !ready" class="card card-blk polish-empty">读取中…</div>

        <div v-else-if="!clips.length" class="card card-blk polish-empty">
          <b>还没有可出片的片段</b>
          <p class="muted small">先到「切片」页剪出片段，再回来精修</p>
          <router-link class="btn btn-primary" :to="{ name: 'stage-slices', params: { pid } }">去切片</router-link>
        </div>

        <div v-else-if="!clipName" class="card card-blk polish-empty">
          <b>选择一个片段开始编辑</b>
          <p class="muted small">从左侧片段列表点一个片段，进入精修编辑。</p>
        </div>

        <div v-else-if="clipMissing" class="card card-blk polish-empty">
          <b>片段不存在</b>
          <p class="muted small">「{{ clipName }}」不在这个项目的片段列表里。</p>
          <router-link class="btn btn-primary" :to="{ name: 'stage-polish', params: { pid } }">回片段列表</router-link>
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

          <template v-else>
            <header class="card polish-head">
              <div class="polish-head-main">
                <b class="polish-title">{{ clipTitle }}</b>
                <span class="muted small mono polish-dir" :title="dir">{{ dir }}</span>
              </div>
              <div class="row polish-head-ops">
                <div v-if="clipPos.total > 1" class="clip-nav">
                  <button class="mini-btn" :disabled="!clipPos.prev" title="上一个片段" aria-label="上一个片段" @click="gotoClip(clipPos.prev)">‹</button>
                  <span class="muted small">{{ clipPos.i + 1 }} / {{ clipPos.total }}</span>
                  <button class="mini-btn" :disabled="!clipPos.next" title="下一个片段" aria-label="下一个片段" @click="gotoClip(clipPos.next)">›</button>
                </div>
                <router-link class="mini-btn" :to="{ name: 'stage-polish', params: { pid } }">片段列表</router-link>
              </div>
            </header>

            <!-- 三模式页签：编辑 / 封面 / 导出与产物（S4）。v-show 切模式 —— 不卸载 EditorHost，
                 #dhampir-canvas 一换就黑（一页只 attach 一次）。 -->
            <nav class="mode-tabs" aria-label="精修模式">
              <router-link
                v-for="m in MODE_TABS"
                :key="m.key"
                class="mini-btn"
                :class="{ selected: mode === m.key }"
                :to="{ name: m.route, params: { pid, clip: clipName } }"
              >{{ m.label }}</router-link>
            </nav>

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
              @lane-open="onLaneOpen"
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
          </template>
        </template>
      </div>
    </template>

    <template #dock>
      <div class="polish-dock">
        <div class="dock-tabs">
          <button class="mini-btn" :class="{ selected: dockTab === 'props' }" @click="dockTab = 'props'">属性</button>
          <button class="mini-btn" :class="{ selected: dockTab === 'settings' }" @click="dockTab = 'settings'">阶段设置</button>
          <button class="mini-btn" :class="{ selected: dockTab === 'llm' }" @click="dockTab = 'llm'">LLM 预设</button>
        </div>

        <!-- 三个 pane 全部 v-show（不卸载）：#polish-props-dock 必须一直在 document 里 -->
        <div v-show="dockTab === 'props'" class="dock-pane">
          <section class="card dock-card">
            <!-- ⚠️ 必须是空容器：TimelineEditor 用 Teleport 把块属性面板插到这里（propsTarget）。
                 空态/选中态的标题与提示由被 Teleport 的面板自己显示，别在页面这边再加一份。 -->
            <div id="polish-props-dock" class="props-dock-host"></div>
          </section>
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
    </template>

    <template #taskbar>
      <StageTaskBar :scope-keys="scopeKeys" />
    </template>
  </StageWorkbench>
</template>

<script setup>
/**
 * 精修工作台（S3：编辑模式垂直切片）。
 * 路由 stage-polish（未选片段空态） / stage-polish-edit（:clip）。
 * 旧 views/PolishView.vue 与旧 /p/:pid/polish* 在 S5 之前原样保留。
 * - 左 rail：PolishRail（ClipRail）；中：EditorHost（PolishPreview + TimelineEditor 原样包）；
 * - 右 dock：#polish-props-dock 空容器（TimelineEditor 的 Teleport 目标，显式 props-target）；
 * - 底：StageTaskBar（clipKey 过滤）。
 */
import { computed, onUnmounted, ref, watch } from 'vue'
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

const wb = usePolishWorkbench(pid, clipName, () => editorRef.value)
const {
  editorStore, editorCommands, dir, loadedClip, loading, ready, cfg, subs, dm, karaokeCues,
  clipRows, clipPos, clips, clipsError, clipMissing, subsError, cfgError, polishByDir,
  persistedCfg, persistedSubs, srcFps, fonts, fontsError, fontFallback, fontEmoji, lanesOn,
  openLane, pointResult, pointMode, draftPos, currentTime, previewPlaying,
  selectRegion, selRect, selLabel, rectText,
  toggleSelect, onSelectRect, applySelect, clearSelect,
  pointEdit, stickerCfg, stickerPosPct, draftPosPct, stickerBusy,
  toggleStickerMode, startPointEdit, startManualPickOneStep, cancelPointEdit, savePointEdit,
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

/** LLM 任务完成：silent 重取 cfg 后还要让时间轴重读（它只 watch props.dir，不读 cfg）。 */
async function reloadAfterLlm() {
  await load({ silent: true })
  await editorRef.value?.reloadTimeline?.()
}

watch([clipTitle, ready], () => {
  setCrumbTail(ready.value ? clipTitle.value : '')
}, { immediate: true })
onUnmounted(() => setCrumbTail(''))
</script>

<style scoped>
.polish-main { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.polish-empty { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.polish-empty b { font-size: 15px; }
.polish-empty p { margin: 0; }
.polish-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.polish-head-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.polish-title { font-size: 14px; }
.polish-dir { max-width: 46vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.polish-head-ops { align-items: center; gap: 6px; }
.clip-nav { display: inline-flex; align-items: center; gap: 4px; }
.polish-dock { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.dock-tabs { display: flex; gap: 4px; }
.dock-tabs .mini-btn { flex: 1 1 0; justify-content: center; padding: 4px 4px; font-size: 11.5px; }
.dock-pane { min-width: 0; }
.mode-tabs { display: flex; gap: 4px; flex-wrap: wrap; }
.mode-tabs .mini-btn { text-decoration: none; }
.dock-card { padding: 12px 14px; }
.dock-h { margin: 0 0 8px; font-size: 12.5px; font-weight: 700; color: var(--ink-dim); }
.props-dock-host { min-height: 24px; }
.hint { font-size: 12px; color: var(--ink-dim); }
</style>
