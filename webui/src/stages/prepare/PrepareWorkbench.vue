<template>
  <!-- 项目不存在（服务端 404）：空态 + 回首页 / 重新导入。其它读取错误不伪装成空态。 -->
  <AppEmptyState
    v-if="notFound"
    icon="film"
    title="项目不存在或已移除"
    description="可能已被移除，或链接里的项目 id 不对。重新导入同一个目录即可再绑回来。"
    primary="回首页"
    primary-to="/workbench"
    secondary="重新导入"
    @secondary="goImport"
  />

  <template v-else>
    <StageWorkbench stage="prepare" :pid="pid">
      <div class="prep-main">
        <div v-if="loadError" class="error-banner">
          <Icon name="alert" :size="15" />
          <span class="flex-1">{{ loadError }}</span>
          <button class="mini-btn flex-none" title="重新读取这个项目的状态与素材" @click="load">重试</button>
        </div>

        <!-- LLM 未配置：不拦路（检测照跑，退化按弹幕/字幕热度 + 一个整段），只是提前说清结果。 -->
        <div v-if="llmMissing" class="llm-banner" title="在「设置 → LLM 配置」里配好接口与密钥后，检测会按话题切成多个亮点">
          <Icon name="alert" :size="14" />
          <span class="flex-1" title="没配 AI 时只按弹幕/字幕热度查找事件，可能只得到一个整段；配置后可提高分段质量">未配置 AI：只按弹幕/字幕热度查找事件</span>
          <router-link class="mini-btn flex-none" to="/settings/llm">去配置 AI</router-link>
        </div>

        <NextStepBar v-if="completed" :title="completedText" cta="去切片" :to="slicesPath" />
        <div v-if="completedHint" class="hint completed-hint" :title="completedHintTitle">{{ completedHint }}</div>

        <div class="prep-grid">
          <div class="prep-stage-col">
            <header class="card prep-head">
              <div class="prep-head-top">
                <span class="prep-head-cap">处理进度</span>
                <span v-if="!completed" class="muted small">点亮 = 纳入主按钮的一键处理</span>
              </div>
              <div class="prep-steps" data-cap="prepare.stage-select">
                <button
                  v-for="st in stageRows"
                  :key="st.key"
                  type="button"
                  class="prep-step"
                  :class="{ done: st.state === 'done', active: st.state === 'active', off: !stageSel[st.key] }"
                  :disabled="busy || completed"
                  :aria-pressed="stageSel[st.key]"
                  :title="completed ? '三个阶段已处理完成' : (stageSel[st.key] ? '已纳入一键处理，点击排除（含前置阶段）' : '点击纳入一键处理（会一并纳入前置阶段）')"
                  @click="toggleStage(st.key)"
                >
                  <span class="prep-step-dot" aria-hidden="true">{{ st.state === 'done' ? '✓' : st.index }}</span>
                  <span class="prep-step-name">{{ st.label }}</span>
                  <span class="prep-step-sub">{{ st.sub }}</span>
                </button>
              </div>
              <div class="prep-action">
                <button
                  v-if="!completed"
                  class="btn btn-primary prep-primary"
                  data-cap="prepare.run-all"
                  :disabled="primaryDisabled"
                  :title="primaryTitle"
                  @click="onPrimary"
                >{{ primaryLabel }}</button>
                <p class="hint prep-action-hint">主按钮：没字幕先转写（成功自动接检测），已有字幕就只检测。</p>
              </div>
            </header>

            <div class="card player-card">
              <div class="player-head">
                <span class="muted small">源素材</span>
                <span class="src-path mono small" :title="status?.input_file">{{ status?.input_file || '暂无输入视频' }}</span>
                <span class="muted small player-src-counts">字幕 {{ txItems.length }} · 弹幕 {{ dmItems.length }}</span>
              </div>
              <div v-if="src" class="video-shell">
                <video
                  ref="videoRef"
                  controls
                  playsinline
                  preload="metadata"
                  class="preview-video"
                  :src="src"
                  @timeupdate="currentTime = $event.target.currentTime"
                  @play="playing = true"
                  @pause="playing = false"
                  @loadedmetadata="onMeta"
                ></video>
                <div v-if="activeSub" class="cap-overlay">{{ activeSub.text }}</div>
              </div>
              <div v-else class="empty small" title="先在项目设置里填写 input_file，或跑一次音频提取">暂无输入视频</div>
              <div class="row mt-8">
                <button class="mini-btn" @click="togglePlay">{{ playing ? '暂停' : '播放' }}（空格）</button>
                <span class="muted small mono">{{ fmtTime(currentTime) }}</span>
                <span class="muted small mono cur-secs" title="当前播放位置的总秒数">{{ fmtSecs(currentTime) }}</span>
              </div>
            </div>

            <div class="card" data-cap="prepare.subtitle-track">
              <div v-if="saveHint" class="row mb-6" style="justify-content:flex-end">
                <span class="muted small" :class="{ err: saveState === 'error' }">{{ saveHint }}</span>
              </div>
              <SubtitleTrack
                :disabled="writeBlocked"
                :segments="segments"
                :duration="duration"
                :current-time="currentTime"
                @save="onTrackSave"
                @seek="seekTo"
              />
            </div>
          </div>

          <div class="prep-dock">
            <!-- S5a：转写 / 检测参数（写本工程 yekitrim.toml，自带 .card 根）。 -->
            <PrepareStageSettings
              :asr-mode="asrMode"
              :settings="stageSettings"
              :loaded="stageSettingsLoaded"
              :saving="stageSettingsSaving"
              :error="stageSettingsError"
              :busy="busy"
              :can-pick-asr="canPickAsr"
              :asr-tip="asrTip"
              :asr-hint="asrHint"
              :notice="stageSettingsNotice"
              @save="saveStageSettings"
              @change-asr-mode="changeAsrMode"
              @retry="loadStageSettings"
              @reset="resetStageSettingsToGlobal"
            />

            <!-- 高级/分步处理与素材清单：advancedOnly 锚点按契约留在 <details> 内。 -->
            <details class="card prep-card prep-details" :open="materialsOpen" @toggle="onMaterialsToggle">
              <summary data-cap="prepare.materials" title="分步处理、弹幕/字幕清单与重新处理">素材清单与处理选项</summary>
              <div class="row mt-8" style="gap:6px">
                <button
                  class="mini-btn flex-1 jc-center"
                  data-cap="prepare.run-step"
                  :disabled="!canRunAsr || busy"
                  :title="asrRunTitle"
                  @click="runAsr"
                >{{ canRunAsr ? '只识别' : '已跑过' }}</button>
                <button
                  class="mini-btn flex-1 jc-center"
                  :disabled="!hasTranscript || !hasVideo || busy"
                  title="只跑事件检测，不剪片段"
                  @click="runDetectOnly"
                >事件检测</button>
              </div>
              <div class="assets">
                <MaterialList
                  :items="dmItems"
                  kind="danmaku"
                  :busy="busy"
                  :title="dmHint"
                  empty-text="还没选弹幕"
                  @pick="openPicker('danmaku')"
                  @activate="activate('danmaku', $event)"
                  @remove="removeItem('danmaku', $event)"
                />
                <MaterialList
                  class="mt-10"
                  :items="txItems"
                  kind="transcript"
                  :busy="busy"
                  :title="assetsHint"
                  :empty-text="txEmptyText"
                  @pick="openPicker('transcript')"
                  @activate="activate('transcript', $event)"
                  @remove="removeItem('transcript', $event)"
                />
              </div>
              <button
                v-if="hasEvents || hasClips"
                class="btn btn-danger block-btn mt-6"
                data-cap="prepare.redetect"
                :disabled="busy || !hasVideo"
                :title="redetectTitle"
                @click="onRedetect"
              >重新查找事件</button>
            </details>
          </div>
        </div>
      </div>

      <template #taskbar>
        <StageTaskBar :scope-keys="scopeKeys" />
      </template>
    </StageWorkbench>

    <!-- 选择弹幕 / 字幕文件：候选来自项目目录（服务端扫），admin 还能浏览服务器任意目录。 -->
    <AppModal :show="picker.show" :title="pickerTitle" wide @close="closePicker">
      <div class="muted small mb-6">
        项目目录里的候选，选中后写进
        <span class="mono">yekitrim.toml</span>。
      </div>
      <div class="file-box">
        <div v-if="!candidateList.length" class="empty small" title="管理员可以在下面换目录找">项目目录里没有匹配的文件</div>
        <div
          v-for="c in candidateList"
          :key="c.rel"
          class="file-row"
          :class="{ selected: pickerRel === c.rel }"
          @click="pickCandidate(c.rel)"
        >
          <span class="mono flex-1">{{ c.rel }}</span>
          <span v-if="c.same_stem" class="chip a">同名</span>
          <span class="muted small flex-none">{{ humanBytes(c.size) }}</span>
        </div>
      </div>

      <template v-if="admin">
        <label class="mt-10">在服务器上浏览别的目录（可选）</label>
        <ServerDirPicker
          mode="file"
          :exts="pickerExts"
          :start-dir="assetsRoot"
          @update:dir="onPickerDir"
          @pick-file="pickServerFile"
        />
      </template>
      <div v-else class="hint mt-8">只能选项目目录内的文件</div>

      <div v-if="pickerPicked" class="hint mt-8">已选：<span class="mono">{{ pickerLabel }}</span></div>

      <template #footer>
        <button class="btn" @click="closePicker">取消</button>
        <button class="btn btn-primary" :disabled="!pickerPicked || picker.busy" @click="applyPick">
          <span v-if="picker.busy" class="spinner"></span>
          使用所选
        </button>
      </template>
    </AppModal>
  </template>
