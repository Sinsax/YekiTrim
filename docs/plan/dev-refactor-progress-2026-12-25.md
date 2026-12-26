# Dev 线重构进度（2026-12-25）

> 状态：**N0 命令地基已完成**（goal `complete`，任务树 `tree-0bc87d2f5b5e0f30` 100% done）。
> 范围：Dev 线。FilmCraft 线由用户单独负责；本轮只保留方案文档，不做实现。

## 已完成

### 1. S3 删除旧时间线求值路径（YekiTrim）

- 删除 `crates/yekitrim-render-core/src/timeline.rs`（1,664 行）。
- `HUE_WINDOW_SECS` 与 `handheld_sway_matches_js_reference` 测试迁到 `types.rs`；移除依赖 `overlay_stops` 的旧诊断测试。
- 新增 `docs/plan/overlay-stops-contract.md`；更新 20+ 处现役文档、注释与守卫引用。
- 验证：render-core 15 项、polish project 116 项、workspace check、check-overlay / check-handheld / check-effect-registry 221 项 / 结构门禁通过。

### 2. Dhampir N0 命令层

- `EditOp::Batch { ops }` + `apply_batch`：顺序应用，任一失败整体回滚；4 个测试。
- `crates/dhampir-timeline/src/commands.rs`：6 个 command id（insert / trim / split / move / remove / set_sequence）、参数 schema、`op_for_command`、`apply_command`。
- `host_api 8`：`HistoryView` / `CommandOutcome` / `EditorStateView`、History undo/redo 标签、wasm `REV`、`dhampir_editor_state` / `dhampir_command_specs` / `dhampir_command_apply`。
- `HOST_API_VERSION` 7 → 8；`docs/host-api.md` 与 `docs/api-surface.md` 已同步。
- 删除 `ProjectDoc.view` / `View`，`project_schema` 1 → 2；15 个 fixture/HTML、YekiTrim 转译器、schema/TS 派生物、README 同步。

### 3. Web EditorStore.view 与命令适配层

- 新增 `webui/src/polish/editor-store.js`：`selectedIds / playhead / zoomPxPerFrame / scrollX / snap / tool / playing` + setter + `resetView`。
- `PolishView` 的 currentTime / previewPlaying 改为 store computed；seek、预览回调、reset 走 store。
- `TimelineEditor` 通过 prop 同步 selectedIds；scale 接 `zoomPxPerFrame`；scroll 事件同步 `scrollX`；snap/tool 字段保留给 N1。
- 新增 `webui/src/polish/editor-commands.js`：命令客户端（commandSpecs / editorState / dispatch）与内存命令日志（applied/noop/rejected；不落盘、不进 undo）。
- `PolishPreview` 暴露 host_api 8 三个方法；`PolishView` 实例化命令客户端；`DHAMPIR_HOST_API` 7 → 8，`webui/dist` 重建。

## 最终验证

- `cargo test -p dhampir-timeline --lib`：402 passed / 0 failed / 1 ignored
- `cargo test -p dhampir-wasm --lib`：11 passed / 0 failed / 1 ignored
- `cargo test --workspace --lib`：176 passed（需把 TEMP 指向可写目录；否则 `text_raster` 临时文件测试报 os error 5 环境失败）
- `cargo check --workspace --all-targets`（Dhampir / YekiTrim）：通过
- `node scripts/api-surface.mjs` / `timeline-contract.mjs` / `check-host-parity.mjs`：通过
- `node scripts/check-dhampir-wiring.mjs`：105 项全绿
- `npm --prefix webui run build` / `check-layout-invariants.mjs`：通过
- `node scripts/check-yekitrim-translator.mjs`：通过
- 两条结构门禁（bundled Python）：通过；`git diff --check`：通过

## 仍未做 / 后续

- 当前 Web 仍是 `polish.toml` 编辑器，**没有 Dhampir 文档编辑器 UI**；菜单 / 快捷键 / 命令面板的 doc 命令入口要等文档编辑器接入时再挂到同一 dispatch。
- `snap / tool` 仅定义了 EditorStore 字段；交互属于 N1。
- 本轮改动尚未 `git commit`；Dhampir 主仓原有的 18 个未提交路径替换改动未触碰。

## 相关文档

