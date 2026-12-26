# webui/src/stages — 阶段工作台页面（prepare / slices / polish）

> 范围：`webui/src/stages/**` ｜ 上游：`webui/src/router.js` ｜ 验证：`npm --prefix webui run build`

## 职责

阶段工作台的页面级代码：预处理（`prepare/`）、切片（`slices/`）、精修（`polish/`）。
阶段之间**只经路由跳转 + 共享服务通信**，不互相 import 视图 / composable / store，也不 import `views/*`。

## 入口

### prepare（路由 `stage-prepare` → `/p/:pid/prepare`）
- `PrepareWorkbench.vue`：**主列（处理进度步骤胶囊 + 主按钮同行说明 + 源素材播放器卡 + 字幕轨道卡）+ 右 340px sticky 阶段设置 dock**（`PrepareStageSettings` + `<details class="prep-details">` 素材清单与单级运行/重新检测高级项，≤1240px 收成单列）。
  `data-cap="prepare.stage-select"` 在步骤胶囊容器上；`data-cap="prepare.materials"` 在 `<summary>`；`prepare.run-step`（`advancedOnly`）留在 `<details>` 内。
- `usePrepareWorkbench.js`：状态与动作（load / 字幕自动保存 / ASR 槽 / 主按钮状态机 / 任务订阅）。

### slices（路由 `stage-slices` → `/p/:pid/slices`）
- `SliceWorkbench.vue`：`StageWorkbench` 默认槽里放 `SliceMain` + `#taskbar` `StageTaskBar`；**剪出设置走 `AppModal`**（`showCutting`）包 `SliceDock`。不再引用 `SliceRail`（已删除），也不再使用外层左/右栏。
- `SliceMain.vue`：顶行 `一键剪出全部（N）`（`data-cap="slices.cut-all"`）+ **首屏可见** `手动切片` 按钮（`data-cap="prepare.manual-slice"`，`advancedOnly: false`）+ `剪出设置` 按钮（emit `open-cutting`）+ `更多` `<details>`（`slices.redetect` 去预处理重检测）。下面 `NextStepBar`（`slices.go-polish`）+ `ProjectClipsSection` 卡片墙 + 常挂的 `<ManualSlice ref="manualRef">` 弹窗。
- `SliceDock.vue`：只做 `cutting` 剪出参数表单（`data-cap="slices.settings"`，props `cutting*`、emit `save-cutting`），不再放事件/片段属性表单。
- `ManualSlice.vue`：手动切片**单弹窗**（`AppModal` 根，`defineExpose({ openAdd, togglePlay })`）；高级事件字段折叠在内部 `<details class="ms-extra">`；重叠提示、入出点标记、一键合成判据保留。

### polish（`stage-polish` `/p/:pid/polish`、`stage-polish-edit` `/p/:pid/polish/:clip`、`stage-polish-cover` `.../cover`、`stage-polish-export` `.../export`）
- `PolishWorkbench.vue`：紧凑 `.polish-bar`（上一个/下一个 + 标题只出现一次 + `编辑/封面/导出与产物` 页签 + 窄屏 `属性 / 设置` 按钮 + `素材库` 按钮）；**横向 `PolishRail` 片段条在三个模式常显**。
- 布局：`.polish-body`（`.with-aside` 时 `grid-template-columns: minmax(0, 1fr) 336px`）里左列 `v-show` 切 `EditorHost` / `PolishCoverMode` / `PolishExportMode`（不卸载），右 `<aside id="polish-aside-panel">` 只在编辑态显示。
  - **右栏 DOM 位置固定，不用 Teleport**：宽屏 `position: sticky`，≤1200px（`NARROW_Q`）用纯 CSS `.polish-aside.is-drawer`（`position: fixed; top: 58px` + 遮罩，`useOverlay` 焦点/Esc/滚动锁），选中块自动 `dockTab='props'` 并在窄屏开抽屉；「在宿主中编辑轨道」切 `settings` 页签并清 `laneOpen`（`TimelinePropsPanel` 在 `laneOpen` 非空时不渲染属性面板）。
  - dock 三页签 `props`（属性）/ `settings`（画面与轨道）/ `llm`（LLM 预设）一律 `v-show`，`#polish-props-dock` 空容器常驻；`<PolishRail/>` 标签名与行状态文案由 `check-layout-invariants` 锁死。
- `PolishRail.vue`：横向可滚片段条（`overflow-x: auto`），当前片段自动滚入视野；每行状态 chip 文案用 `r.state` / `r.chip` 原判定。
- `EditorHost.vue`：原样包 `PolishPreview` + `TimelineEditor`；文档层实验编辑器由 `localStorage['yekitrim.experimental.docEditor'] === '1'` 开启（默认关，`.tl-view-tabs` 整行 `v-if` 不渲染），透传 `rawCommandEnabled` 给 `DhampirLayerTimeline`（该文件禁碰 localStorage）；不挂 `:key` / `previewKey`（`check-dhampir-wiring` 锁）。
- `AssetDock.vue`：纯 `AppModal` 包 `AssetLibrary`（不再有外层卡片壳，也不常驻右栏），`expose open(kind)` 由顶栏「素材库」或预览工具栏触发。
- 其余：`AssetLibrary.vue`（素材库 4 页签）、`PolishCoverMode` / `PolishExportMode` / `PolishLlmPreset` / `PolishStageSettings` 各职责不变；`usePolishWorkbench.js` 管理加载与路由参数。

## 边界

- 阶段目录互不 import；不新建任务源（`useJobs` + `api/jobs.js` scope key）；读失败不写盘；404 = 空态；任务完成 `load({silent:true})`；`onUnmounted` 退订。
- 前端布局类改动必须做几何断言：实机脚本 `webui/scripts/check-slice-geometry.mjs`、`check-polish-geometry.mjs`、`check-polish-page-loads.mjs`。
- 改动只允许落在本目录（跨目录先读对方卡并在提交说明里写理由）。

## 验证

```bash
npm --prefix webui run build
```
