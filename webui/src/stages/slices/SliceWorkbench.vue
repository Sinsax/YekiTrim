<template>
  <StageWorkbench stage="slices" :pid="pid">
    <template #rail>
      <SliceRail
        :events="uncutEvents"
        :selected-rank="selectedEventRank"
        :pid="pid"
        @select="selectEvent"
      />
    </template>

    <template #main>
      <SliceMain
        :pid="pid"
        :project="project"
        :project-data="projectDataRef"
        :source-url="sourceUrl"
        :loading="loading"
        :load-error="loadError"
        :busy="busy"
        @changed="load({ silent: true })"
        @select="handleSelect"
        @retry="load()"
      />
    </template>

    <template #dock>
      <SliceDock
        :event="selectedEvent"
        :clip="selectedClip"
        :cutting="cutting"
        :cutting-loaded="cuttingLoaded"
        :cutting-saving="cuttingSaving"
        :cutting-error="cuttingError"
        @save-event="onSaveEvent"
        @save-cutting="saveCutting"
      />
    </template>

    <template #taskbar>
      <StageTaskBar :scope-keys="scopeKeys" :scope-kinds="scopeKinds" />
    </template>
  </StageWorkbench>
</template>

<script setup>
/**
 * 切片工作台（S2）：壳 + 未切事件池（rail）+ 卡片墙/手动切片（main）+ 属性/阶段设置（dock）+ 任务条。
 * 路由 stage-slices 走临时路径 /p/:pid/stage/slices（旧 project-slices 仍保留到 S5）。
 */
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import StageWorkbench from '../../workbench/StageWorkbench.vue'
import StageTaskBar from '../../workbench/StageTaskBar.vue'
import SliceRail from './SliceRail.vue'
import SliceMain from './SliceMain.vue'
import SliceDock from './SliceDock.vue'
import { outKey, idxKey } from '../../api/jobs'
import { useSliceWorkbench } from './useSliceWorkbench'

const route = useRoute()
const pid = computed(() => String(route.params.pid || ''))
const scopeKeys = computed(() => [outKey(pid.value), idxKey(pid.value)])
/** outKey 也被管线 / 转写任务持有 —— 只认剪切任务，别把别的阶段的任务算成「本阶段任务」。 */
const scopeKinds = ['cut_one', 'cut_all']

const {
  project, projectDataRef, sourceUrl, loading, loadError, load,
  uncutEvents, selectedEvent, selectedClip, selectedEventRank,
  selectEvent, handleSelect, busy,
  cutting, cuttingLoaded, cuttingSaving, cuttingError, saveCutting,
  saveEvent
} = useSliceWorkbench(pid)

function onSaveEvent(payload) {
  if (!payload) return
  saveEvent(payload.rank, payload)
}
</script>
