<template>
  <!-- 预处理阶段设置（S5a）：从全局「设置 → 处理」迁来的转写 / 检测参数。
       写入本工程 yekitrim.toml 的 [asr] / [detection]；ASR 模式是这里唯一入口。 -->
  <section class="card ss-card" data-cap="prepare.settings">
    <h2 class="ss-h">阶段设置 · 转写与检测</h2>

    <div v-if="error" class="ss-err">
      <span>阶段设置读取失败：{{ error }}</span>
      <button class="mini-btn" type="button" @click="$emit('retry')">重试</button>
    </div>
    <p v-else-if="!loaded" class="hint">阶段设置读取中…</p>

    <div class="asr-row" :title="asrTip">
      <label class="asr-name" for="prep-asr-mode">ASR 模式</label>
      <select
        id="prep-asr-mode"
        class="asr-select"
        data-cap="prepare.asr-mode"
        :value="asrMode"
        :disabled="!canPickAsr || busy || locked"
        @change="$emit('change-asr-mode', $event.target.value)"
      >
        <option value="hybrid">hybrid · 更准（双模型）</option>
        <option value="single">single · 更快（单模型）</option>
      </select>
    </div>
    <p class="hint">{{ asrHint }}</p>

    <label class="ss-field">主播名（默认值）
      <input
        v-model="form.detection.vtuber_name"
        type="text"
        placeholder="只用于产物标题，切片时不用"
        title="只用于产物标题（`标题【名】`）：不参与切片、不参与目录命名；每个工程可在出片页覆盖"
        :disabled="locked"
      >
    </label>

    <SliderField
      v-model="form.detection.danmaku_window_secs"
      label="弹幕窗口"
      unit="s"
      :min="1"
      :max="60"
      :step="1"
      :disabled="locked"
    />

    <details class="ss-adv">
      <summary>高级参数<span class="muted small">断句 / 调参</span></summary>

      <div class="ss-sec-title">识别与检测<span class="muted small">默认值已按实测调好</span></div>
      <label class="ck-line">
        <input v-model="form.asr.vad" type="checkbox" :disabled="locked">
        VAD 只解码语音段
      </label>

      <div class="ss-sec-title">断句与分块<span class="muted small">默认值已按实测调好</span></div>
      <SliderField v-model="form.asr.chunk_duration" label="分块时长" unit="s" :min="20" :max="300" :step="10" :disabled="locked" />
      <SliderField v-model="form.asr.chunk_overlap" label="块间重叠" unit="s" :min="0" :max="60" :step="1" :disabled="locked" />
      <SliderField v-model="form.asr.segment_gap" label="强停顿阈值" unit="s" :min="0.3" :max="5" :step="0.1" :disabled="locked" />
      <SliderField v-model="form.asr.breath_gap" label="气口" unit="s" :min="0.1" :max="1" :step="0.05" :disabled="locked" />
      <SliderField v-model="form.asr.soft_cut_secs" label="标点软切" unit="s" :min="1" :max="20" :step="0.5" :disabled="locked" />
      <SliderField v-model="form.asr.max_segment_chars" label="字数硬上限" :min="10" :max="80" :step="1" :disabled="locked" />
      <SliderField v-model="form.asr.snap_window" label="吸附半径" unit="s" :min="0" :max="2" :step="0.05" :disabled="locked" />
      <SliderField v-model="form.asr.num_workers" label="并行数" hint="0 = 自动" :min="0" :max="32" :step="1" :disabled="locked" />

      <div class="ss-sec-title">VAD 与解码<span class="muted small">默认值已按实测调好</span></div>
      <SliderField v-model="form.asr.vad_threshold" label="VAD 阈值" :min="0" :max="1" :step="0.05" hint="调高 = 多解码、少省时间" :disabled="locked" />
      <SliderField v-model="form.asr.vad_rescue_db" label="电平兜底" unit="dB" :min="0" :max="40" :step="1" hint="0 = 关" :disabled="locked" />
      <SliderField v-model="form.asr.max_new_tokens" label="解码上限" hint="token" :min="128" :max="2048" :step="64" :disabled="locked" />
      <SliderField v-model="form.asr.segment_padding" label="解码余量" unit="s" :min="0" :max="1" :step="0.05" hint="实测非 0 会扰动文本" :disabled="locked" />
    </details>

    <div class="ss-actions">
      <button
        class="btn btn-primary ss-save"
        type="button"
        :disabled="saving || locked || !dirty"
        @click="submit"
      >{{ saving ? '保存中…' : '保存阶段设置' }}</button>
      <button
        class="mini-btn ss-reset"
        type="button"
        :disabled="saving || locked"
        title="删掉本工程的 [asr]/[detection] 覆盖，全部改回跟随全局配置"
        @click="$emit('reset')"
      >恢复跟随全局</button>
    </div>
    <p v-if="notice" class="hint ss-notice">{{ notice }}</p>
    <p class="hint" title="工程级 yekitrim.toml 只在值不等于默认时覆盖全局；等于默认值 = 跟随全局。">等于默认值的项按全局配置生效。</p>
    <p class="hint">写入本工程 yekitrim.toml 的 [asr] / [detection]。</p>
  </section>