</template>

<script setup>
/**
 * 预处理工作台（P1 两栏布局）：
 * - 左主列：处理进度与主按钮（阶段胶囊可点击纳入/排除）→ 播放器 → 字幕轨（不再左边摆一份重复步骤）。
 * - 右栏 340px：PrepareStageSettings + 可折叠「素材清单与处理选项」；窄屏（≤1240px）收成单栏跟在主列后面。
 * - 手动切片 / 添加片段归切片工作台；状态与动作在 usePrepareWorkbench（主按钮状态机 / ASR 槽 / 字幕自动保存不变）。
 * - 路由 stage-prepare：/p/:pid/prepare。
 */
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import StageWorkbench from '../../workbench/StageWorkbench.vue'
import StageTaskBar from '../../workbench/StageTaskBar.vue'
import Icon from '../../components/Icon.vue'
import AppModal from '../../components/AppModal.vue'
import AppEmptyState from '../../components/AppEmptyState.vue'
import NextStepBar from '../../components/NextStepBar.vue'
import ServerDirPicker from '../../components/ServerDirPicker.vue'
import SubtitleTrack from '../../components/prepare/SubtitleTrack.vue'
import MaterialList from '../../components/prepare/MaterialList.vue'
import { isAdmin } from '../../stores/auth'
import { humanBytes } from '../../stores/project'
import { outKey } from '../../api/jobs'
import { usePrepareWorkbench } from './usePrepareWorkbench'
import PrepareStageSettings from './PrepareStageSettings.vue'
import { useDisclosure } from '../../composables/useDisclosure'

