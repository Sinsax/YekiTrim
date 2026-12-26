<template>
  <div class="polish-rail-wrap" aria-label="片段列表">
    <div v-if="error" class="rail-err">
      <span>切片列表读取失败：{{ error }}</span>
      <button class="mini-btn" type="button" @click="emit('retry')">重试</button>
    </div>
    <div v-else-if="loading && !rows.length" class="rail-empty">片段列表读取中…</div>
    <div v-else-if="!rows.length" class="rail-empty">还没有可出片的片段</div>
    <div v-else ref="listEl" class="clip-list">
      <div
        v-for="(r, i) in rows"
        :key="r.name"
        class="clip-row"
        :class="{ on: r.name === current }"
        role="button"
        tabindex="0"
        :aria-current="r.name === current ? 'true' : undefined"
        :title="'点击切换到「' + r.title + '」'"
        @click="emit('goto', r.name)"
        @keydown.enter.prevent="emit('goto', r.name)"
        @keydown.space.prevent="emit('goto', r.name)"
      >
        <span class="clip-num" aria-hidden="true">{{ i + 1 }}</span>
        <span class="clip-title">{{ r.title }}</span>
        <span class="clip-meta">
          <span v-if="r.segments > 1" class="chip n" :title="rangesHint(r.ranges)">{{ r.segments }} 段</span>
          <span v-if="r.state" class="chip" :class="r.chip">{{ r.state }}</span>
        </span>
        <button
          v-if="!r.initialized"
          class="mini-btn clip-init"
          type="button"
          title="解析字幕/弹幕并创建 polish.toml"
          @click.stop="emit('init', r.name)"
        >初始化</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { nextTick, ref, watch } from 'vue'
import { rangesHint } from '../../utils'

/**
 * 精修工作台顶部横向片段条（P1：由原左 rail 竖列表改为单行横向轨道）：
 * 不再占 240px 固定列；切换片段仍走 `gotoClip` → `stage-polish-edit`（换片段不重挂 EditorHost）。
 * 切片段后把当前片段滚进可视区（`block: 'nearest'`，不带动整页纵向滚动）。
 */
const props = defineProps({
  rows: { type: Array, default: () => [] },
  current: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' }
})
const emit = defineEmits(['goto', 'init', 'retry'])
const listEl = ref(null)

watch(() => props.current, (cur) => {
  if (!cur) return
  nextTick(() => {
    const root = listEl.value
    const active = root?.querySelector?.('.clip-row.on')
    if (active?.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
}, { immediate: true })
</script>

<style scoped>
.polish-rail-wrap { min-width: 0; }
.clip-list { display: flex; align-items: center; gap: 6px; overflow-x: auto; padding: 2px 1px 6px;
  scrollbar-width: thin; }
.clip-row { flex: none; display: inline-flex; align-items: center; gap: 6px; max-width: 250px;
  padding: 5px 10px; border: 1px solid var(--line-soft); border-radius: var(--r-sm);
  background: var(--card); cursor: pointer; font-size: 12px; color: var(--ink); }
.clip-row:hover { background: var(--bg-soft); border-color: var(--line); }
.clip-row.on { background: var(--main-soft); border-color: var(--main); color: var(--pink-text); font-weight: 600; }
.clip-row:focus-visible { outline: 2px solid var(--main); outline-offset: 1px; }
.clip-num { flex: none; font-size: 11px; color: var(--ink-faint); font-variant-numeric: tabular-nums; }
.clip-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 170px; }
.clip-meta { flex: none; display: inline-flex; align-items: center; gap: 4px; }
.clip-meta .chip { font-size: 10px; padding: 1px 6px; }
.clip-init { flex: none; padding: 2px 6px; font-size: 11px; }
.rail-err { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--red-deep); }
.rail-empty { font-size: 12px; color: var(--ink-dim); }
</style>
