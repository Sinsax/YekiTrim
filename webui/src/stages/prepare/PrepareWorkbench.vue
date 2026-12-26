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
      <template #rail>
        <div class="prep-rail">
          <section class="card prep-card">
            <h2 class="prep-h">处理步骤</h2>
            <div class="stage-list" data-cap="prepare.stage-select">
              <button
                v-for="st in stageRows"
                :key="st.key"
                type="button"
                class="stage-row"
                :class="{ on: stageSel[st.key], done: st.state === 'done', active: st.state === 'active' }"
                :disabled="busy"
                :title="stageSel[st.key] ? '已纳入一键处理，点击排除' : '点击纳入一键处理'"
                @click="toggleStage(st.key)"
              >
                <span class="stage-dot" aria-hidden="true">{{ st.state === 'done' ? '✓' : st.index }}</span>
                <span class="stage-name">{{ st.label }}</span>
                <span class="stage-sub">{{ st.sub }}</span>
              </button>
            </div>
            <p class="hint">点亮的阶段会纳入主按钮的一键处理。</p>
          </section>

          <section class="card prep-card">
            <h2 class="prep-h">源素材</h2>
            <div class="src-path mono small" :title="status?.input_file">{{ status?.input_file || '暂无输入视频' }}</div>
            <div class="src-counts">
              <span class="chip n">字幕 {{ txItems.length }}</span>
              <span class="chip n">弹幕 {{ dmItems.length }}</span>
            </div>
            <p class="hint">素材清单在右侧「处理选项」里切换 / 删除。</p>
          </section>

        </div>
      </template>

      <template #main>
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

          <header class="card prep-head">
            <div class="prep-head-cap">处理进度</div>
            <div class="prep-steps">
              <div v-for="st in prepSteps" :key="st.key" class="prep-step" :class="st.state">
                <span class="prep-step-dot" aria-hidden="true">{{ st.state === 'done' ? '✓' : '' }}</span>
                <span class="prep-step-name">{{ st.label }}</span>
                <span class="prep-step-sub">{{ st.sub }}</span>
              </div>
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
              <div v-else class="muted small done-hint">已完成 · 去「切片」看结果</div>
            </div>
          </header>

          <div class="card player-card">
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
      </template>

      <template #dock>
        <div class="prep-dock">
          <!-- S5a：转写 / 检测参数从全局「设置 → 处理」迁到这里（ASR 模式也只在此一处）。 -->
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

          <!-- 旧「处理选项」整块搬来：只识别 / 事件检测 / 素材清单 / 重新查找事件。
               高级项默认折叠（<details>）；锚点位置与旧页同一批 data-cap。 -->
          <details class="card prep-card prep-details" :open="materialsOpen" @toggle="onMaterialsToggle">
            <summary data-cap="prepare.materials" title="分步处理、弹幕/字幕清单与重新处理">处理选项</summary>
            <button
              class="mini-btn block-btn mt-8"
              data-cap="prepare.run-step"
              :disabled="!canRunAsr || busy"
              :title="asrRunTitle"
              @click="runAsr"
            >{{ canRunAsr ? '只识别' : '已跑过' }}</button>
            <button
              class="mini-btn block-btn mt-8"
              :disabled="!hasTranscript || !hasVideo || busy"
              title="只跑事件检测，不剪片段"
              @click="runDetectOnly"
            >事件检测</button>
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

          <section class="card prep-card">
            <h2 class="prep-h">说明</h2>
            <p class="hint">主按钮：没字幕先转写（成功自动接检测），已有字幕就只检测；有事件后去切片。</p>
            <p class="hint">手动切片在「切片」工作台。</p>
          </section>
        </div>
      </template>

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
 * 预处理工作台（S1）：把 PrepareView 搬进 StageWorkbench 新壳。
 * - 手动切片 / 添加片段不搬（S2 归切片工作台）。
 * - 状态与动作在 usePrepareWorkbench（主按钮状态机 / ASR 槽 / 字幕自动保存 / 任务链不变）。
 * - 路由 stage-prepare：/p/:pid/prepare（S5 已删旧页与旧路由）。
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
/** 「处理选项」展开状态：沿用旧页同一个 localStorage 键，刷新后保持。 */
const { open: materialsOpen, set: setMaterialsOpen } = useDisclosure('prepare.materials', false)
function onMaterialsToggle(e) { if (e?.target) setMaterialsOpen(e.target.open) }
/** 旧页的 `v-if="isAdmin"` 用的是函数引用（恒真）；新页按意图做成响应式布尔。 */
const admin = computed(() => isAdmin())

