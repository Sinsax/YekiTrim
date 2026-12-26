# webui/src/stages — 阶段工作台页面（S1–S3：prepare / slices / polish）

> 范围：`webui/src/stages/**` ｜ 上游：`webui/src/router.js` ｜ 验证：`npm --prefix webui run build`

## 职责

阶段工作台的页面级代码。S1 有 `stages/prepare/`；S2 加 `stages/slices/`；S3 加 `stages/polish/`。
阶段之间**只经路由跳转 + 共享服务通信**，不互相 import 视图 / composable / store。

## 入口

- `prepare/PrepareWorkbench.vue`：预处理工作台（S5 已删旧页；路由 `/p/:pid/prepare`）。
- `prepare/usePrepareWorkbench.js`：状态与动作（load / 字幕自动保存 / ASR 槽 / 主按钮状态机 / 任务订阅）。
- S1 路由：`stage-prepare` → `/p/:pid/prepare`（S5 已收成计划路径）。
- S2：`stages/slices/` = `SliceWorkbench` + `SliceRail`（未切事件池）+ `SliceMain`（卡片墙 + 手动切片）+ `SliceDock`（事件属性 + cutting）+ `ManualSlice` + `useSliceWorkbench`；
  路由 `stage-slices` → `/p/:pid/stage/slices`（**临时路径**，S5 收成 `/p/:pid/slices`）。
  手动切片 / 添加片段从 Prepare 搬来；`ProjectClipsSection` 复用，另加 additive `select` emit。

## 边界

- 阶段目录互不 import；不 import `views/*`（旧页已删）。
- 不新建任务源（`useJobs` + `api/jobs.js` 的 scope key）。
- 读失败不写盘（`writeBlocked` 闸门保留）；404 = 空态；任务完成静默刷新；`onUnmounted` 退订 `onJobDone` / `watchJob`。
- 预处理工作台不搬手动切片（S2 归切片工作台）。
- S3：`stages/polish/` = `PolishWorkbench` + `PolishRail`（ClipRail）+ `EditorHost`（原样包 PolishPreview / TimelineEditor）+ `usePolishWorkbench`；
  路由 `stage-polish` → `/p/:pid/stage/polish`（未选片段空态）、`stage-polish-edit` → `/p/:pid/stage/polish/:clip`（**临时路径**，S5 收成计划路径）。
  属性 dock = `#polish-props-dock` 空容器（TimelineEditor 的 props-target；StageWorkbench dock 用 v-show 保它常驻）；N0 的 editorStore / editor-commands 接线保留。
- S4 精修聚合：`AssetDock`（MediaLibrary modal 接素材库）、`PolishStageSettings`（项目设置 / 画面尺寸 / 片头片尾 三页签核心项）、`PolishLlmPreset`、`PolishCoverMode`（CoverDesigner）、`PolishExportMode`（渲染入口 + 产物 + 发布标题）；
  路由 `stage-polish-cover` / `stage-polish-export` → `/p/:pid/stage/polish/:clip/{cover,export}`（**临时**）；PolishWorkbench 用 v-show 切三模式（不卸载 EditorHost → canvas 不重挂）；dock 三页签 [属性][阶段设置][LLM 预设] 也用 v-show。
- S5a 设置归位：预处理 dock 的 `PrepareStageSettings.vue`（ASR 模式 / 转写 / 检测参数，写本工程 yekitrim.toml）；
  切片 dock 的 cutting 设置保留（`slices.settings`）；全局设置去掉 `config` 子页，只留 llm / integrations / system。
- 改动只允许落在本目录。

## 验证

```bash
npm --prefix webui run build
```
