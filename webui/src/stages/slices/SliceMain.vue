<template>
  <div class="slice-main">
    <div v-if="loadError" class="error-banner">
      <Icon name="alert" :size="15" /> {{ loadError }}
      <button class="mini-btn flex-none" @click="emit('retry')">重试</button>
    </div>

    <UiSkeleton v-if="loading" variant="grid" :count="6" />

    <!-- 真·空页（没事件也没片段）：一句人话 + 两条路。 -->
    <AppEmptyState
      v-else-if="showEmptyAll"
      icon="scissors"
      title="还没有可剪的片段"
      description="先在「预处理」页查找事件，再回来剪片段"
      primary="去预处理"
      :primary-to="{ name: 'stage-prepare', params: { pid } }"
      secondary="手动添加"
      @secondary="openManualAdd"
    />

    <template v-else>
      <!-- 顶操作条：一个主行动 + 一个「⋯ 更多」。
           ⚠️ slices.redetect / slices.add-clip 是高级项，必须留在 details 里。 -->
      <div class="row slices-bar">
        <button
          v-if="uncutCount > 0"
          class="btn btn-primary"
          data-cap="slices.cut-all"
          :title="`把 ${uncutCount} 个还没剪出来的事件一次剪成片段`"
          @click="clipsRef?.cutAll()"
        >一键剪出全部（{{ uncutCount }}）</button>
        <details ref="moreRef" class="more-menu" @keydown.esc="closeMore">
          <summary class="mini-btn" title="更多片段操作">⋯ 更多</summary>
          <div class="more-pop">
            <router-link
              class="mini-btn"
              data-cap="slices.redetect"
              :to="{ name: 'stage-prepare', params: { pid } }"
              title="重新检测属于预处理阶段：到预处理页重跑事件检测"
              @click="closeMore()"
            >去预处理重新检测</router-link>
            <button
              class="mini-btn"
              data-cap="slices.add-clip"
              :disabled="!clipsRef"
              @click="closeMore(); clipsRef?.openAdd()"
            >添加片段</button>
          </div>
        </details>
      </div>

      <!-- 全部剪完了：下一步只由这条 NextStepBar 承担（一页一个主按钮）。 -->
      <NextStepBar
        v-if="clipCount > 0 && uncutCount === 0"
        data-cap="slices.go-polish"
        :title="`已剪出 ${clipCount} 个片段`"
        desc="做智能剪辑、运镜与封面"
        cta="去精修"
        :to="{ name: 'stage-polish', params: { pid } }"
      />

      <ProjectClipsSection
        v-if="project"
        ref="clipsRef"
        :project="project"
        :project-data="projectData"
        :source-url="sourceUrl"
        @changed="emit('changed')"
        @select="emit('select', $event)"
      />
      <div v-else class="empty"><div class="empty-icon"><Icon name="film" :size="24" /></div>未找到项目</div>
    </template>

    <!-- 手动切片（S2 从 Prepare 搬来）：卡片墙之后，高级折叠。 -->
    <ManualSlice
      v-if="project"
      ref="manualRef"
      :pid="pid"
      :source-url="sourceUrl"
      :busy="busy"
      @created="onCreated"
    />
  </div>
</template>

<script setup>
/**
 * 切片工作台 main（S2）：顶操作条 + 片段卡墙（复用 ProjectClipsSection）+ 手动切片。
 * 「重新检测」不再是本阶段动作 → 链到 stage-prepare（事件检测的所有权在预处理）。
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import Icon from '../../components/Icon.vue'
import AppEmptyState from '../../components/AppEmptyState.vue'
import NextStepBar from '../../components/NextStepBar.vue'
import ProjectClipsSection from '../../components/ProjectClipsSection.vue'
import UiSkeleton from '../../components/ui/UiSkeleton.vue'
import ManualSlice from './ManualSlice.vue'
import { uncutEventsOf } from '../../utils'

const props = defineProps({
  pid: { type: [String, Number], required: true },
  project: { type: Object, default: null },
  projectData: { type: Object, default: () => ({ events: [], clips: [], polishMap: {} }) },
  sourceUrl: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  loadError: { type: String, default: '' },
  busy: { type: Boolean, default: false }
})
const emit = defineEmits(['changed', 'select', 'retry'])

const clipsRef = ref(null)
const manualRef = ref(null)
const moreRef = ref(null)

const uncutCount = computed(() => uncutEventsOf(props.projectData?.events, props.projectData?.clips).length)
const clipCount = computed(() => (props.projectData?.clips || []).length)
const eventCount = computed(() => (props.projectData?.events || []).length)
/** 真·空页：没事件也没片段。读失败时不出空态（让上面的错误条说话）。 */
const showEmptyAll = computed(() =>
  !props.loading && !props.loadError && !!props.project && !clipCount.value && !eventCount.value
)

function closeMore() {
  if (moreRef.value) moreRef.value.open = false
}
function onDocPointerDown(e) {
  if (moreRef.value?.open && !moreRef.value.contains(e.target)) closeMore()
}
function openManualAdd() {
  manualRef.value?.openAdd()
}
function onCreated(rank) {
  emit('changed')
  if (rank != null) emit('select', { kind: 'event', rank })
}

onMounted(() => document.addEventListener('pointerdown', onDocPointerDown))
onUnmounted(() => document.removeEventListener('pointerdown', onDocPointerDown))
</script>

<style scoped>
.slice-main { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.error-banner { margin-bottom: 0; }
.slices-bar { align-items: center; gap: 8px; flex-wrap: wrap; }
.slices-bar button:disabled { opacity: .45; cursor: not-allowed; }
.more-menu { position: relative; margin-left: auto; }
.more-menu > summary { list-style: none; cursor: pointer; user-select: none; }
.more-menu > summary::-webkit-details-marker { display: none; }
.more-menu[open] > summary { color: var(--pink-text); border-color: var(--main); }
.more-pop { position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; display: flex;
  flex-direction: column; gap: 6px; min-width: 120px; padding: 8px; background: var(--card);
  border: 1px solid var(--line); border-radius: var(--r-sm); box-shadow: var(--e-2); }
.more-pop .mini-btn { justify-content: flex-start; white-space: nowrap; }
</style>