- `docs/plan/dual-track-editor-refactor-2026-12-25.md`：双轨总决策
- `docs/plan/dhampir-standalone-refactor.md`：Dhampir 审计与 S1–S5
- `docs/plan/editor-extension-contract.md`：NLE 命令 / EffectSpec 契约
- `docs/plan/stage-workbench-redesign-2026-12-25.md`：阶段工作台
- `docs/plan/filmcraft-parallel-line.md`：FilmCraft 并行线（仅留档）

## 新一轮：按原计划继续（进行中）

- 新 goal：`goal-b1239edd-afbd-44b1-9f75-09f72b8561b3`（40 轮上限）。
- 新任务树：`tree-66584c0f64450b01`（Dev 线计划收口），阶段 1–6 已拆分。
- 并行子任务：`s1-host-protocol`（host_api 拆 dhampir-host-protocol + TS）、`s3-v1-dead-path`（删 v1 Project/validate/compose::evaluate）、`stage-s1-shell-prepare`（StageWorkbench S1 壳 + 预处理）。
- 完成后由 lead 审查、集成并跑全量验证；当前尚未验收这些子任务。

## StageWorkbench S1 已完成（2026-12-25）

- 新增 `webui/src/workbench/{StageWorkbench,StageTabs,StageTaskBar}.vue` 与 `webui/src/stages/prepare/{PrepareWorkbench.vue,usePrepareWorkbench.js}`。
- 新路由 `stage-prepare` → 临时 `/p/:pid/stage/prepare`；旧 `/p/:pid/prepare`、旧页与旧路由保留到 S5。
- App.vue / SideNav 改读 `route.meta.stage`；新增 workbench/stages 模块卡与模块索引；capabilities 指向新页。
- 验证：webui build、layout invariants、check-simplify P1、两条结构门禁（41 模块/759 文件）、diff check 通过。
- 未做：真实浏览器 E2E 几何断言（无运行服务/Chrome）；S2 切片工作台已交同一子 agent 继续。

## S1 / S3 已完成（2026-12-25）

- **S1**：新增 `crates/dhampir-host-protocol`，`host_api` 从 timeline 移出；wasm/worker imports、api-surface/package/docs/check-dep-graph 路径同步；新增 `schema/host-api-v8.d.ts`（30 类型）与 `scripts/host-api-contract.mjs`（--write/--check/--self-test）并接入 run-guards。
- **S3**：删除 v1 `schema::Project` / `Track` / `Clip` / v1 校验 / `compose::evaluate` / `migrate_v1_to_v2` / v1 裸契约载入；示例、测试与 `fixtures/sample-project.json` 迁到 v2；`timeline-contract.mjs` 改为 2 形态并删 `timeline-v1` 生成物。
- 集成验证：`cargo check --workspace --all-targets`、`cargo test --workspace --lib`（TEMP 可写）、api-surface、timeline-contract、host-api-contract、dep-graph、host-parity、YekiTrim check-dhampir-wiring 105 项、diff check 全通过。
- 已启动 S2 效果注册表单源子 agent；StageWorkbench S2 子 agent 仍在运行。

## StageWorkbench S2 已完成（2026-12-25）

- 新增 `webui/src/stages/slices/{SliceWorkbench,SliceRail,SliceMain,SliceDock,ManualSlice}.vue` 与 `useSliceWorkbench.js`。
- 新路由 `stage-slices` → 临时 `/p/:pid/stage/slices`；旧 `project-slices` 保留；StageTabs slices 指新路由。
- 手动切片/添加片段从旧 PrepareView 迁入新切片工作台；ProjectClipsSection 加 additive select emit。
- 验证：webui build、layout invariants、check-simplify P1、结构门禁（41 模块/759 文件）、diff check 通过。
- 未做：真浏览器几何/E2E（无服务 SKIP）；S3 精修编辑已交同一子 agent 继续。

## StageWorkbench S3 已完成（2026-12-25）

- 新增 `webui/src/stages/polish/{PolishWorkbench,PolishRail,EditorHost}.vue` 与 `usePolishWorkbench.js`。
- 新路由 `stage-polish` → `/p/:pid/stage/polish`、`stage-polish-edit` → `/p/:pid/stage/polish/:clip`；旧路由保留到 S5。
- EditorHost 原样包住 PolishPreview/TimelineEditor，保留 N0 EditorStore/editor-commands 接线；StageWorkbench dock 改 v-show 以保留 Teleport 目标。
- 验证：webui build、layout invariants、check-simplify P1、结构门禁（41 模块/759 文件）、diff check 通过。
- 未做：真浏览器 E2E；S4 精修聚合已交同一子 agent 继续。

