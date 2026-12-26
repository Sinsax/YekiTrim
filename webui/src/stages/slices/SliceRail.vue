<template>
  <div class="slice-rail">
    <section class="card rail-card">
      <div class="rail-head">
        <h2 class="rail-h">未切事件池</h2>
        <span class="chip a" title="检测到、但还没有剪出片段的事件">待切 {{ events.length }}</span>
      </div>

      <input
        v-model="query"
        class="fld-input rail-search"
        placeholder="筛选事件（标题 / 详情）"
        aria-label="筛选未切事件"
      >

      <label class="rail-sort">
        <span class="muted small">排序</span>
        <select v-model="sortKey" class="rail-select">
          <option v-for="s in SORTS" :key="s.key" :value="s.key">{{ s.label }}</option>
        </select>
      </label>

      <div v-if="!events.length" class="rail-empty">没有未切事件。先到预处理查找事件。</div>
      <div v-else-if="!list.length" class="rail-empty">没有匹配的事件。</div>
      <div v-else class="pool-list">
        <button
          v-for="ev in list"
          :key="ev.rank"
          type="button"
          class="pool-row"
          :class="{ on: selectedRank != null && Number(ev.rank) === Number(selectedRank) }"
          :title="ev.summary || ev.label"
          @click="emit('select', ev)"
        >
          <span class="pool-label">{{ ev.label }}</span>
          <span class="pool-meta">
            <span class="mono">{{ fmtClock(ev.start_sec) }} · {{ Math.max(0, Math.round((Number(ev.end_sec) || 0) - (Number(ev.start_sec) || 0))) }}s</span>
            <span v-if="Number(ev.danmaku_count)" class="pool-num">弹幕 {{ ev.danmaku_count }}</span>
          </span>
        </button>
      </div>

      <router-link class="mini-btn rail-link" :to="{ name: 'stage-prepare', params: { pid } }">
        去预处理查找事件 →
      </router-link>
    </section>
  </div>
</template>

<script setup>
/**
 * 切片工作台左 rail：未切事件池（S2）。
 * 可筛选 / 排序；点一条 = 在 SliceDock 里看它的属性。
 */
import { computed, ref } from 'vue'
import { fmtClock } from '../../utils'

const props = defineProps({
  events: { type: Array, default: () => [] },
  selectedRank: { type: [Number, String], default: null },
  pid: { type: [String, Number], required: true }
})
const emit = defineEmits(['select'])

const SORTS = [
  { key: 'popularity', label: '热度', dir: 'desc' },
  { key: 'start', label: '开始时间', dir: 'asc' },
  { key: 'danmaku', label: '弹幕量', dir: 'desc' },
  { key: 'subtitle', label: '字幕量', dir: 'desc' }
]
const query = ref('')
const sortKey = ref('popularity')

function sortVal(ev, key) {
  if (key === 'start') return Number(ev.start_sec) || 0
  if (key === 'danmaku') return Number(ev.danmaku_count) || 0
  if (key === 'subtitle') return Number(ev.subtitle_count) || 0
  return Number(ev.popularity) || 0
}

const list = computed(() => {
  const q = query.value.trim().toLowerCase()
  const opt = SORTS.find((s) => s.key === sortKey.value) || SORTS[0]
  return (props.events || [])
    .filter((ev) => !q
      || String(ev.label || '').toLowerCase().includes(q)
      || String(ev.summary || '').toLowerCase().includes(q))
    .slice()
    .sort((a, b) => {
      const va = sortVal(a, opt.key)
      const vb = sortVal(b, opt.key)
      if (va !== vb) return (va - vb) * (opt.dir === 'asc' ? 1 : -1)
      return Number(a.rank) - Number(b.rank)
    })
})
</script>

<style scoped>
.rail-card { padding: 12px 14px; }
.rail-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 8px; }
.rail-h { margin: 0; font-size: 12.5px; font-weight: 700; color: var(--ink-dim); }
.rail-search { font-size: 12px; padding: 5px 8px; }
.rail-sort { display: flex; align-items: center; gap: 6px; margin: 8px 0; }
.rail-select { flex: 1 1 0; width: auto; min-width: 0; font-size: 12px; padding: 4px 8px; }
.rail-empty { font-size: 12px; color: var(--ink-dim); padding: 8px; border: 1px dashed var(--line);
  border-radius: var(--r-sm); }
.pool-list { display: flex; flex-direction: column; gap: 2px; max-height: 48vh; overflow: auto; }
.pool-row { display: flex; flex-direction: column; align-items: stretch; gap: 2px; width: 100%;
  padding: 6px 7px; border: 1px solid transparent; border-radius: var(--r-sm);
  background: transparent; text-align: left; cursor: pointer; }
.pool-row:hover { background: var(--bg-soft); }
.pool-row.on { background: var(--main-soft); border-color: var(--main); }
.pool-label { font-size: 12px; font-weight: 600; color: var(--ink); overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
.pool-meta { display: flex; align-items: center; justify-content: space-between; gap: 6px;
  font-size: 10.5px; color: var(--ink-faint); }
.pool-num { flex: none; }
.rail-link { width: 100%; justify-content: center; margin-top: 8px; }
</style>
