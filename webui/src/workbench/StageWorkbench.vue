<template>
  <div
    class="stage-wb"
    :class="{ 'is-rail-collapsed': railCollapsedEffective, 'is-dock-collapsed': dockCollapsed, 'is-narrow': isNarrow }"
    :data-stage="stage"
    :data-pid="pid"
  >
    <div class="stage-wb-body">
      <aside class="stage-rail" :class="{ 'is-collapsed': railCollapsedEffective }" aria-label="阶段工具">
        <div class="stage-rail-head">
          <span v-show="!railCollapsedEffective" class="stage-rail-cap">工具</span>
          <button
            class="stage-collapse"
            type="button"
            :title="railCollapsedEffective ? '展开左侧工具' : '收起左侧工具'"
            :aria-label="railCollapsedEffective ? '展开左侧工具' : '收起左侧工具'"
            :aria-expanded="!railCollapsedEffective"
            @click="toggleRail"
          >{{ railCollapsedEffective ? '›' : '‹' }}</button>
        </div>
        <div v-show="!railCollapsedEffective" class="stage-rail-body"><slot name="rail" /></div>
        <div v-if="railCollapsedEffective" class="stage-rail-stub" aria-hidden="true">工具</div>
      </aside>

      <section class="stage-main"><slot name="main" /></section>

      <button
        v-if="!isNarrow && dockCollapsed"
        class="stage-dock-reopen mini-btn"
        type="button"
        title="展开阶段设置"
        aria-label="展开阶段设置"
        @click="dockCollapsed = false"
      >设置</button>

      <!-- ⚠️ 用 v-show（不是 v-if）：dock 里的空容器是 TimelineEditor 的 Teleport 目标
           （#polish-props-dock）—— 折叠/抽屉关闭时它也必须留在 document 里，
           否则 onMounted 时 querySelector 拿不到，属性面板整块不显示。 -->
      <!-- ⚠️ 窄屏抽屉必须 Teleport 到 body：`.content` 是 position:relative;z-index:1 的堆叠上下文，
           里面再大的 z-index 也盖不过 `.crumbs`（sticky z-index:9）—— 抽屉顶部的「×」会被
           吸顶栏压住、点不到（实测 elementFromPoint 命中 .crumbs）。宽屏 :disabled 时留在 grid 里。 -->
      <Teleport to="body" :disabled="!isNarrow">
        <div
          v-if="isNarrow && dockOpen"
          class="stage-dock-mask"
          aria-hidden="true"
          @click="closeDock"
        ></div>
        <aside
          id="stage-dock-panel"
          ref="dockRef"
          v-show="showDock"
          class="stage-dock"
          :class="{ 'is-drawer': isNarrow }"
          aria-label="阶段设置"
          :role="isNarrow ? 'dialog' : undefined"
          :aria-modal="isNarrow ? 'true' : undefined"
          :tabindex="isNarrow ? -1 : undefined"
        >
          <div class="stage-dock-head">
            <span class="stage-dock-cap">{{ dockTitle }}</span>
            <button
              class="stage-collapse"
              type="button"
              :title="isNarrow ? '关闭阶段设置' : '收起阶段设置'"
              :aria-label="isNarrow ? '关闭阶段设置' : '收起阶段设置'"
              @click="toggleDock"
            >{{ isNarrow ? '×' : '›' }}</button>
          </div>
          <div class="stage-dock-body"><slot name="dock" /></div>
        </aside>
      </Teleport>

      <button
        v-if="isNarrow && !dockOpen"
        ref="dockFabRef"
        class="stage-dock-fab mini-btn"
        type="button"
        title="打开阶段设置"
        aria-controls="stage-dock-panel"
        :aria-expanded="dockOpen"
        @click="dockOpen = true"
      >阶段设置</button>
    </div>

    <footer class="stage-taskbar"><slot name="taskbar" /></footer>
  </div>
</template>