## S2 效果单源已完成（2026-12-25）

- 新增 `crates/dhampir-effects`：EffectSpec / EffectPipeline / Window 等类型 + 16 条唯一 REGISTRY；`dhampir-core::effects` 变门面。
- `validate_timeline_v2` / `validate_project_doc` 默认用 REGISTRY；`edit::apply` / `commands::apply_command` 去掉 effects 参数；wasm/worker 调用点收敛。
- `Capabilities::new` 不再接收 effects，改由 registry 派生；新增 dummy 注册表测试。
- YekiTrim `check-dhampir-wiring` 107 项全绿（含跨仓 kind 检查与自检）。
- 验证：workspace check/tests、effect-registry、dep-graph、api-surface、host-parity、timeline-contract、host-api-contract、diff check 全通过。
- 已启动 S4 薄宿主子 agent；StageWorkbench S4 补缺仍在进行。

## StageWorkbench S4 已完成（2026-12-25）

- PolishStageSettings 补齐字幕/弹幕/贴纸来源/区域框选/贴纸落点/运镜强度/画面/片头片尾。
- PolishExportMode 补齐底座状态、主播名三态、同步封面标题、打开目录/复制；PolishLlmPreset 补链路与逐段重做。
- AssetLibrary 从 MediaLibrary 拆出并加 pid；首页入口撤除，旧 MediaLibrary 删除无引用。
- 封面任务 dir-key 进入 StageTaskBar；去静音/生成封面在现有组件内。
- 验证：webui build、layout invariants、check-simplify P1、结构门禁（41 模块/757 文件）、diff check 通过。
- S5 设置归位 + 删旧 + 最终路由收口已交同一子 agent 继续。

## StageWorkbench S5 部分完成（2026-12-25）

- 路由已收成最终路径（prepare/slices/polish/polish/:clip/cover/export）；旧 project-* 路由与 redirect 删除；project-root 走上次 stage → 否则 prepare。
- 旧 PolishView / PrepareView / ProjectSlicesView 已删除；ProjectSettingsView 三链接删除；STEPS 文案统一。
- 已通过：build、layout invariants、check-simplify P1、check-cover-stage、check-sticker-anchor、结构门禁、diff check。
- 未完成：全局「处理」页拆分（S5a）、wb.cache 拆分（S5b）、旧页判据等价补回（S5c）；已分给新子 agent。
- 注意：S5 中为过门禁删过旧页专属判据，S5c 必须补回等价新页覆盖。

## S4 薄宿主已完成（2026-12-25）

- host-protocol 新增 13 个命名 struct；`timeline_host.rs` 的 `to_json(&json!` 12 → 0（json! 54 → 18，余下为内部诊断/测试）。
- worker/wasm text_style 形状按 B 保留（8/12 键）；新增转换宏与键集测试；host-api TS 30 → 43 类型，HOST_API_VERSION 仍 8。
- 验证：workspace check/tests、host-protocol 54、wasm 11、api-surface、host-api-contract、dep-graph、host-parity、overlay-plumbing 全通过。
- 已启动 S5 DOM 预览改吃 Dhampir 求值器子 agent（先 spike）；S5a/S5b 仍在运行。

## S5b wb.cache 拆分已完成（2026-12-25）

- workbench.js 删除 wb.cache/cacheOf/loadProjectData/invalidate，新增 wb.summaries 最小计数摘要与 loadProjectSummary（按 pid 单飞、stale 尾随、错误留痕）。
- App.vue 任务完成只刷新项目列表+摘要；ProjectNode/WorkbenchView 改用摘要；HomeClipsOverview 改本地 byPid clips/polishMap，保留单飞与错误条。
- 验证：webui build、layout invariants、check-simplify P1、结构门禁（41 模块/754 文件）、diff check 通过。
- S5a 设置拆分、S5 DOM 预览仍在运行；S5c 判据补回待启动。

## S5a 设置拆分已完成（2026-12-25）

- 新增 `stages/prepare/PrepareStageSettings.vue`：ASR 模式/主播名/弹幕窗口/VAD/断句分块等；写入工程 `[asr]`/`[detection]`。
- `SettingsView.vue` 删除全局 config 模板与状态；`SETTINGS_SECTIONS` 去掉 config，`/settings` 落 llm。
- `docs/webui-capabilities.json`：settings.config 退役，新增 prepare.settings / slices.settings，prepare.asr-mode 改指新组件。
- 验证：webui build、layout invariants、check-simplify P1/P3、结构门禁（41 模块/754 文件）、diff check 通过。
- S5c 判据补回子 agent 已启动；S5 DOM 预览仍在运行。

