# N3 — schema 属性面板与关键帧（2026-12-25）

> 范围：Dev 线 N3。状态：已实现 / 待 lead 复核。未提交 git；未回退 S1–S6 / N0–N2 的改动。
> 上游契约：[editor-extension-contract.md](editor-extension-contract.md) §4 / N3。

## 做了什么

### Dhampir（F:/Sinsa/Code/Dhampir）

- **`ParamSpec`（`dhampir-effects/src/lib.rs`）**：`id / label / ty / min / max / default / step /
  group / animatable / unit`。`ParamType` 首批只启用 `Float` / `Int`（其余变体预留）。
  `min`/`max` 是 `Option<f32>`（audio `gain` 的 `max = None`，与既有「gain 不设上界」同口径）。
  `EffectSpec` 新增 `title` / `menu_group`；16 条注册表全部迁到 `ParamSpec`；
  `seed`（noise/shake）与 `shape`（overlay）标 `animatable=false`，其余数值参数可动画。
  测试钉：id 唯一 / label / group / step>0 / default 在范围 / animatable 只对数值型。
- **`ElementTypeSpec`（新 `dhampir-timeline/src/element.rs`）**：video / image / audio / adjustment 四种，
  `props` 与 `EffectSpec.params` 共用 `ParamSpec`；`ElementCapabilities` 一并导出。
  `element_kind(layer, doc)` 是纯函数（有 source → asset.kind；无 source 有 effects → adjustment；
  subtitle / 占位 → None）。
- **`EditOp::SetProps { layer, path, value }`**：path = `ElementTypeSpec.props` 的 id
  （`opacity / x / y / scale / rotation / corner_radius / gain`）或 `effect.<i>.<param>`。
  未知 path → `unknown_prop_path`；越界 / 非有限 → `prop_out_of_range`；未知层 → `unknown_layer`。
  失败时 doc 一个字节都不动。
- **`EditOp::SetKeyframes { layer, target, keyframes }`**：整条替换某 target 的曲线（空列表 = 删除）；
  frame 是**相对层内帧**（0..duration）；拒绝 `keyframe_out_of_clip` / `duplicate_keyframe_frame` /
  `keyframe_value_out_of_range` / `keyframe_target_not_animatable` / `unknown_keyframe_target`；
  只替换该 target，其它 target 的键保留；easing 仍由既有 `unknown_easing` 校验。
- **命令**：追加 `timeline.setProps` / `timeline.setKeyframes`（id 用契约原文 camelCase）。
  原 10 条 id 与顺序不动 → `command_specs()` 共 12 条。
- **wasm 导出**：`dhampir_editor_schema()` → `{ version, elements, effects }`（含全部 ParamSpec 字段）；
  `HOST_API_VERSION` 8 → 9（导出面变化），`docs/host-api.md` Version/导出名单、
  `docs/api-surface.md`、`schema/host-api-v9.d.ts` 同步；`www/pkg` 已用 wasm-pack 重建。
- **测试**：`edit.rs` / `commands.rs` 新增 10 条 `n3_` 测试：SetProps 合法写入 + undo→redo 逐字节、
  越界 / 未知 path / NaN / unknown layer 拒绝且 doc 不变、audio gain 不设上界、
  SetKeyframes 新增改删 + 多 target 保留 + effect.<i>.<param> 曲线 + undo roundtrip、
  拒绝越界帧 / 重复帧 / 不可动画 target、JSON 形状、command 映射、editor schema 形状；
  并加 `curve::channel_from` 求值 golden（端点 + ease_in_out 中间帧）；
  effect 参数缺省时 SetKeyframes 先物化 `ParamSpec.default`（避免 `keyframe_effect_param` 误拒）。

### YekiTrim（webui）

- **`webui/src/polish/editor-schema.js`**（新，纯函数）：`normalizeEditorSchema`、`elementKindOf`、
  `buildElementGroups` / `buildEffectGroups`（按 ParamSpec.group 分组）、`fieldValueAt`、
  `localFrameAt`、`keyframesForTarget`、`withKeyframe` / `withoutFrames` / `setKeyframesArgs`。
  无 Vue / DOM / IO；无按特效 kind 的分支。
- **`webui/src/workbench/SchemaField.vue`**（新，唯一控件渲染器）：按 `ParamSpec.type` 出数字框 +
  （min/max 都有时）滑杆，`min/max/step/unit` 直接用 ParamSpec；滑杆拖动只改本地 draft，
  `change`（松手）才 emit → 一次 dispatch = 一步 undo。越界不夹，交 Dhampir 拒绝。
- **`webui/src/stages/polish/DhampirLayerInspector.vue`**（新）：选中层 → ElementTypeSpec.props +
  每个 effect 的 EffectSpec.params 生成控件（label/range/step/group）；animatable 数值参数旁菱形：
  ◆ = 播放头（层内帧）已有键，点击删；◇ = 点击在播放头新增（值 = 当前字段值）。
  关键帧区：改帧 / 改值 / 改缓动（datalist 提示五种 + 可填 CSS 串）/ 单删 / 勾选多选后批量删。
  只 emit `timeline.setProps` / `timeline.setKeyframes` → 父级复用 `runCommand` → wasm 校验 / rev / undo。