<script setup>
/**
 * 阶段工作台统一外壳（S1）：
 * - 只做布局 / 折叠 / 断点 / 焦点顺序；不取数、不拥有业务状态。
 * - 槽位： #rail（左 240px） #main（中） #dock（右 320px） #taskbar（底 36px）。
 * - 折叠是 UI-only：localStorage `yekitrim.v2.stageWorkbench.<stage>`（不写 store）。
 * - ≤1320px：dock 变右侧抽屉（默认收起，按钮打开）；≤1000px 时 rail 自动收到 48px（可点开 pin 住）。
 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useOverlay } from '../composables/useOverlay'

const props = defineProps({
  stage: { type: String, required: true },
  pid: { type: String, default: '' },
  dockTitle: { type: String, default: '阶段设置' }
})

const LS_PREFIX = 'yekitrim.v2.stageWorkbench.'
function readLayout(stage) {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_PREFIX + stage) || 'null')
    return { railCollapsed: raw?.railCollapsed === true, dockCollapsed: raw?.dockCollapsed === true }
  } catch {
    return { railCollapsed: false, dockCollapsed: false }
  }
}
const saved = readLayout(props.stage)
const railCollapsed = ref(saved.railCollapsed)
const dockCollapsed = ref(saved.dockCollapsed)
/** 窄屏下 dock 抽屉是否打开（不持久化）。 */
const dockOpen = ref(false)
/** 断点：≤1320 dock 变抽屉（原 1100 —— 240+320 固定轨道在 1101 时主列只剩 183px）。 */
const NARROW_Q = '(max-width: 1320px)'
/** 更窄一档：rail 自动收到 48px（把宽度让给主列）。 */
const TIGHT_Q = '(max-width: 1000px)'
/** 首帧就按断点定（放 onMounted 会先闪一帧 dock）。 */
const isNarrow = ref(typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(NARROW_Q).matches : false)
const isTight = ref(typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(TIGHT_Q).matches : false)
/** 窄档下用户手动展开 rail 的临时态（不持久化）。 */
const railPinned = ref(false)

let mq = null
let tightMq = null
function onMq(e) {
  isNarrow.value = e.matches
  if (!e.matches) dockOpen.value = false
}
function onTight(e) {
  isTight.value = e.matches
  if (!e.matches) railPinned.value = false
}

/** 生效的 rail 折叠态：用户折叠 OR 更窄档自动折叠（用户点了展开就 pin 住）。 */
const railCollapsedEffective = computed(() => railCollapsed.value || (isTight.value && !railPinned.value))
const showDock = computed(() => (isNarrow.value ? dockOpen.value : !dockCollapsed.value))

function toggleRail() {
  if (railCollapsedEffective.value) {
    railCollapsed.value = false
    railPinned.value = true
  } else {
    railCollapsed.value = true
    railPinned.value = false
  }
}

const dockRef = ref(null)
const dockFabRef = ref(null)
/** 关抽屉：FAB 是 v-if（打开时被移除），useOverlay 的 lastActive 已不在 document 里 → 手动还焦点。 */
function closeDock() {
  if (!dockOpen.value) return
  dockOpen.value = false
  nextTick(() => { if (isNarrow.value) dockFabRef.value?.focus?.() })
}
function toggleDock() {
  if (isNarrow.value) closeDock()
  else dockCollapsed.value = !dockCollapsed.value
}

// 窄屏抽屉：焦点圈定 / Esc 关闭 / 还焦点（手动）/ 滚动锁（useOverlay 锁 body）。
useOverlay({
  isOpen: () => isNarrow.value && dockOpen.value,
  onClose: closeDock,
  rootRef: dockRef,
  initialFocus: (root) => root?.querySelector?.('.stage-collapse') || null,
  restoreFocus: false
})

// useOverlay 只锁 body；本页真正滚动的是 .main —— 抽屉开着时也把它锁住。
watch(() => isNarrow.value && dockOpen.value, (open) => {
  const el = document.querySelector('.main')
  if (el) el.style.overflowY = open ? 'hidden' : ''
})

watch([railCollapsed, dockCollapsed], ([rail, dock]) => {
  try { localStorage.setItem(LS_PREFIX + props.stage, JSON.stringify({ railCollapsed: rail, dockCollapsed: dock })) } catch {}
})

