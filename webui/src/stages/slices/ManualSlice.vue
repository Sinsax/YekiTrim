<template>
  <div class="manual-slice">
    <details ref="detailsEl" class="card manual-card" :open="manualOpen" @toggle="syncManual">
      <summary data-cap="prepare.manual-slice" title="自己标入点/出点：多组 = 分段剪、合并输出">手动切片</summary>
      <div class="manual-body">
        <!-- 原 PrepareView 的「标记入点/出点」靠主视频的播放位置；这里自带一只源视频播放器。 -->
        <div v-if="sourceUrl" class="manual-video">
          <video
            ref="videoRef"
            class="manual-video-el"
            controls
            playsinline
            preload="metadata"
            :src="sourceUrl"
            @timeupdate="currentTime = $event.target.currentTime"
            @loadedmetadata="onVideoMeta"
            @play="playing = true"
            @pause="playing = false"
          ></video>
          <div class="row manual-time">
            <span class="muted small mono">{{ fmtTime(currentTime) }}</span>
            <span class="muted small mono">{{ fmtSecs(currentTime) }}</span>
            <span class="muted small">播到位置后点「标记入点 / 标记出点」</span>
          </div>
        </div>
        <div v-else class="hint">找不到源视频（或不在项目目录内）—— 可直接填秒数。</div>

        <!-- 多段色带（S5c）：每一段都画一条，与下面段号同一套 segColor；当前编辑段更亮。
             旧 PrepareView 的 SubtitleTrack :ranges 接线随旧页删除 → 在切片页等价补回。 -->
        <div v-if="sliceBands.length" class="band-strip" aria-label="多段色带">
          <div
            v-for="b in sliceBands"
            :key="'band-' + b.i"
            class="mark-band"
            :class="{ on: b.on }"
            :style="{ left: b.left + '%', width: b.width + '%', background: b.fill,
                      borderLeftColor: b.line, borderRightColor: b.line }"
            :title="'第 ' + (b.i + 1) + ' 段：' + fmtClock(b.start) + ' - ' + fmtClock(b.end)"
            @click="activeRow = b.i"
          >
            <span v-if="b.width >= 3" class="mb-num">{{ b.i + 1 }}</span>
          </div>
        </div>

        <div class="slice-rows mt-6">
          <div
            v-for="(r, i) in sliceRows"
            :key="i"
            class="slice-row"
            :class="{ on: i === activeRow }"
            :title="'编辑第 ' + (i + 1) + ' 段（入点/出点只作用于选中的这段）'"
            @click="activeRow = i"
          >
            <button
              class="seg-pick"
              :class="{ on: i === activeRow }"
              :title="'选这一段来标记入点/出点'"
              :style="{ borderColor: segColor(i).line, color: segColor(i).line,
                        background: i === activeRow ? segColor(i).fill : 'transparent' }"
              @click.stop="activeRow = i"
            >{{ i + 1 }}</button>
            <input
              class="fld-input slice-time"
              type="number"
              step="0.1"
              min="0"
              placeholder="入点"
              v-model.number="r.start"
              :title="'第 ' + (i + 1) + ' 段入点（秒）'"
              @focus="activeRow = i"
            >
            <input
              class="fld-input slice-time"
              type="number"
              step="0.1"
              min="0"
              placeholder="出点"
              v-model.number="r.end"
              :title="'第 ' + (i + 1) + ' 段出点（秒）'"
              @focus="activeRow = i"
            >
            <span class="mono small flex-none">{{ hasSpan(r) ? fmtDur(Number(r.end) - Number(r.start)) : '—' }}</span>
            <button class="mini-btn flex-none" :disabled="sliceRows.length <= 1" title="删掉这一段" @click.stop="removeSliceRow(i)">×</button>
          </div>
        </div>
        <div class="row mt-6" style="gap:6px">
          <button class="mini-btn flex-1 jc-center" :title="markHint('in')" @click="mark('in')">标记入点</button>
          <button class="mini-btn flex-1 jc-center" :title="markHint('out')" @click="mark('out')">标记出点</button>
          <button class="mini-btn flex-none" title="再加一段（与已有的合成同一条片段，加完自动转到新段）" @click="addSliceRow">＋ 一段</button>
        </div>
        <div class="row spread small mt-4">
          <span class="muted">
            {{ sliceRows.length }} 段<template v-if="sliceRows.length > 1">
              · 编辑中 <b class="seg-cur-num">{{ activeRow + 1 }}</b></template>
          </span>
          <span
            v-if="sliceOverlaps.length"
            class="seg-overlap"
            :title="'第 ' + sliceOverlaps.join('、') + ' 段压在前一段上：同一段内容会被剪两遍，落盘时会自动并成一段'"
          >⚠️ 第 {{ sliceOverlaps.join('、') }} 段重叠</span>
          <span class="mono">{{ fmtDur(sliceTotal) }}</span>
        </div>
        <input
          v-model="label"
          class="fld-input mt-6"
          placeholder="片段标题"
          title="标题只用于人工查看（events.json / clip.json / 卡片展示）"
          @keyup.enter="sliceNow"
        >
        <div class="row" style="gap:6px;margin-top:8px">
          <button
            class="btn btn-primary flex-1 jc-center"
            :disabled="!canSlice || busy"
            :title="canSlice ? '按标记的起止建事件并立即开始剪切' : '每一段都要有入点和出点（出点大于入点）'"
            @click="sliceNow"
          >切片</button>
          <button class="mini-btn" :disabled="!canSlice" title="补类型 / 详情（标题已填则直接切）" @click="openAdd">更多设置</button>
        </div>
      </div>
    </details>

    <!-- 手动添加片段（轨道标记的落地表单） -->
    <AppModal :show="showAdd" title="手动切片" @close="showAdd = false">
      <div class="row">
        <div class="flex-1 minw-120"><label>开始（秒）</label>
          <input v-model.number="start" type="number" step="0.1" min="0" :disabled="sliceMulti" :title="modalStartTitle">
        </div>
        <div class="flex-1 minw-120"><label>结束（秒）</label>
          <input v-model.number="end" type="number" step="0.1" min="0" :disabled="sliceMulti"
                 :title="sliceMulti ? modalStartTitle : '结束（秒）'">
        </div>
      </div>
      <div class="row mt-8">
        <div class="flex-2 minw-180"><label>标题（仅人工查看，不影响文件名）</label><input v-model="label" placeholder="片段标题"></div>
        <div class="flex-1 minw-120">
          <label>类型</label>
          <select v-model="eventType">
            <option v-for="t in EVENT_TYPES" :key="t" :value="t">{{ TYPE_ZH[t] || t }}</option>
          </select>
        </div>
      </div>
      <label class="mt-8">详情（可选）</label>
      <textarea v-model="summary" rows="2" placeholder="给片段写点备注，留空也行"></textarea>
      <template #footer>
        <button class="btn" @click="showAdd = false">取消</button>
        <button class="btn btn-primary" :disabled="!canAddClip" @click="saveClip">生成片段</button>
      </template>
    </AppModal>
  </div>
