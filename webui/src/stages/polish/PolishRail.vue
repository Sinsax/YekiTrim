<template>
  <div class="polish-rail">
    <section class="card rail-card">
      <div class="rail-head">
        <h2 class="rail-h">片段</h2>
        <span class="muted small">{{ rows.length }}</span>
      </div>

      <div v-if="error" class="rail-err">
        <span>切片列表读取失败：{{ error }}</span>
        <button class="mini-btn" type="button" @click="emit('retry')">重试</button>
      </div>
      <div v-else-if="loading && !rows.length" class="rail-empty">读取中…</div>
      <div v-else-if="!rows.length" class="rail-empty">还没有可出片的片段</div>
      <div v-else class="clip-list">
        <div
          v-for="(r, i) in rows"
          :key="r.name"
          class="clip-row"
          :class="{ on: r.name === current }"
          role="button"
          tabindex="0"
          :title="'点击切换到「' + r.title + '」'"
          @click="emit('goto', r.name)"
          @keydown.enter.prevent="emit('goto', r.name)"
          @keydown.space.prevent="emit('goto', r.name)"
        >
          <span class="clip-num" aria-hidden="true">{{ i + 1 }}</span>
          <span class="clip-body">
            <span class="clip-title">{{ r.title }}</span>
            <span class="clip-meta">
              <span v-if="r.segments > 1" class="chip n" :title="rangesHint(r.ranges)">{{ r.segments }} 段</span>
              <span v-if="r.state" class="chip" :class="r.chip">{{ r.state }}</span>
            </span>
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
      <p class="hint">点一个片段进入编辑；当前片段高亮。</p>
    </section>
  </div>
</template>

<script setup>
import { rangesHint } from '../../utils'

/**
 * 精修工作台左 rail：ClipRail（S3）。
 * 列表来自 clips + polishMap（与旧 FragmentList 同一套 clipRow：已导出 / 未初始化 chip）。
 * 点一行 → router.push(stage-polish-edit)；换片段不重挂 EditorHost（App 的 key 只按 pid）。
 */
defineProps({
  rows: { type: Array, default: () => [] },
  current: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' }
})
const emit = defineEmits(['goto', 'init', 'retry'])
</script>

<style scoped>
.rail-card { padding: 12px 14px; }
.rail-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 8px; }
.rail-h { margin: 0; font-size: 12.5px; font-weight: 700; color: var(--ink-dim); }
.rail-err { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--red-deep); }
.rail-empty { font-size: 12px; color: var(--ink-dim); padding: 8px; border: 1px dashed var(--line);
  border-radius: var(--r-sm); }
.clip-list { display: flex; flex-direction: column; gap: 2px; max-height: 56vh; overflow: auto; }
.clip-row { display: flex; align-items: center; gap: 7px; padding: 6px 7px; border: 1px solid transparent;
  border-radius: var(--r-sm); cursor: pointer; }
.clip-row:hover { background: var(--bg-soft); }
.clip-row.on { background: var(--main-soft); border-color: var(--main); }
.clip-row:focus-visible { outline: 2px solid var(--main); outline-offset: 1px; }
.clip-num { flex: none; width: 16px; text-align: center; font-size: 10.5px; color: var(--ink-faint);
  font-variant-numeric: tabular-nums; }
.clip-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.clip-title { font-size: 12px; font-weight: 600; color: var(--ink); overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
.clip-row.on .clip-title { color: var(--pink-text); }
.clip-meta { display: flex; gap: 4px; flex-wrap: wrap; }
.clip-init { flex: none; padding: 1px 6px; font-size: 10.5px; }
.hint { font-size: 12px; color: var(--ink-dim); }
</style>
