<template>
  <AppModal :show="show" title="素材库" wide @close="show = false">
    <AssetLibrary ref="libRef" :is-admin="admin" :pid="pid" />
  </AppModal>
</template>

<script setup>
/**
 * 精修素材库弹窗宿主（P1）：左 rail 撤掉后，由 `PolishWorkbench` 顶部「素材库」按钮调 `open(kind)`。
 * 同一组件、同一服务；`openKind` 会强制展开对应 kind 的 disclosure，并透传当前 pid 供按项目素材定位。
 */
import { computed, nextTick, ref } from 'vue'
import AppModal from '../../components/AppModal.vue'
import AssetLibrary from './AssetLibrary.vue'
import { isAdmin } from '../../stores/auth'

defineProps({
  pid: { type: [String, Number], default: '' }
})

const show = ref(false)
const libRef = ref(null)
const admin = computed(() => isAdmin())

async function open(kind) {
  show.value = true
  await nextTick()
  libRef.value?.openKind?.(kind || '')
}

defineExpose({ open })
</script>
