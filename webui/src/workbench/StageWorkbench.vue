<template>
  <div class="stage-wb" :data-stage="stage" :data-pid="pid">
    <div class="stage-wb-body"><slot /></div>
    <footer v-if="$slots.taskbar" class="stage-taskbar"><slot name="taskbar" /></footer>
  </div>
</template>

<script setup>
/**
 * 阶段工作台公共壳（P1 轻量版）：
 * - 只提供 `data-stage` / `data-pid` 根标识与底部吸底的 `StageTaskBar` 槽位。
 * - **不再强制** rail / main / dock 三栏网格：三种工作流的宽度需求不同（封面设计器、卡片墙、
 *   编辑器对主列宽的要求完全不同），各自的栅格与右栏由阶段页面自己声明。
 * - 本组件不取数、不 import 任何 `stages/*`。
 */
defineProps({
  stage: { type: String, required: true },
  pid: { type: String, default: '' }
})
</script>

<style scoped>
.stage-wb { position: relative; min-width: 0; }
.stage-wb-body { min-width: 0; }
.stage-taskbar { position: sticky; bottom: 0; z-index: 6; margin-top: 12px; height: 36px; min-height: 36px;
  display: flex; align-items: center; overflow: hidden; background: var(--card);
  border: 1px solid var(--line); border-radius: var(--r-md); }
</style>
