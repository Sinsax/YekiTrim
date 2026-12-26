# StageWorkbench S6 拆巨石（2026-12-25）

> 范围：`webui/src/components` 四个巨石的可分批拆分（计划 §6、§7 S6、§8）。
> 本批做了 TimelineEditor（属性面板 + 泳道轨）、PolishPreview（三个自绘层）、CoverDesigner（标题 HTML composable）；
> AssetLibrary 未拆（见「剩余清单」）。**未提交 git**，未回退 S1–S5。

## 拆前 → 拆后（行数）

| 文件 | 拆前 | 拆后 | 新文件 |
|---|---:|---:|---|
| `components/TimelineEditor.vue` | 3951 | 3341 | `components/polish/timeline/TimelinePropsPanel.vue` 708；`components/polish/timeline/TimelineLaneTracks.vue` 246 |
| `components/PolishPreview.vue` | 4511 | 4433 | `components/polish/preview/PreviewStickerLayer.vue` 25；`PreviewTextLayer.vue` 92；`PreviewCaptionLayer.vue` 67 |
| `components/CoverDesigner.vue` | 2412 | 2337 | `components/polish/cover/useCoverTitleHtml.js` 86 |
| `stages/polish/AssetLibrary.vue` | 2039 | 2039 | （未拆，见剩余） |

## 行为清单（拆前 = 拆后）

### TimelineEditor → TimelinePropsPanel（Teleport 属性面板）
- 属性面板仍 `<Teleport :to="teleportTo">`，仍由父级 `v-if="teleportTo"` 门控；`teleportTo` 仍在父级 `onMounted` 里等 `document.querySelector(target)` 成功后才赋值；`propsTarget` 默认 `'#tl-props-host'` 未动。
- 面板 DOM/class 原样：`.props-panel` / `.type-ro` / `.pos-row` / `.angle-*` / `.ck-row` / `.manual-row` / `.seg-gen` 等；25 条面板专属 scoped CSS 随模板搬进子组件（父级已删，避免重复）。
- 父级按**同名 props** 传入 83 个状态/动作；v-for 局部变量（`f`/`i`/`o`/`t`/`sp`）在子模板内自然遮蔽，无需重命名。
- `v-model.number="selStart" / "selEnd"` → 子组件 `selStartModel/selEndModel` 只发 `update:selStart/selEnd`，父级原 computed setter（夹取 + `writeSpan` + `touch(dirtyKindOf(...))`）原样保留。
- `@click="selected = null; edlSelected = -1"` → 子 `emit('close')` → 父级同一行赋值；`emit('redo-segment', selected.si)` 原样（子 emit，父级 `@redo-segment` 转发）。
- `@input="onPanelEdit"` / `@change="onPanelCommit"`、`FieldControl` 的 `controlKind()` 与「空串写 undefined」规则原样（`FieldControl` + `controlKind` 搬进子组件）。
- `saved` / `preview` / `done` 三信号顺序未动（都在父级脚本里）。

### TimelineEditor → TimelineLaneTracks（源泳道块 + EDL 成片轨 + 标尺/热度带）
- `.timeline-tracks` 整块（`v-for` 的源泳道、EDL lane、ruler lane、wave layer、heat layer）原样搬出；DOM 结构与 class 不变。
- 块点击/拖拽：子模板 `@pointerdown.stop` 等改为 emit 到父级同名处理函数（`startPointer(e, lane, block, mode)` / `onBlockClick` / `onBlockDblClick` / `startEdlDrag` / `edlDelete` / `edlDuplicate`）。
- EDL 段点选：原来模板内联 `edlSelected = b.index; selected = null` → 子 `emit('edl-select', b.index)` → 父级 `onEdlSelect(i)` 做同一赋值。
- 标尺交互：`onRulerPointerDown` / `onRulerHover` / `onRulerLeave` 仍父级函数；`rulerTrackRef` 改由子组件 `defineExpose({ rulerTrackEl })`，父级 `computed(() => laneTracksRef.value?.rulerTrackEl ?? null)` —— `seekFromRuler`、热度悬停、播放头跟随读的还是同一块 DOM。
- 父级 `bodyRef`（`.timeline-body`）留在原处；未使用的 `tracksRef` 删除（原来只有声明）。
- 标尺/热度/泳道的 scoped CSS（`.lane`、`.lane-track`、`.wave-layer` z-index:4、`.heat-*`、`.ruler-*`、`.edl-*`、`.block` 等）随层搬进子组件；`.ruler-label` / `.lane-eye` / `.lane-name` 等标签列样式留在父级。