const {
  src, videoRef, currentTime, playing, loadError, notFound, writeBlocked, llmMissing,
  completed, stageSel, segments, duration, activeSub, status,
  saveState, saveHint, busy, hasTranscript, txEmptyText, hasEvents, hasClips, hasVideo,
  slicesPath, primaryDisabled, primaryLabel, primaryTitle, completedText, completedHint,
  completedHintTitle, prepSteps, stageRows, redetectTitle, asrMode, canPickAsr, canRunAsr,
  asrRunTitle, asrTip, asrHint, dmItems, txItems, picker, pickerTitle, pickerExts,
  stageSettings, stageSettingsLoaded, stageSettingsSaving, stageSettingsError, stageSettingsNotice,
  loadStageSettings, resetStageSettingsToGlobal,
  candidateList, pickerRel, pickerPicked, pickerLabel, dmHint, assetsHint, assetsRoot,
  fmtTime, fmtSecs,
  load, openPicker, closePicker, pickCandidate, pickServerFile, onPickerDir, applyPick,
  activate, removeItem, togglePlay, onMeta, seekTo, onTrackSave, saveAsrMode, changeAsrMode,
  saveStageSettings, runAsr,
  runDetectOnly, onRedetect, onPrimary, toggleStage, goImport
} = usePrepareWorkbench(pid)
</script>

<style scoped>
.prep-rail, .prep-dock, .prep-main { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.prep-card { padding: 12px 14px; }
.prep-h { margin: 0 0 8px; font-size: 12.5px; font-weight: 700; color: var(--ink-dim); }
.src-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.src-counts { display: flex; gap: 6px; margin-top: 6px; }

.player-card { display: flex; flex-direction: column; }
.video-shell { position: relative; container-type: inline-size; }
.video-shell .preview-video { display: block; width: 100%; }
/* 与精修预览字幕同参：默认 72px @1920、#dcbda0、描边 12px #403c3b（types.rs 默认值） */
.cap-overlay { position: absolute; left: 5%; right: 5%; bottom: 15%; text-align: center; pointer-events: none;
  font-weight: 700; font-size: 3.75cqw; line-height: 1.45; color: #dcbda0;
  -webkit-text-stroke: 0.625cqw #403c3b; paint-order: stroke fill; }
.preview-video { width: 100%; max-height: 62vh; object-fit: contain; background: #000; border-radius: var(--r-sm); display: block; }
.cur-secs { color: var(--ink-dim); }

/* ---- 主区 header：步骤 chips + 唯一主行动 ---- */
.prep-head { display: flex; flex-direction: column; gap: 10px; }
.prep-head-cap { font-size: 11px; letter-spacing: .08em; color: var(--ink-faint); }
.prep-steps { display: flex; flex-wrap: wrap; gap: 6px; }
.prep-step { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border: 1px solid var(--line);
  border-radius: var(--r-full); background: var(--bg-soft); color: var(--ink-dim); font-size: 12px; }
.prep-step.done { border-color: var(--green); background: var(--green-soft); color: var(--green-deep); }
.prep-step.active { border-color: var(--main); background: var(--main-soft); color: var(--pink-text); }
.prep-step-dot { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px;
  border-radius: var(--r-full); border: 1px solid currentColor; font-size: 10px; line-height: 1; }
.prep-step-sub { font-size: 11px; opacity: .85; }
.prep-action { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.prep-primary { min-width: 220px; }
.done-hint { padding-top: 0; }

/* ---- 处理步骤（stage-select）：从旧页原样搬来 ---- */
.stage-list { display: flex; flex-direction: column; gap: 2px; margin: 0 0 6px; }
.stage-row { display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 8px;
  border-radius: var(--r-sm); border: 1px solid transparent; background: transparent; text-align: left;
  cursor: pointer; transition: background var(--dur-fast) var(--ease), border-color var(--dur-fast) var(--ease); }
.stage-row:hover:not(:disabled) { background: var(--bg-soft); }
.stage-row:disabled { opacity: .55; cursor: not-allowed; }
.stage-row.on { border-color: var(--line-soft); }
.stage-row.active .stage-dot { position: relative; }
.stage-row.active .stage-dot::after { content: ''; position: absolute; inset: -1.5px; border-radius: inherit;
  pointer-events: none; border: 1.5px solid var(--main); animation: ring-pulse 1.8s var(--ease-out) infinite; }
.stage-dot { flex: none; width: 20px; height: 20px; border-radius: var(--r-full); display: flex;
  align-items: center; justify-content: center; font-size: 11px; font-weight: var(--fw-semi);
  font-variant-numeric: tabular-nums; border: 1.5px dashed var(--line); color: var(--ink-faint); background: var(--card); }
.stage-row.on .stage-dot { border-style: solid; border-color: var(--ink-dim); color: var(--ink-dim); }
.stage-name { flex: 1 1 auto; min-width: 0; font-size: 13px; font-weight: var(--fw-semi); color: var(--ink-faint);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stage-row.on .stage-name { color: var(--ink); }
.stage-sub { flex: none; font-size: 11.5px; color: var(--ink-faint); white-space: nowrap; }
.stage-row.done .stage-dot { border-style: solid; border-color: var(--green); background: var(--green-soft); color: var(--green-deep); }
.stage-row.done .stage-sub { color: var(--green-deep); }
.stage-row.active .stage-dot { border-style: solid; border-color: var(--main); background: var(--main); color: var(--bg); }
.stage-row.active .stage-name, .stage-row.active .stage-sub { color: var(--pink-text); }

/* ---- 处理选项（details）与素材 ---- */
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

@media (max-width: 1100px) {
  .prep-primary { flex: 1 1 220px; }
}
</style>