const route = useRoute()
const pid = computed(() => String(route.params.pid || ''))
const scopeKeys = computed(() => [outKey(pid.value)])
/** 「素材清单与处理选项」展开状态：沿用原 localStorage 键，刷新后保持。 */
const { open: materialsOpen, set: setMaterialsOpen } = useDisclosure('prepare.materials', false)
function onMaterialsToggle(e) { if (e?.target) setMaterialsOpen(e.target.open) }
/** 旧页的 `v-if="isAdmin"` 用的是函数引用（恒真）；新页按意图做成响应式布尔。 */
const admin = computed(() => isAdmin())

const {
  src, videoRef, currentTime, playing, loadError, notFound, writeBlocked, llmMissing,
  completed, stageSel, segments, duration, activeSub, status,
  saveState, saveHint, busy, hasTranscript, txEmptyText, hasEvents, hasClips, hasVideo,
  slicesPath, primaryDisabled, primaryLabel, primaryTitle, completedText, completedHint,
  completedHintTitle, stageRows, redetectTitle, asrMode, canPickAsr, canRunAsr,
  asrRunTitle, asrTip, asrHint, dmItems, txItems, picker, pickerTitle, pickerExts,
  stageSettings, stageSettingsLoaded, stageSettingsSaving, stageSettingsError, stageSettingsNotice,
  loadStageSettings, resetStageSettingsToGlobal,
  candidateList, pickerRel, pickerPicked, pickerLabel, dmHint, assetsHint, assetsRoot,
  fmtTime, fmtSecs,
  load, openPicker, closePicker, pickCandidate, pickServerFile, onPickerDir, applyPick,
  activate, removeItem, togglePlay, onMeta, seekTo, onTrackSave, changeAsrMode,
  saveStageSettings, runAsr,
  runDetectOnly, onRedetect, onPrimary, toggleStage, goImport
} = usePrepareWorkbench(pid)
</script>

