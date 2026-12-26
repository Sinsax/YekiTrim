<template>
  <section class="card dock-card">
    <h2 class="dock-h">LLM 预设</h2>
    <p class="hint">「智能剪辑」会重新分段并重做全部事件（手工添加的贴纸/运镜会被替换）。模型与密钥在「设置 → LLM 配置」。</p>
    <p v-if="llmMissing" class="hint">未配置 AI 模型 —— 可手动剪辑，不影响导出。</p>

    <details class="llm-link">
      <summary class="mini-btn">链路生效值（只读）</summary>
      <p v-if="effectiveError" class="hint ss-err">读取失败：{{ effectiveError }}</p>
      <pre v-else-if="effective" class="llm-pre">{{ effectiveText }}</pre>
      <p v-else class="hint">读取中…</p>
      <p class="hint">用哪条链路 / 提示词 / 参数在「设置 → LLM 配置 → 链路配置」里改。</p>
    </details>

    <button class="btn btn-primary dock-btn" data-cap="polish.llm" :disabled="busy || running" @click="runAll">智能剪辑（全部重做）</button>

    <div class="llm-segs">
      <div class="mono small">只重做本段（{{ segments.length }} 段）</div>
      <div v-if="!segments.length" class="hint">还没有分段</div>
      <div v-for="(s, i) in segments" :key="i" class="llm-seg-row">
        <span class="llm-seg-name">第 {{ i + 1 }} 段<template v-if="s.label"> · {{ s.label }}</template></span>
        <button class="mini-btn" :disabled="busy || running" @click="redoSeg(i)">只重做本段</button>
      </div>
    </div>
  </section>
</template>

<script setup>
/**
 * 精修 LLM 预设（S4）：链路生效值（只读）+ 全部重做 + 逐段「只重做本段」。
 * 模型/密钥/链路/提示词仍在全局「设置 → LLM 配置」里改（这里不放 base_url / api_key）。
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { confirmDialog } from '../../stores/dialog'
import { toast } from '../../stores/toast'
import { healthPayload, refreshHealth } from '../../stores/health'
import { runLlm, runLlmSegment } from '../../api/polish'
import { fetchEffective } from '../../api/llm'
import { watchJob } from '../../api/jobs'

const props = defineProps({
  pid: { type: [String, Number], required: true },
  dir: { type: String, required: true },
  busy: { type: Boolean, default: false },
  segments: { type: Array, default: () => [] }
})
const emit = defineEmits(['reload'])
const running = ref(false)
const effective = ref(null)
const effectiveError = ref('')
const effectiveText = computed(() => JSON.stringify(effective.value, null, 2))
const llmMissing = ref(false)
let jobCloser = null
function closeJob() {
  try { jobCloser?.close?.() } catch { /* 订阅已结束 */ }
  jobCloser = null
}

async function loadLlmReady() {
  try {
    const h = healthPayload() || await refreshHealth()
    llmMissing.value = h?.llm === false
  } catch { llmMissing.value = false }
}
async function loadEffective() {
  effectiveError.value = ''
  try { effective.value = await fetchEffective('polish') } catch (e) { effectiveError.value = e.message || String(e) }
}
onMounted(() => { loadEffective(); loadLlmReady() })
onUnmounted(closeJob)

async function runAll() {
  if (running.value || props.busy) return
  const ok = await confirmDialog(
    '将重新分段并重做全部事件：当前的段与事件（含手工添加的贴纸/运镜）都会被替换。\n'
    + '失败的分段会在时间轴上标出来，可以之后单独重做那一段。',
    { title: 'LLM 剪辑（全部重做）？' }
  )
  if (!ok) return
  running.value = true
  try {
    const r = await runLlm(props.pid, props.dir, true)
    toast(r?.queued ? '已排队：轮到时自动开始' : '智能剪辑已启动')
    if (r?.id) {
      closeJob()
      jobCloser = watchJob(r.id, { onDone: () => { running.value = false; closeJob(); emit('reload') } })
    } else running.value = false
  } catch (e) {
    running.value = false
    toast(e.message || '智能剪辑启动失败', 'err')
  }
}

async function redoSeg(index) {
  if (running.value || props.busy) return
  const ok = await confirmDialog(
    '将只重做第 ' + (Number(index) + 1) + ' 段的事件：这一段现有的事件（含手工添加的贴纸/运镜）会被替换。\n'
    + '其余分段、筛选词与高亮词都不动。',
    { title: '只重做本段事件？', danger: true }
  )
  if (!ok) return
  running.value = true
  try {
    const r = await runLlmSegment(props.pid, props.dir, index)
    toast(r?.queued ? '已排队：轮到时自动开始' : '只重做本段已启动')
    if (r?.id) {
      closeJob()
      jobCloser = watchJob(r.id, { onDone: () => { running.value = false; closeJob(); emit('reload') } })
    } else running.value = false
  } catch (e) {
    running.value = false
    toast(e.message || '只重做本段启动失败', 'err')
  }
}
</script>

<style scoped>
.dock-card { padding: 12px 14px; }
.dock-h { margin: 0 0 8px; font-size: 12.5px; font-weight: 700; color: var(--ink-dim); }
.dock-btn { width: 100%; justify-content: center; margin: 6px 0; }
.llm-link { margin: 6px 0; }
.llm-link > summary { list-style: none; cursor: pointer; }
.llm-link > summary::-webkit-details-marker { display: none; }
.llm-pre { max-height: 180px; overflow: auto; font-size: 10.5px; background: var(--bg-soft);
  border: 1px solid var(--line-soft); border-radius: var(--r-sm); padding: 6px; white-space: pre-wrap; }
.llm-segs { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; }
.llm-seg-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.llm-seg-name { font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ss-err { color: var(--red-deep); }
.hint { font-size: 12px; color: var(--ink-dim); }
</style>