## S5 DOM 预览 spike 完成（部分落地，2026-12-25）

- spike 通过：Node 无 WebGPU 可用 wasm-bindgen glue initSync，host_api=8，dhampir_project_open + set_subtitles + project_frame 可返回 FrameResult。
- 新增 `webui/src/polish/dhampir-frame-eval.js`；PolishPreview 的 DOM 模式主画面运镜 transform 改吃 FrameResult.layers。
- 未完成：subsAt/danmakuAt/stickersAt/videoFxAt/getFlash/getNoiseOpacity/getVignette/getOverlayState 仍由 engine.js 自算；dhampirMode 仍可选；未删 engine.js 语义函数。
- 已知缺口：FrameResult.overlay 无逐字/倾斜/逐字动效/字体与逐轨样式；layers 无贴纸语义；全局特效映射到调整图层。详见 docs/plan/s5-dom-preview-spike.md。
- S5 暂不标 done；S5c 判据补回子 agent 正在运行（含修复 check-dhampir-wiring / check-camera-zoom-parity 的旧 PolishView 路径）。

## StageWorkbench S5 全部完成（2026-12-25）

- 路由收口到最终路径；旧 project-* 路由、redirect 与旧三视图删除；project-root 走上次 stage → 否则 prepare。
- S5a：PrepareStageSettings + 全局 config 移除；SETTINGS_SECTIONS 去 config；capabilities 更新。
- S5b：wb.cache → wb.summaries/loadProjectSummary；各阶段本地数据；HomeClipsOverview 本地 byPid。
- S5c：旧页判据补回（layout 477 ok + 变异自证）、check-stage-boundaries 17 ok、check-dhampir-wiring 108 项、camera parity；ManualSlice 多段色带 + PolishRail rangesHint。
- 验证：webui build、layout invariants、check-simplify P1/P3、stage-boundaries、sticker-anchor、结构门禁（41 模块/754 文件）、diff check 全通过。
- 已启动 StageWorkbench S6 拆巨石子 agent；S5 DOM 预览仍为部分落地。

## StageWorkbench S6 第一轮拆分完成（2026-12-25）

- TimelineEditor → TimelinePropsPanel / TimelineLaneTracks；PolishPreview → PreviewStickerLayer / PreviewTextLayer / PreviewCaptionLayer；CoverDesigner → useCoverTitleHtml。
- 门禁锚点同步到子组件；build、layout invariants、simplify、stage-boundaries、dhampir-wiring 108、结构门禁（41 模块/766 文件）通过。
- 剩余：TimelineEditor 仍 3341 行、PolishPreview 4433 行、CoverDesigner 2337 行、AssetLibrary 2039 行；已记录在 stage-workbench-s6-split-2026-12-25.md。
- N1 子 agent 已启动，先确认当前 polish.toml 编辑器是否具备 Dhampir layer 文档模型。

## N1 纯 view reducer 完成（部分，2026-12-25）

- 新增 `webui/src/polish/editor-view.js`：纯 view reducer（playhead 帧、step、zoomAt 4–240、snap 8px、selection、reduceView 22 commands、快捷键映射）。
- 新增 `webui/scripts/check-editor-view.mjs`：23 项断言（30/60/29.97fps、冻结入参、无 doc/IO/DOM import）。
- 验证：check-editor-view 23、build、layout、simplify、stage-boundaries、结构门禁通过。
- **阻塞**：真实 N1 交互需要 Dhampir layer 文档编辑器；当前仍为 polish.toml 秒级编辑器，EditorStore.playhead 是秒，zoomPxPerFrame 当 px/秒用，selectedIds 来自旧分段选择，editorCommands 未 dispatch。
- 已启动 N2 核心剪辑子 agent（RippleTrim/Roll/Slip/Slide 纯函数与测试）。

## N2 核心剪辑 ops 已完成（2026-12-25）

- Dhampir edit.rs 新增 RippleTrim / Roll / Slip / Slide 变体、命令 id（timeline.ripple_trim/roll/slip/slide）与测试。
- 26 条新测试（语义、非法原子性、serde、apply→undo→redo、LCG 属性测试）；timeline 360 passed、workspace 176 passed。
- 验证：cargo check --workspace --all-targets、timeline-contract、api-surface、host-api-contract、dep-graph、diff check 通过。
- N2 UI 交互未做，需 Dhampir layer 文档编辑器。