### PolishPreview → PreviewStickerLayer / PreviewTextLayer / PreviewCaptionLayer
- 三块模板原样搬出：`.sticker-layer`（`stickers` / `onStickerError`）、`.text-layer`（`texts` / `subFontFamily` / `textTiltTransform` / `rgbaCss`）、`.captions`（`capLayerStyle` / `capRowsWrapped` / `capStrokeW` / `subStyle` / `textTiltTransform`）。
- 保留原判据依赖的绑定：`v-if="tx.byDom"`、`tx.topPct` / `tx.usesBoxXY` / `tx.xPct` / `tx.yPct`、`tx.outerRing`、`c.ring`、`c.styleAnimName || c.animName`、逐字 `<span>`、`textTiltTransform(...)`。
- 共享 CSS `.cap, .dm, .text-el { font-synthesis:none }` 拆成三条等价声明（`.cap` → caption 子层，`.text-el` → text 子层，`.dm` 留父级）；其余层专属 CSS 随层搬走。
- 贴纸 emoji 字体栈随 `.sticker-emoji` 搬进 `PreviewStickerLayer.vue`，`check-font-inputs` 白名单同步（原 PolishPreview 条目仍在）。

### CoverDesigner → useCoverTitleHtml.js
- 标题 HTML 拼接（`escapeHtml` → `wrapEmojiRuns`（emoji 环，仍用 `stageScale` / `emojiFontId` / `stroke`）→ `highlightTitleLine`）原样，`titleHtml` computed 同一表达式。
- `splitTitleFallback` 由 composable 返回，`loadCoverConfig` 的调用点未变。
- 五个 ref 由调用方传入（仍是同一份响应式状态），不改写盘/安全区/图层栈。

## 锚点更新（不删判据，变异自证原样保留）
- `webui/scripts/check-layout-invariants.mjs`：`timelineEditor` 改为父+`TimelinePropsPanel`+`TimelineLaneTracks` 并集；新增 `readPreview()` 读父+三个 preview 子层（原 5 处 read 换 `readPreview()`）。
- `scripts/check-editor-lane-split.mjs`：`code` 与 `tpl` 都拼上 panel/tracks（各 SFC 取自己的 `<template>` 段）。
- `scripts/check-sticker-picker-flow.mjs`、`check-sticker-picker-layout.mjs`、`check-transition-frames.mjs`、`check-timeline-done.mjs`、`check-heat-curve.mjs`、`check-emotion-track.mjs`：读并集（panel / tracks）。
- `scripts/check-text-layer-not-doubled.mjs`、`check-preview-anim.mjs`、`check-stroke-outward-parity.mjs`、`check-element-pos-parity.mjs`：读并集（3 个 preview 子层）。
- `scripts/check-timeline-done.mjs`：S5 遗留的 `PolishView-*.js` chunk 锚点改到现役 `PolishWorkbench-*.js`（同一判据：dist 里含 TimelineEditor 的 chunk 存在且带「拖拽结束」reason）。
- `scripts/check-font-inputs.mjs`：删掉已删除的 `MediaLibrary.vue` 白名单条目（S5 遗留），登记 `AssetLibrary.vue` 与 `PreviewStickerLayer.vue`（同一 emoji/字体卡片预览栈）。