</template>

<script setup>
/**
 * 手动切片（S2：从 views/PrepareView.vue 226-341 / 341-369 搬来）。
 * 多段 = 分段剪、合并输出；单段载荷与老路径完全一致（不带 ranges）。
 * ⚠️ 旧 PrepareView 里的同一块在 S5 之前保留不动。
 */
import { computed, ref } from 'vue'
import AppModal from '../../components/AppModal.vue'
import { projectData } from '../../api/projectData'
import { toast } from '../../stores/toast'
import { segColor, EVENT_TYPES, TYPE_ZH, fmtClock } from '../../utils'
import { useDisclosure } from '../../composables/useDisclosure'

const props = defineProps({
  pid: { type: String, required: true },
  sourceUrl: { type: String, default: '' },
  /** 项目级作用域被占用（outKey）时禁用「切片」 */
  busy: { type: Boolean, default: false }
})
const emit = defineEmits(['created'])

const detailsEl = ref(null)
const videoRef = ref(null)
/** 展开状态持久化（review M2）：旧 PrepareView 口径是默认展开 + localStorage；
 *  现在手动切片搬到了卡片墙之后，默认收起会基本看不见。新键 `slices.manualSlice`。 */
const { open: manualOpen, set: setManualOpen } = useDisclosure('slices.manualSlice', true)
function syncManual(e) { if (e?.target) setManualOpen(e.target.open) }
const currentTime = ref(0)
const playing = ref(false)
function togglePlay() {
  const v = videoRef.value
  if (!v) return
  if (v.paused) v.play(); else v.pause()
}

const sliceRows = ref([{ start: null, end: null }])
const activeRow = ref(0)
// ---- 多段色带（S5c）：全部段各一条、同一套 segColor；当前段更亮，点色带可换段 ----
const videoDuration = ref(0)
function onVideoMeta(e) { videoDuration.value = Number(e?.target?.duration) || 0 }
const sliceBandSpan = computed(() =>
  Math.max(videoDuration.value || 0, ...sliceRows.value.map((r) => Number(r.end) || 0), 1))