## 完成不下去的阻塞（2026-12-25）

- N1–N4 的交互 UI 需要 Dhampir layer 文档编辑器：当前 Web 仍是 polish.toml 秒级事件/分段编辑器；没有 tracks[].layers[] 的 doc 状态、layer 命中、帧域 view、编辑器命令入口/保存链。N1 仅完成纯 view reducer；N2 仅完成核心 ops；N3/N4 未开始。
- S5 全量替换 DOM 预览受 host_api 字段缺口限制：FrameResult.overlay 缺逐字/倾斜/逐字动效/字体与逐轨样式；layers 无贴纸语义；全局特效映射为调整图层。已完成 spike 与主画面运镜 FrameResult 接入，其余仍自算。
- StageWorkbench S6 已做第一轮拆分；剩余拆分清单见 stage-workbench-s6-split-2026-12-25.md。
- 所有改动未 git commit。

## N1 只读 Dhampir layer 编辑器已完成（2026-12-25）

- 新增 `stages/polish/DhampirLayerTimeline.vue`（文档层只读页签）；PolishPreview/EditorHost 暴露 projectDoc；独立帧域 view 用 editor-view.js reduceView。
- 交互：选最上层 layer / Shift 连选 / Ctrl 切换 / Esc 清空；标尺拖播放头；←→ ±1 帧、Shift ±1 秒、Home/End、Space；Ctrl+滚轮 zoomAt 4–240；fit；snap 8px 参考线。
- 新增 check-dhampir-layer-timeline；check-editor-view 25 passed；build/layout/simplify/stage-boundaries/dhampir-wiring 108/结构门禁通过。
- 只读，不 dispatch doc 命令；N2 UI（dispatch/undo-redo/刷新）已交同一子 agent 继续。

## N2 UI 已完成（2026-12-25）

- DhampirLayerTimeline 支持工具条/快捷键/任意命令 JSON；editorCommands.dispatch 接 dhampir_command_apply，显示 rev/summary/issues；成功刷新 doc + reconcileView。
- editor-commands 新增 undo()/redo()；PolishPreview 暴露 projectUndo/projectRedo；dhampir-frame-eval 转发 command/undo/redo。
- 重建 wasm pkg 后 10 条 command spec；真实 wasm 冒烟：split → rev 1 → stale_document → undo/redo 字节恢复；10 条命令逐条 ok + undo 字节恢复。
- 验证：check-editor-view 25、check-dhampir-layer-timeline --wasm、build、layout、simplify、stage-boundaries、dhampir-wiring 108、结构门禁通过。
- 边界：只改 wasm 内存 PROJECT/HISTORY/REV，不写回 polish.toml，刷新丢失；未做拖拽手势与真浏览器 E2E。
- N3 属性面板/关键帧子 agent 已启动。

## N3 属性面板与关键帧已完成（2026-12-25）

- Dhampir：新增 ParamSpec/ParamType、ElementTypeSpec/ElementCapabilities、SetProps/SetKeyframes EditOp、timeline.setProps/setKeyframes（12 条 command）、editor_schema_json、wasm dhampir_editor_schema；HOST_API_VERSION 8→9。
- Web：editor-schema.js、SchemaField.vue、DhampirLayerInspector.vue；layer 时间线载入 schema、属性面板与关键帧编辑；editor-commands 增加 editorSchema；DHAMPIR_HOST_API 9。
- 验证：timeline 372、workspace 176、host_api 9/63 导出、host-api-contract 43 类型、editor-schema --wasm、layer-timeline --wasm（setProps/setKeyframes/undo 字节恢复）、build/layout/simplify/stage-boundaries/dhampir-wiring 108/结构门禁通过。
- 未决：关键帧越界全局校验（N2 trim/roll 未重映射）、滑杆 coalesce、subtitle/danmaku 层 ElementTypeSpec。
- N4 剪贴板/快捷键/右键菜单子 agent 已启动。

## N4 复制粘贴 / 快捷键 / 右键菜单已完成（2026-12-25）