## 验证（本批跑过的门禁，全部 exit 0）
- `npm --prefix webui run build`（每次拆分后都跑；最后一次 2.45s）
- `webui/scripts/check-layout-invariants.mjs`（含全部变异自证）
- `webui/scripts/check-simplify.mjs`、`check-stage-boundaries.mjs`、`check-cover-stage.mjs`、`check-heat-curve.mjs`、`check-caption-wrap.mjs`、`check-preview-ab.mjs`、`check-stage-backdrop.mjs`、`check-overlay.mjs`、`check-text-tilt.mjs`、`check-handheld.mjs`、`check-grid-parity.mjs`
- `scripts/check-dhampir-wiring.mjs`（108 项）、`check-camera-zoom-parity.mjs`、`check-sticker-anchor.mjs`、`check-editor-lane-split.mjs`（40 项）、`check-sticker-picker-flow.mjs`、`check-sticker-picker-layout.mjs`、`check-transition-frames.mjs`、`check-timeline-done.mjs`、`check-emotion-track.mjs`、`check-anim-*.mjs`、`check-effect-registry.mjs`、`check-element-color.mjs`、`check-39-tiers.mjs`、`check-text-pos-divergence.mjs`、`check-preview-audio.mjs`、`check-sticker-sources.mjs`、`check-text-layer-not-doubled.mjs`、`check-text-style.mjs`、`check-preview-anim.mjs`、`check-stroke-outward-parity.mjs`、`check-element-pos-parity.mjs`、`check-font-inputs.mjs`、`check-noise-parity.mjs`
- `python3 scripts/check_module_map.py`、`python3 scripts/check_module_boundaries.py`（41 模块 / 756 文件 / 0 违规）
- `node scripts/gate.mjs --check-structure`：0 非基线失败
- `node scripts/gate.mjs --changed`（最终）：webui 相关项全 PASS；仅 4 项非基线失败 = `scripts/check-perchar-parity.mjs`（+ --self-test，Dhampir 二进制旧）+ `cargo test -p yekitrim-polish` / `-p yekitrim-server`（本机 cargo 环境）—— 都未触 `crates/`，属 S1–S5 现状。
- `node webui/scripts/check-build-equivalent.mjs`：125 个文件全过；`git diff --check` 无空白问题。

### 已知非本批的环境性红（S1–S5 现状，未改）
- `scripts/check-perchar-parity.mjs`：Dhampir 二进制比源码旧（需重 build Dhampir，不在本仓）。
- `cargo test -p yekitrim-polish` / `-p yekitrim-server`：本机测试环境失败（未触 crates/）。
- `webui/scripts/check-polish-page-loads.mjs`：headless Chrome 无服务 ⇒ SKIP。

## 剩余清单（下一批）
1. **TimelineEditor.vue 仍 3341 行**：可继续抽 `laneBlocks`/`labelFor`/`segGen`/`segEmotion` 块模型（~400 行）→ `timeline/blockModel.js`；`ANIM_KINDS` 等动画模型（~350 行）→ `timeline/animModel.js`；EDL 动作；heat computed；左侧 lane 标签列 → `TimelineLaneLabels.vue`。
2. **PolishPreview.vue 仍 4433 行**：脚本本体未拆（Dhampir 接线 / 音频 / 字幕量宽 / 文本模型）；可抽 `polish/preview/usePreviewAudio.js`、`textModel.js` 等。
3. **CoverDesigner.vue 仍 2337 行**：图层栈（`stack` / `resolveStack` / 拖序，~330 行）→ `useCoverLayers.js`；标题安全区 `fitTitleIntoSafeArea`（~140 行）；`fxStyle` 等特效样式；`coverConfigPayload`。
4. **AssetLibrary.vue 2039 行未拆**：按功能抽 `AssetVideo` / `AssetSticker` / `AssetSfx` / `AssetFont`（共享 `kind` 状态与 load）；注意 `.ml-nav` / `.ml-kindnav` / `<audio>` 唯一实例与 `stopSfx` 纪律。
5. 真浏览器几何/E2E 未跑（无服务/Chrome → SKIP）；本批只做静态门禁 + 构建。