</template>

<script setup>
/**
 * 预处理阶段设置（S5a）：把全局「设置 → 处理」里的转写 / 检测参数迁到阶段 dock。
 * - ASR 模式（prepare.asr-mode）只在这里出现一次；「处理选项」里不再有第二份。
 * - 表单读写由 usePrepareWorkbench 管：读 projectData.config 的合并生效值，
 *   保存走 patchConfig 写本工程 yekitrim.toml。
 */
import { computed, reactive, ref, watch } from 'vue'
import SliderField from '../../components/SliderField.vue'

const props = defineProps({
  asrMode: { type: String, default: 'hybrid' },
  settings: { type: Object, required: true },
  loaded: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  error: { type: String, default: '' },
  busy: { type: Boolean, default: false },
  canPickAsr: { type: Boolean, default: true },
  asrTip: { type: String, default: '' },
  asrHint: { type: String, default: '' },
  notice: { type: String, default: '' }
})
const emit = defineEmits(['save', 'change-asr-mode', 'retry', 'reset'])

const form = reactive({
  asr: {
    num_workers: 0,
    chunk_duration: 60,
    chunk_overlap: 10,
    segment_gap: 1,
    breath_gap: 0.25,
    soft_cut_secs: 6,
    max_segment_chars: 30,
    snap_window: 0.3,
    segment_padding: 0,
    max_new_tokens: 256,
    vad: true,
    vad_threshold: 0.5,
    vad_rescue_db: 16
  },
  detection: { danmaku_window_secs: 10, vtuber_name: '' }
})
const baseline = ref('')
const locked = computed(() => !props.loaded || !!props.error || props.saving)
const snapshot = () => JSON.stringify({ asr: { ...form.asr }, detection: { ...form.detection } })
const dirty = computed(() => snapshot() !== baseline.value)

/** 用父级读到的合并生效值填表；props 变了（重新读配置后）就整体同步。 */
function fill() {
  const s = props.settings || {}
  const a = s.asr || {}
  const d = s.detection || {}
  form.asr.num_workers = a.num_workers ?? 0
  form.asr.chunk_duration = a.chunk_duration ?? 60
  form.asr.chunk_overlap = a.chunk_overlap ?? 10
  form.asr.segment_gap = a.segment_gap ?? 1
  form.asr.breath_gap = a.breath_gap ?? 0.25
  form.asr.soft_cut_secs = a.soft_cut_secs ?? 6
  form.asr.max_segment_chars = a.max_segment_chars ?? 30
  form.asr.snap_window = a.snap_window ?? 0.3
  form.asr.segment_padding = a.segment_padding ?? 0
  form.asr.max_new_tokens = a.max_new_tokens ?? 256
  form.asr.vad = a.vad ?? true
  form.asr.vad_threshold = a.vad_threshold ?? 0.5
  form.asr.vad_rescue_db = a.vad_rescue_db ?? 16
  form.detection.danmaku_window_secs = d.danmaku_window_secs ?? 10
  form.detection.vtuber_name = d.vtuber_name || ''
  baseline.value = snapshot()
}
watch(() => props.settings, fill, { immediate: true, deep: true })

function submit() {
  if (locked.value || !dirty.value) return
  emit('save', { asr: { ...form.asr }, detection: { ...form.detection } })
}
</script>

<style scoped>
.ss-card { padding: 12px 14px; }
.ss-h { margin: 0 0 8px; font-size: 12.5px; font-weight: 700; color: var(--ink-dim); }
.ss-err { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--red-deep); }
.asr-row { display: flex; align-items: center; gap: 6px; }
.asr-name { flex: none; font-size: 12px; font-weight: 600; color: var(--ink-dim); }
.asr-select { flex: 1 1 0; width: auto; min-width: 0; font-size: 12px; padding: 4px 8px; }
.asr-select:disabled { opacity: .6; }
.ss-field { display: block; margin-top: 8px; font-size: 12px; color: var(--ink-dim); }
.ss-field input { margin-top: 4px; }
.ss-adv { margin-top: 10px; border-top: 1px dashed var(--line-soft); padding-top: 6px; }
.ss-adv > summary { cursor: pointer; font-weight: 700; font-size: 13px; color: var(--ink-dim);
  display: flex; align-items: center; gap: 6px; list-style: none; }
.ss-adv > summary::-webkit-details-marker { display: none; }
.ss-adv > summary::before { content: '▸'; color: var(--ink-faint); flex: none; }
.ss-adv[open] > summary::before { content: '▾'; }
.ss-sec-title { margin: 8px 0 4px; font-size: 12px; font-weight: 700; color: var(--ink-dim);
  display: flex; align-items: baseline; gap: 6px; }
.ck-line { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ink-dim); margin: 4px 0; }
.ck-line input[type="checkbox"] { width: auto; flex: none; margin: 0; }
.ss-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
.ss-save { flex: 1 1 auto; justify-content: center; margin-top: 0; }
.ss-reset { flex: none; }
.ss-notice { margin-top: 6px; color: var(--amber-deep); }
.hint { font-size: 12px; color: var(--ink-dim); }
</style>