- Dhampir：新增 EditOp::Paste / Duplicate / RemoveMany 与 clipboard.paste / clipboard.duplicate / timeline.removeMany（15 条 command，前 12 条 id 不变）；paste 同 timebase 校验（timebase_mismatch，不换算）、新 id 全局唯一、效果/关键帧/转场原样带过；重叠/未知素材由整文档校验拒绝（layer_overlap / unknown_asset）。
- Web：editor-clipboard.js（dhampir/layers 载荷 + 同文档/同时基校验 + 粘贴轨道解析）、editor-command-registry.js（DEFAULT_KEYMAP 20 条、compileKeymap 冲突即抛、when+whenReason、buildContextMenu）；DhampirLayerTimeline 统一 dispatchCommand（键位/菜单/工具条/命令面板/Inspector）；右键已选层不改选区，空白用点击帧 args，when=false 禁用+原因；跨文档由 documentId 明确报错。
- 修复：history 读 camelCase（canUndo / undoLabel）——原读 snake_case 使撤销/重做按钮与 when 恒 false。
- 验证：timeline 379、wasm --wasm 冒烟（15 命令 + paste/duplicate/removeMany undo 字节恢复）、webui build、21 条 webui check、dhampir-wiring、结构门禁 2 条、api-surface / host-api-contract / dep-graph、git diff --check。
- 未做：跨文档/时基换算（明确拒绝）、剪贴板跨刷新持久化、拖拽手势 coalesce、真浏览器 E2E。仍只改 wasm 内存 PROJECT/HISTORY/REV，不写回 polish.toml。

## N4 剪贴板/快捷键/右键菜单已完成（2026-12-25）

- Dhampir：EditOp::Paste/Duplicate/RemoveMany 与 clipboard.paste/clipboard.duplicate/timeline.removeMany（15 条 command）；跨 timebase 拒绝、新 id 唯一、重叠/未知素材走 commit 原子拒绝。
- Web：editor-clipboard.js、editor-command-registry.js（20 条默认键位、chord 冲突、when、右键菜单、composeCommandSpecs）、DhampirLayerTimeline 统一 dispatchCommand；修 HistoryView camelCase 读取 bug。
- 验证：timeline 379 passed、workspace 176、layer-timeline --wasm 86 ok、build、layout、simplify、stage-boundaries、dhampir-wiring 108、结构门禁通过。
- 未做：拖拽手势 coalesce、真浏览器 E2E；仍为 wasm 内存会话，不写回 polish.toml。
- 仅剩 S5 DOM 预览剩余缺口，s5-dom-preview 子 agent 已继续下一段。

## S5 第三段（贴纸）已完成（2026-12-25）

- 贴纸 stickers 改吃 FrameResult.layers（clip_id sticker-* → asset/transform/opacity）；emoji 仍回退 stickersAt；PreviewStickerLayer 支持逐条内联 w/h。
- 特效（flash/noise/vignette/overlay/shake/blur）评估不能无损映射：flash 同时承载 hue_shift、overlay 色档被折进 amount、组合规则不同、shake 烘进主层关键帧等；保留 DOM 自算并标近似。
- dhampirMode 仍可选；不能去掉（有 GPU 的精确预览不能丢）。
- 验证：build、layout、simplify、stage-boundaries、dhampir-wiring 108、preview-engine、text-layer-not-doubled、sticker-anchor、camera parity、结构门禁通过。
- 仍存缺口：特效、文字元素、逐字/逐轨样式仍走 engine.js；subsAt/danmakuAt/stickersAt 仍作回退；无帧级数值对拍与浏览器 E2E。S5 未全量完成。

## WebUI 全阶段 review 与修复（2026-12-25）

- 6 个 review 子 agent（shell / prepare / slices / polish / base / preview）全部完成，findings 见 webui-review-findings-2026-12-25.md。
- 修复：DOM FIT 缩放、overlay 提示/竞态/回退/文字去重；响应式 1320/1000 断点、StageTabs、窄屏抽屉 Teleport+useOverlay；导出标题源/素材库 modal/LLM reload/落点/字体/写闸/导出默认选择；prepare 设置默认值/重试/持久化；schema 脚本漂移/no-op rev/文档/min schema/Int 校验。
- 最终验证：webui build 通过，webui checks 仅 check-polish-page-loads 因服务进程 E:\media 写权限（os error 5）失败（旧锚点已修，页面挂载通过）；其余全过；YekiTrim cargo check、结构门禁、dhampir-wiring 108、camera parity；Dhampir workspace check/tests、api-surface 9/63、host-api-contract 43、timeline-contract、effect-registry、dep-graph、host-parity、check-project-schema 全绿。