const sliceBands = computed(() => {
  const span = sliceBandSpan.value || 1
  return sliceRows.value.map((r, i) => {
    const start = Math.max(0, Number(r.start) || 0)
    const end = Math.max(start, Number(r.end) || 0)
    const c = segColor(i)
    const on = i === activeRow.value
    return {
      i, start, end, on,
      left: (start / span) * 100,
      width: ((end - start) / span) * 100,
      line: c.line,
      fill: on ? c.line : c.fill
    }
  }).filter((b) => b.width > 0)
})
const showAdd = ref(false)
const start = ref(0)
const end = ref(10)
const label = ref('')
const summary = ref('')
const eventType = ref('other')
const markIn = ref(0)
const markOut = ref(0)

const sliceTotal = computed(() => {
  const rs = sliceRows.value
    .map((r) => ({ start: Number(r.start) || 0, end: Number(r.end) || 0 }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start)
  let total = 0
  let lastEnd = -Infinity
  for (const r of rs) {
    if (r.start <= lastEnd) {
      if (r.end > lastEnd) {
        total += r.end - lastEnd
        lastEnd = r.end
      }
      continue
    }
    total += r.end - r.start
    lastEnd = r.end
  }
  return total
})
const sliceOverlaps = computed(() => {
  const rs = sliceRows.value
    .map((r, i) => ({ i, start: Number(r.start) || 0, end: Number(r.end) || 0 }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start)
  const out = []
  for (let k = 1; k < rs.length; k++) {
    if (rs[k].start <= rs[k - 1].end + 1e-6) out.push(rs[k].i + 1)
  }
  return out
})
const canSlice = computed(
  () => sliceRows.value.length > 0
    && sliceRows.value.every((r) => Number(r.end) > Number(r.start))
)
const sliceMulti = computed(() => sliceRows.value.length > 1 && canSlice.value)
const canAddClip = computed(
  () => !!(label.value.trim() && (sliceMulti.value || end.value > start.value))
)
const modalStartTitle = computed(() =>
  sliceMulti.value
    ? `多段（${sliceRows.value.length} 段）：起止由左侧列表决定，这里只显示首尾`
    : '开始（秒）'
)

function fmtDur(t) {
  const v = Math.max(0, Number(t) || 0)
  if (v < 60) return `${v.toFixed(1)}s`
  const m = Math.floor(v / 60)
  return `${m}m${String(Math.round(v % 60)).padStart(2, '0')}s`
}
function fmtTime(t) {
  const v = Math.max(0, Number(t) || 0)
  const m = Math.floor(v / 60)
  const s = (v % 60).toFixed(1)
  return `${String(m).padStart(2, '0')}:${s.padStart(4, '0')}`
}
function fmtSecs(t) {
  return (Math.max(0, Number(t) || 0)).toFixed(1) + 's'
}

function mark(which) {
  const t = Math.round((videoRef.value?.currentTime || currentTime.value || 0) * 10) / 10
  const row = sliceRows.value[activeRow.value] || sliceRows.value[0]
  if (which === 'in') row.start = t
  else row.end = t
  if (!(Number(row.end) > Number(row.start))) {
    if (which === 'in') row.end = t + 1
    else row.start = Math.max(0, t - 1)
  }
  markIn.value = Number(row.start) || 0
  markOut.value = Number(row.end) || 0
  start.value = markIn.value
  end.value = Math.max(markOut.value, markIn.value + 1)
}
function markHint(which) {
  const n = activeRow.value + 1
  const what = which === 'in' ? '入点' : '出点'
  if (sliceRows.value.length <= 1) return `把当前播放位置记为第 ${n} 段的${what}`
  return `把当前播放位置记为**第 ${n} 段**的${what}（只影响选中那段；先点行/编号换段）`
}
function addSliceRow() {
  const t = Math.round((videoRef.value?.currentTime || currentTime.value || 0) * 10) / 10
  sliceRows.value.push({ start: t, end: null })
  activeRow.value = sliceRows.value.length - 1
}
function hasSpan(r) {
  return Number(r?.end) > Number(r?.start)
}
function removeSliceRow(i) {
  if (sliceRows.value.length <= 1) return
  sliceRows.value.splice(i, 1)
  activeRow.value = Math.max(0, Math.min(activeRow.value, sliceRows.value.length - 1))
}
function sliceRangePayload() {
  return sliceRows.value.map((r) => ({
    start_sec: Number(r.start) || 0,
    end_sec: Number(r.end) || 0
  }))
}

function openAdd() {
  if (detailsEl.value && !detailsEl.value.open) detailsEl.value.open = true
  start.value = markIn.value
  end.value = markOut.value > markIn.value ? markOut.value : markIn.value + 10
  showAdd.value = true
}

function sliceNow() {
  if (!canSlice.value) { toast('每一段都要有入点和出点（出点大于入点）'); return }
  if (!label.value.trim()) { toast('填个片段标题，或点「更多设置」补类型/详情'); openAdd(); return }
  const ranges = sliceRangePayload()
  doCreate({
    start: ranges[0].start_sec,
    end: ranges[ranges.length - 1].end_sec,
    ranges,
    label: label.value.trim(),
    summary: summary.value,
    type: eventType.value
  })
}

async function saveClip() {
  const ranges = sliceMulti.value ? sliceRangePayload() : null
  if (!sliceMulti.value && end.value <= start.value) { toast('结束必须大于开始'); return }
  doCreate({
    start: ranges ? ranges[0].start_sec : start.value,
    end: ranges ? ranges[ranges.length - 1].end_sec : end.value,
    ranges,
    label: label.value.trim(),
    summary: summary.value,
    type: eventType.value
  })
}

/** 建事件（标题唯一必填）→ 立刻剪切 → 通知父级刷新并选中。 */
async function doCreate({ start: s, end: e, ranges, label: lb, summary: sm, type: ty }) {
  if (!lb) { toast('请填写标题'); return }
  if (e <= s) { toast('结束必须大于开始'); return }
  try {
    const created = await projectData.createEvent(props.pid, {
      label: lb,
      start_sec: s,
      end_sec: e,
      event_type: ty,
      summary: sm,
      // **多段才带 ranges**：单段（含老路径）载荷一个字段都不变
      ...(ranges && ranges.length > 1 ? { ranges } : {})
    })
    const rank = created?.event?.rank
    let cutErr = null
    if (rank) {
      try { await projectData.cutOne(props.pid, rank) } catch (err) { cutErr = err }
    }
    showAdd.value = false
    label.value = ''
    summary.value = ''
    sliceRows.value = [{ start: null, end: null }]
    activeRow.value = 0
    markIn.value = 0
    markOut.value = 0
    start.value = 0
    end.value = 10
    toast(`已生成片段「${lb}」，正在剪切`)
    emit('created', rank)
    if (cutErr) toast('剪切启动失败：' + (cutErr?.message || cutErr), 'err')
  } catch (e2) {
    toast(e2.message, 'err')
  }
}

defineExpose({ openAdd, togglePlay })
</script>

<style scoped>
.manual-card { padding: 12px 16px; }
.manual-card > summary { cursor: pointer; font-weight: 700; font-size: 13px; color: var(--ink-dim);
  display: flex; align-items: center; gap: 8px; list-style: none; padding: 2px 0; }
.manual-card > summary::-webkit-details-marker { display: none; }
.manual-card > summary::before { content: "▸"; color: var(--ink-faint); flex: none; }
.manual-card[open] > summary::before { content: "▾"; }
.manual-card > summary:hover { color: var(--ink); }
.manual-body { margin-top: 10px; }
.manual-video-el { display: block; width: 100%; max-height: 46vh; object-fit: contain;
  background: #000; border-radius: var(--r-sm); }
.manual-time { margin-top: 6px; }
.slice-rows { --chip-bg: var(--main-soft); }
.slice-row { display: flex; align-items: center; gap: 6px; padding: 2px 4px; border-radius: 6px;
  border-left: 3px solid transparent; cursor: pointer; }
.slice-row.on { background: var(--chip-bg); border-left-color: var(--pink-text); }
.slice-time { flex: 1 1 0; width: auto; min-width: 0; padding: 4px 8px; font-size: 12px; text-align: center; max-width: 120px; }
.seg-pick { flex: none; width: 20px; height: 20px; padding: 0; border-radius: var(--r-full);
  border: 1px solid var(--line); background: var(--card); color: var(--ink-dim);
  font-size: 10.5px; line-height: 1; cursor: pointer; }
.seg-pick.on { border-color: var(--pink-text); background: var(--main-soft); color: var(--pink-text); font-weight: 700; }
.seg-cur-num { color: var(--pink-text); }
.seg-overlap { color: var(--amber-deep); font-size: 11px; white-space: nowrap; }
/* S5c 多段色带（与 SubtitleTrack 的 .mark-band 同形：全部段、当前段更亮） */
.band-strip { position: relative; height: 22px; margin-top: 8px; border-radius: var(--r-sm);
  background: var(--bg-soft); border: 1px solid var(--line-soft); overflow: hidden; }
.band-strip .mark-band { position: absolute; top: 0; bottom: 0; z-index: 1; cursor: pointer;
  border-left: 1px solid var(--main); border-right: 1px solid var(--main); }
.band-strip .mark-band.on { box-shadow: inset 0 0 0 1px var(--card); opacity: 1; }
.band-strip .mark-band:not(.on) { opacity: .75; }
.band-strip .mb-num { position: absolute; left: 2px; top: 1px; font-size: 9px; line-height: 1.2;
  color: #fff; text-shadow: 0 1px 2px rgba(0,0,0,.55); font-weight: 700; }
.hint { font-size: 12px; color: var(--ink-dim); }
</style>