- **接线**：`DhampirLayerTimeline.vue` 载入 `editorCommands.editorSchema()` → `normalizeEditorSchema`；
  把 doc / selectedIds / playhead / schema / busy 传入 Inspector，`@dispatch` → `runCommand`。
  `editor-commands.js` 增 `editorSchema()`；`dhampir-frame-eval.js`（DOM 腿）与 `PolishPreview.vue`
  （defineExpose）转发 `dhampir_editor_schema`。
- **host_api 常量**：`PolishPreview.vue` 的 `DHAMPIR_HOST_API` 8→9；
  `crates/yekitrim-polish/src/render/dhampir.rs` `MIN_HOST_API` 6→9；`crates/xtask` `MIN_DHAMPIR_HOST_API` 6→9
  （含相关测试样例值）。
- **守卫**：新增 `webui/scripts/check-editor-schema.mjs`（纯函数 / smoke 特效 / grep 无 per-kind 表单 /
  SFC 编译 / 接线 / `--wasm` 全 ParamSpec 覆盖）；`check-dhampir-layer-timeline.mjs` 的 `--wasm`
  改为 host_api 9 / 12 命令，并加 5 条 N3 wasm 断言（越界、未知 path、越界帧拒绝、成功 rev、undo 字节恢复）。
- `webui/dist` 已重建（`npm --prefix webui run build`，src 指纹 30c0417585c2c82e）。

## 验收对照

| 契约 | 落点 |
|---|---|
| 属性面板按 ParamSpec 生成，无 per-kind Vue 表单 | Inspector + SchemaField + editor-schema；check-editor-schema grep 守卫 |
| 每个 ParamSpec 都有控件、范围 / step 正确 | `check-editor-schema --wasm`：16/16 特效参数、4/4 元素属性生成字段 |
| 越界 / 未知 path 由宿主拒绝 | wasm：`prop_out_of_range` / `unknown_prop_path`，doc 字节不变 |
| 只加一个 EffectSpec 的 smoke 特效无需改 Vue | `check-editor-schema` 的 smoke_glow 用例（自动出字段 + animatable） |
| 只有 animatable 数值参数出菱形 | Rust 测试 + schema 断言 + Inspector `v-if="field.spec.animatable"` |
| 播放头新增（取当前值）、改值/时间/缓动、删除、多选 | Inspector：toggleKeyAtPlayhead / editFrame / editValue / editEasing / deleteKey / deleteSelected |
| frame 相对层内帧 | `localFrameAt`；SetKeyframes 层内越界 → `keyframe_out_of_clip` |
| 走 timeline.setKeyframes 与 Dhampir 校验 | 命令 + EditOp + wasm 测试 |
| undo roundtrip + golden | wasm undo 字节恢复；`curve::channel_from` 值断言 |

## 偏差 / 未做

- **`Effect.params` 值类型未升 `ParamValue`**：仍是 `BTreeMap<String, f32>`，首批只启用数值型
  （契约 §4.1 允许）。`ParamType` 的 Bool/Enum/Color/AssetRef/Text 只是预留；`ParamSpec` 还没有
  `options` 字段（等 Enum 启用再加）。
- **全局 `keyframe_out_of_clip` 校验没加**：试过加到 `validate_project_doc`，结果 N2 的 trim / roll /
  slide 在 sample-project 上被拒（c 层 29 帧的键 trim 到 25 帧）。这是契约 §6 未决 3（N2 操作对
  关键帧的重映射）的既有缺口，N3 不擅改 N2 语义：目前只在 `SetKeyframes` 内拒绝层内越界。
- **coalesce**：wasm 的 History 没有 `push_coalescing` 接线；滑杆在 change（松手）才 dispatch，
  因此一次手势一步 undo，但没有 `coalesceKey` 把多次 dispatch 合并。
- **「取当前值」= 字段静态值**（控件显示值），没有在 JS 重写 easing 曲线求值（避免第二份求值器）。
- 没有 golden **像素** digest：用 `curve::channel_from` 的期望值断言代替（端点 + ease_in_out 中间帧）。
- subtitle / danmaku 层没有 ElementTypeSpec（首批只有 video/image/audio/adjustment）；
  enabled / blend 等非数值属性没进 props。
- 没有真浏览器 E2E（无运行服务）；SSR 冒烟覆盖了「无 schema 时 Inspector 不炸」。
- `schema/host-api-v8.d.ts` 保留（N0 留下的旧版），新增 v9；未删旧文件。

## 验证

- Dhampir：`cargo check --workspace --all-targets`；`cargo test -p dhampir-timeline --lib` 372 passed / 1 ignored；
  `-p dhampir-effects --lib` 13；`-p dhampir-host-protocol --lib` 54；`cargo test --workspace --lib` 176 passed
  （TEMP 指向可写目录，否则 dhampir-worker 的 text_raster 临时文件测试是既有环境失败）。
- Dhampir 守卫：api-surface / host-api-contract / timeline-contract / check-effect-registry /
  check-host-parity / check-dep-graph 全过。
- YekiTrim：`cargo check --workspace --all-targets`；`npm --prefix webui run build`；
  `check-editor-schema.mjs --wasm`；`check-dhampir-layer-timeline.mjs`（默认 / --ssr / --wasm）；
  check-editor-view 25；check-dhampir-wiring 108；check-layout-invariants；check-simplify P1；
  check-stage-boundaries；两条结构门禁（捆绑 Python：41 模块 / 766 文件 / 0 违规）；两仓 git diff --check。
