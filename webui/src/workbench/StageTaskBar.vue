<template>
  <div class="stage-taskbar-inner">
    <span class="stb-cap">本阶段任务</span>

    <template v-if="lastError">
      <span class="stb-err" :title="lastError">任务列表读取失败：{{ lastError }}</span>
      <button class="mini-btn" type="button" @click="reload()">重试</button>
    </template>
    <template v-else-if="job">
      <span class="chip" :class="statusClass(job.status)">{{ statusText(job.status) }}</span>
      <b class="stb-kind">{{ kindText(job.kind) }}</b>
      <div v-if="pct !== null" class="progress stb-progress" :title="pct + '%'">
        <div :style="{ width: pct + '%' }"></div>
      </div>
      <span v-if="msg" class="stb-msg" :title="msgTitle">{{ msg }}</span>
      <span v-if="extraActive > 0" class="stb-extra" :title="'另有 ' + extraActive + ' 条进行中的本阶段任务'">+{{ extraActive }}</span>
      <button
        v-if="isActive(job)"
        class="mini-btn danger"
        type="button"
        :disabled="canceling"
        title="停止当前任务"
        @click="cancel(job)"
      >{{ canceling ? '停止中…' : '停止' }}</button>
    </template>
    <span v-else class="stb-idle">{{ loaded ? '暂无任务' : '读取中…' }}</span>

    <span class="stb-spacer"></span>
    <button class="mini-btn" type="button" title="打开任务抽屉看完整日志" @click="openJobs()">全部任务</button>
  </div>
</template>

<script setup>
/**
 * 阶段任务条（S1）：只读共享 useJobs，按 api/jobs.js 的资源键过滤（不新建任务源）。
 * 失败原因常驻在条上（唯一例外：失败原因必须显示）；「全部任务」打开现有 JobDrawer。
 */
import { computed, ref } from 'vue'
import { useJobs } from '../composables/useJobs'
import { jobsApi, isActive, jobLine, kindText, queueDetail, statusClass, statusText } from '../api/jobs'
import { openJobs } from '../stores/ui'
import { toast } from '../stores/toast'

const props = defineProps({
  /** 本阶段作用域资源键（api/jobs.js::outKey / clipKey / idxKey …） */
  scopeKeys: { type: Array, default: () => [] },
  /** 可选：只看这些 kind。切片阶段只认 cut_one / cut_all —— outKey 也被管线任务持有，
   *  不筛就会把别的阶段的任务显示成「本阶段任务」。空数组 = 不按 kind 筛（旧行为）。 */
  scopeKinds: { type: Array, default: () => [] }
})

const { jobs, reload, loaded, lastError } = useJobs()
const canceling = ref(false)

const keys = computed(() => (props.scopeKeys || []).map(String).filter(Boolean))
const kinds = computed(() => (props.scopeKinds || []).map(String).filter(Boolean))
const mine = computed(() => {
  if (!keys.value.length) return []
  return (jobs.value || []).filter((j) =>
    (j.resources || []).some((r) => keys.value.includes(r))
    && (!kinds.value.length || kinds.value.includes(String(j.kind || '')))
  )
})
const activeJobs = computed(() => mine.value.filter(isActive))
/** 有活动任务就显示活动任务（running 优先）；没有活动任务时**失败优先**（最近的 failed），
 *  否则才取最新一条 —— 否则一次失败之后又成功/取消了别的任务，失败原因就被新任务盖掉了。 */
const job = computed(() => {
  const act = activeJobs.value
  if (act.length) return act.find((j) => j.status === 'running') || act[0]
  return mine.value.find((j) => j.status === 'failed') || mine.value[0] || null
})
const extraActive = computed(() => Math.max(0, activeJobs.value.length - 1))
const pct = computed(() => {
  const j = job.value
  if (!j || j.status !== 'running' || !(j.total > 0)) return null
  return Math.max(0, Math.min(100, Math.round((j.current * 100) / j.total)))
})
const msg = computed(() => {
  const j = job.value
  if (!j) return ''
  if (j.status === 'failed') return j.error || j.message || '失败'
  if (j.status === 'queued') return queueDetail(j)
  if (j.status === 'succeeded') return j.message && j.message !== '完成' ? jobLine(j) : ''
  if (j.status === 'cancelled') return j.message && j.message !== '已取消' ? j.message : ''
  return jobLine(j) || j.message || ''
})
const msgTitle = computed(() => (msg.value || '') + (job.value ? ' · ' + kindText(job.value.kind) : ''))

async function cancel(j) {
  if (!j || canceling.value) return
  canceling.value = true
  try {
    await jobsApi.cancel(j.id)
    toast('已请求停止')
    await reload()
  } catch (e) {
    toast(e.message || '停止失败', 'err')
  } finally {
    canceling.value = false
  }
}
</script>

<style scoped>
.stage-taskbar-inner { display: flex; align-items: center; gap: 8px; width: 100%; height: 100%;
  min-width: 0; padding: 0 10px; font-size: 12px; }
.stb-cap { flex: none; font-size: 11px; letter-spacing: .06em; color: var(--ink-faint); }
.stb-kind { flex: none; white-space: nowrap; font-weight: 600; }
.stb-msg { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--ink-dim); font-size: 11.5px; }
.stb-progress { flex: none; width: 120px; height: 6px; }
.stb-extra { flex: none; font-size: 11px; color: var(--ink-faint); }
.stb-spacer { flex: 1 1 auto; }
.stb-idle { color: var(--ink-faint); font-size: 11.5px; }
.stb-err { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--red-deep); }
@media (max-width: 760px) {
  .stb-cap { display: none; }
  .stb-progress { width: 64px; }
}
</style>
