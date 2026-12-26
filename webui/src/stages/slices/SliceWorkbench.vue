<template>
  <StageWorkbench stage="slices" :pid="pid">
    <SliceMain
      :pid="pid"
      :project="project"
      :project-data="projectDataRef"
      :source-url="sourceUrl"
      :loading="loading"
      :load-error="loadError"
      :busy="busy"
      @changed="load({ silent: true })"
      @retry="load()"
      @open-cutting="showCutting = true"
    />

    <AppModal :show="showCutting" title="剪出设置" @close="showCutting = false">
      <SliceDock
        :cutting="cutting"
        :cutting-loaded="cuttingLoaded"
        :cutting-saving="cuttingSaving"
        :cutting-error="cuttingError"
        @save-cutting="onSaveCutting"
      />
    </AppModal>

    <template #taskbar>
      <StageTaskBar :scope-keys="scopeKeys" :scope-kinds="scopeKinds" />
    </template>
  </StageWorkbench>
</template>

<script setup>
/**
 * 切片工作台（P1 布局）：全宽卡片墙（未切事件与已剪片段同一面墙、同一套筛选与编辑弹窗）
 * + 「剪出设置」弹窗 + 底部任务条。不再常驻左侧未切池与右侧重复属性表单。
 */
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import StageWorkbench from '../../workbench/StageWorkbench.vue'
import StageTaskBar from '../../workbench/StageTaskBar.vue'
import AppModal from '../../components/AppModal.vue'
import SliceMain from './SliceMain.vue'
import SliceDock from './SliceDock.vue'
import { outKey, idxKey } from '../../api/jobs'
import { useSliceWorkbench } from './useSliceWorkbench'

const route = useRoute()
const pid = computed(() => String(route.params.pid || ''))
const scopeKeys = computed(() => [outKey(pid.value), idxKey(pid.value)])
/** outKey 也被管线 / 转写任务持有 —— 只认剪切任务，别把别的阶段的任务算成「本阶段任务」。 */
const scopeKinds = ['cut_one', 'cut_all']
const showCutting = ref(false)

const {
  project, projectDataRef, sourceUrl, loading, loadError, load, busy,
  cutting, cuttingLoaded, cuttingSaving, cuttingError, saveCutting
} = useSliceWorkbench(pid)

async function onSaveCutting(payload) {
  const ok = await saveCutting(payload)
  if (ok) showCutting.value = false
}
</script>