<style scoped>
.prep-main, .prep-stage-col, .prep-dock { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.prep-grid { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 12px; align-items: start; }
.prep-card { padding: 12px 14px; }

.player-card { display: flex; flex-direction: column; }
.player-head { display: flex; align-items: center; gap: 8px; min-width: 0; margin-bottom: 8px; }
.player-head .src-path { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink); }
.player-src-counts { flex: none; }
.src-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.video-shell { position: relative; container-type: inline-size; }
.video-shell .preview-video { display: block; width: 100%; }
/* 与精修预览字幕同参：默认 72px @1920、#dcbda0、描边 12px #403c3b（types.rs 默认值） */
.cap-overlay { position: absolute; left: 5%; right: 5%; bottom: 15%; text-align: center; pointer-events: none;
  font-weight: 700; font-size: 3.75cqw; line-height: 1.45; color: #dcbda0;
  -webkit-text-stroke: 0.625cqw #403c3b; paint-order: stroke fill; }
.preview-video { width: 100%; max-height: 58vh; object-fit: contain; background: #000; border-radius: var(--r-sm); display: block; }
.cur-secs { color: var(--ink-dim); }

/* ---- 主区 header：可点选的阶段胶囊 + 唯一主行动 ---- */
.prep-head { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; }
.prep-head-top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.prep-head-cap { font-size: 12.5px; font-weight: 700; color: var(--ink-dim); }
.prep-steps { display: flex; flex-wrap: wrap; gap: 6px; }
.prep-step { display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border: 1px solid var(--line);
  border-radius: var(--r-full); background: var(--bg-soft); color: var(--ink-dim); font-size: 12px; cursor: pointer; }
.prep-step:hover:not(:disabled) { border-color: var(--main); color: var(--ink); }
.prep-step.done { border-color: var(--green); background: var(--green-soft); color: var(--green-deep); }
.prep-step.active { border-color: var(--main); background: var(--main-soft); color: var(--pink-text); }
.prep-step.off { border-style: dashed; border-color: var(--line); background: transparent; color: var(--ink-faint); }
.prep-step:disabled { cursor: default; }
.prep-step-dot { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px;
  border-radius: var(--r-full); border: 1px solid currentColor; font-size: 10px; line-height: 1; }
.prep-step-sub { font-size: 11px; opacity: .85; }
.prep-action { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.prep-primary { min-width: 200px; }
.prep-action-hint { margin: 0; flex: 1 1 220px; }

/* ---- 处理选项（details）与素材 ---- */
.prep-dock { position: sticky; top: 70px; max-height: calc(100vh - 126px); overflow-y: auto; padding-bottom: 4px; }
.prep-details > summary { cursor: pointer; font-weight: 700; font-size: 13px; color: var(--ink-dim);
  display: flex; align-items: center; gap: 8px; padding: 2px 0; list-style: none; }
.prep-details > summary::-webkit-details-marker { display: none; }
.prep-details > summary::before { content: "▸"; color: var(--ink-faint); flex: none; }
.prep-details[open] > summary::before { content: "▾"; }
.prep-details > summary:hover { color: var(--ink); }
.assets { margin-top: 10px; margin-bottom: 10px; }
.block-btn { width: 100%; justify-content: center; }
.hint { font-size: 12px; color: var(--ink-dim); }
.err { color: var(--red-deep); }

.llm-banner { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 8px 12px;
  border-radius: var(--r-sm); background: var(--amber-soft); color: var(--amber-deep);
  border: 1px solid var(--amber); font-size: 12.5px; }
.completed-hint { margin: -6px 0 0; }

@media (max-width: 1240px) {
  .prep-grid { grid-template-columns: minmax(0, 1fr); }
  .prep-dock { position: static; max-height: none; overflow: visible; }
}
</style>
