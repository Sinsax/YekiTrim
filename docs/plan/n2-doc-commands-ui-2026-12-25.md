# N2 UI — Dhampir 文档层命令编辑（2026-12-25）

> 范围：Dev 线 N2 UI 的最小切片（不是完整 N2 拖拽交互）。状态：已实现 / 待 lead 复核。

## 做了什么

- `webui/src/stages/polish/DhampirLayerTimeline.vue` 从只读变成可编辑：
  - 工具条按钮：切分、左修/右修、移到播放头、删除、波纹删除、波纹左修/右修、卷动、滑移 ±、滑动 ±；
  - `by` 帧数输入；快捷键 `S` 切分、`Delete` 删除、`Shift+Delete` 波纹删除、`Mod+Z` 撤销、`Mod+Shift+Z` 重做；
  - `高级：任意命令 JSON`（从 `commandSpecs` 选 10 条之一，填 args 后执行）；
  - 显示 `rev`、undo/redo 可用态与标签、最近一次 `commandId` / ok / summary / rev / issues。
- 走现有 `editorCommands.dispatch(commandId, args, { source })`：
  - client 自己从 `editorState().rev` 取 baseRev → wasm `dhampir_command_apply`（rev 校验/原子性/历史都在 wasm，不绕过）；
  - 成功后 `refreshDoc(true)`（`dhampir_project_doc`）+ `reconcileView`（剔除失效选区、clamp playhead）；
  - 失败只显示 issues，不刷新 doc。
- `editor-commands.js`：新增 `undo()` / `redo()`（host `projectUndo` / `projectRedo`），并记 `history.undo` / `history.redo` 日志。
- `PolishPreview.vue`：暴露 `projectUndo` / `projectRedo`；`commandSpecs / editorState / commandApply` 增加 DOM 求值腿（`domFrameEval`）回落。
- `dhampir-frame-eval.js`：转发 `commandSpecs / editorState / commandApply / undo / redo`，命令后清帧缓存。
- 透传：`usePolishWorkbench.editorCommands` → `PolishWorkbench` → `EditorHost` → `DhampirLayerTimeline`（同一个实例）。

## ⚠️ 持久化边界

文档编辑只改 **wasm 内存 PROJECT**（HISTORY / REV 也是内存）：**不写回 polish.toml / 工程文件**，
刷新页面、重开工程或重新 `dhampir_project_open` 即丢。没有持久化后端；UI 上已写明
“只改内存 PROJECT（不落盘）”。这轮没有新增磁盘写接口。

## wasm 重建（必须）

改前 `crates/dhampir-wasm/www/pkg` 是 03:52 的旧构建，`dhampir_command_specs()` 只有 6 条；
N2 的 4 条（ripple_trim / roll / slip / slide）不在 wasm 里。已按 Dhampir 文档命令重建：

`wasm-pack build crates/dhampir-wasm --target web --out-dir www/pkg --dev`（Dhampir 仓，gitignored 产物）。

重建后 `dhampir_command_specs()` = 10 条；真实 wasm 冒烟：split → rev 1 → stale_document 拒绝 →
undo 字节恢复 → redo 字节恢复；10 条命令逐条 ok + undo 字节恢复（10/10）。

## 验证

- `node webui/scripts/check-editor-view.mjs`：25 passed。
- `node webui/scripts/check-dhampir-layer-timeline.mjs`（默认）：静态/绑定 + N2 判据全过。
- `node webui/scripts/check-dhampir-layer-timeline.mjs --wasm`：真实 wasm 命令/历史/undo/redo 全过。
- `node webui/scripts/check-dhampir-layer-timeline.mjs --ssr`：带 doc SSR 渲染全过。
- `npm --prefix webui run build`：通过（指纹 fda95d288b1d2801）。
- layout-invariants / check-simplify(P1) / stage-boundaries / build-equivalent(127) /
  dhampir-wiring(108) / sticker-anchor / preview-audio / 结构门禁 / git diff --check：全过。

## 未做 / 后续

- 没有拖拽移动/边缘 trim 的指针手势（只有按钮/快捷键/JSON）；完整 N2 交互仍待做。
- 没有持久化（见上）；命令日志只在 `createEditorCommandClient({log})` 被传时记录，
  `usePolishWorkbench` 目前未接 `createCommandLog`（UI 已直接显示 last outcome）。
- 编辑后预览是否即时重绘未做浏览器 E2E；DOM 腿已清缓存并 bump rev，Dhampir 引擎腿依赖 wasm 帧缓存失效。
- 未提交 git。