onMounted(() => {
  if (typeof window === 'undefined' || !window.matchMedia) return
  mq = window.matchMedia(NARROW_Q)
  tightMq = window.matchMedia(TIGHT_Q)
  isNarrow.value = mq.matches
  isTight.value = tightMq.matches
  if (mq.addEventListener) mq.addEventListener('change', onMq)
  else if (mq.addListener) mq.addListener(onMq)
  if (tightMq.addEventListener) tightMq.addEventListener('change', onTight)
  else if (tightMq.addListener) tightMq.addListener(onTight)
})
onUnmounted(() => {
  if (mq) {
    if (mq.removeEventListener) mq.removeEventListener('change', onMq)
    else if (mq.removeListener) mq.removeListener(onMq)
    mq = null
  }
  if (tightMq) {
    if (tightMq.removeEventListener) tightMq.removeEventListener('change', onTight)
    else if (tightMq.removeListener) tightMq.removeListener(onTight)
    tightMq = null
  }
  const el = document.querySelector('.main')
  if (el) el.style.overflowY = ''
})
</script>

<style scoped>
.stage-wb { position: relative; }
.stage-wb-body { display: grid; grid-template-columns: 240px minmax(0, 1fr) 320px; gap: 12px; align-items: start; }
.stage-wb.is-rail-collapsed .stage-wb-body { grid-template-columns: 48px minmax(0, 1fr) 320px; }
.stage-wb.is-dock-collapsed .stage-wb-body { grid-template-columns: 240px minmax(0, 1fr) 48px; }
.stage-wb.is-rail-collapsed.is-dock-collapsed .stage-wb-body { grid-template-columns: 48px minmax(0, 1fr) 48px; }
/* 窄屏（≤1320px）：dock 变抽屉，不占列；见 .stage-dock.is-drawer */
.stage-wb.is-narrow .stage-wb-body { grid-template-columns: 240px minmax(0, 1fr); }
.stage-wb.is-narrow.is-rail-collapsed .stage-wb-body { grid-template-columns: 48px minmax(0, 1fr); }

.stage-rail, .stage-dock { min-width: 0; }
.stage-rail-head, .stage-dock-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 6px; }
.stage-rail-cap, .stage-dock-cap { font-size: 11px; letter-spacing: .08em; color: var(--ink-faint); }
.stage-collapse { display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 24px; height: 24px; padding: 0; border: 1px solid var(--line); border-radius: var(--r-sm);
  background: var(--card); color: var(--ink-dim); cursor: pointer; font-size: 14px; line-height: 1; }
.stage-collapse:hover { color: var(--pink-text); border-color: var(--main); }
.stage-rail-body, .stage-dock-body { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.stage-rail.is-collapsed .stage-rail-head { justify-content: center; }
.stage-rail-stub { writing-mode: vertical-rl; text-align: center; font-size: 11px; color: var(--ink-faint);
  padding: 14px 0; letter-spacing: .12em; }
.stage-dock-reopen { grid-column: 3; align-self: start; width: 48px; height: 36px; padding: 0; }
.stage-main { min-width: 0; }
/* 宽屏 dock 吸附（review H2）：`.main` 是整页滚动容器，切片卡片墙很长；
   不 sticky 时滚下去选卡片，属性/剪出设置已在视口外（实测滚 1500px 后 y=-1412）。
   只对切片阶段启用 —— prepare / polish 的 dock 结构不同，不动。
   top 让开 sticky 的 .crumbs（58px）+ 12px；max-height 再让开底部 sticky 的
   .stage-taskbar（36px）—— dock 自己滚，不裁内容。 */
.stage-wb[data-stage="slices"] .stage-dock:not(.is-drawer) {
  position: sticky;
  top: 70px;
  max-height: calc(100vh - 130px);
  overflow-y: auto;
}

.stage-dock.is-drawer { position: fixed; top: 0; right: 0; bottom: 0; width: min(360px, 92vw);
  z-index: 55; overflow-y: auto; background: var(--card); border-left: 1px solid var(--line);
  padding: 12px 14px 24px; box-shadow: var(--shadow-hover); }
.stage-dock-mask { position: fixed; inset: 0; z-index: 50; background: var(--scrim); }
.stage-dock-fab { position: fixed; right: 16px; bottom: 54px; z-index: 20; }

.stage-taskbar { position: sticky; bottom: 0; z-index: 6; margin-top: 12px; height: 36px; min-height: 36px;
  display: flex; align-items: center; overflow: hidden; background: var(--card);
  border: 1px solid var(--line); border-radius: var(--r-md); }

@media (max-width: 1320px) {
  .stage-rail-head { margin-bottom: 4px; }
}
</style>
