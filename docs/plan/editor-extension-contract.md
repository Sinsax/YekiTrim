# Dev 线 NLE 交互与扩展契约
> 日期：2026-12-25 ｜ 状态：设计稿（Phase 0，未实施） ｜ 负责人：nle-contract-2（task-4）
> 上游：[双轨编辑器重构总决策](dual-track-editor-refactor-2026-12-25.md)；接口相邻：[阶段工作台 WebUI 重构设计](stage-workbench-redesign-2026-12-25.md) §6.3（EditorHost 位置与外壳，本文不重复）。范围：NLE 命令模型、交互分期、扩展注册表、EditorHost/EditorStore 接口、验证。不改代码，不定义布局与 crate 拆分。Dhampir 路径相对 `F:/Sinsa/Code/Dhampir`。

## 0. 结论摘要

1. **一个命令层**：`CommandSpec` 注册表 + `dispatch(commandId, args, source)`；文档命令落 Dhampir `EditOp`（多条用原子 `Batch`），撤销/重做只调 Dhampir `History`，Web 不存快照、不做第二套历史。
2. **文档与视图硬拆**：`selection`、播放头、缩放、吸附、滚动、工具、播放态只进 `EditorStore.view`；不进 `ProjectDoc`、不进 undo、不涨 `rev`。现在 `ProjectDoc.view`（`project.rs:257`）必须移出。
3. **行为先有纯函数**：`roll` / `slip` / `slide` / ripple trim / 属性 / 关键帧 / 粘贴都先在 Dhampir `edit.rs` 有 `EditOp` + 校验；UI 只发命令。交互按 N0–N4 五期，每期有可测验收。
4. **扩展是数据**：`EffectSpec` 的参数表升级为 `ParamSpec`（label/type/range/default/step/group/animatable）；`EffectPipeline` 保持封闭。新增落在既有管线的特效最多改 3 处；TS 类型与属性面板由同一 schema 生成。
5. **守卫必须能红**：schema contract、golden frame、undo roundtrip、host_api 版本、扩展 smoke 五类；生成物 diff、逐字节 roundtrip、版本断言任一不过就不合入。

## 1. 现状证据与问题

| 现状 | 证据 |
|---|---|
| 6 个 `EditOp`、`apply` 唯一入口、`commit` 校验不过返回原 doc；整份快照 `History`（含 `push_coalescing`） | `crates/dhampir-timeline/src/edit.rs:655-729, 35-58, 86-104`；`history.rs:31-145` |
| wasm 已有 `dhampir_project_edit/undo/redo`（`{ok,summary,issues}`），没有 rev / 历史状态查询；host_api=7 | `crates/dhampir-wasm/src/timeline_host.rs:2021-2128`；`host_api.rs:251`；`docs/host-api.md:3` |
| `EffectPipeline` 4 个枚举；`EffectSpec.params` 只有 `(name,min,max)`，无 UI 元数据；REGISTRY 16 个 kind | `crates/dhampir-timeline/src/schema.rs:605-660`；`crates/dhampir-core/src/effects.rs`；`scripts/check-effect-registry.mjs` |
| `View { playhead, selection, zoom }` 在 `ProjectDoc` 里；渲染忽略，但被整份历史快照带上 | `crates/dhampir-timeline/src/project.rs:139-161, 246-258` |
| schema 由 schemars 生成（`schema/doc-v1.*`、`timeline-v4.*`）；没有 commands/effects schema | `crates/dhampir-timeline/examples/emit_schema.rs`；`scripts/timeline-contract.mjs` |
| 元素类型靠 shape 隐式判定（有 source / 有 effects / 都没有），无 ElementType 注册表 | `crates/dhampir-timeline/src/layer.rs:395-500` |

问题：**缺命令层**（`EditOp` 只够 wire，没有 id / 参数 schema / when，三个入口会各写一遍 handler）；**视图混进文档**（undo 会带走播放头 / 选区 / 缩放）；**扩展要改 UI**（EffectSpec 没有 label / 类型 / 默认值 / step / group / 可动画）；**历史不可观测**（无 rev / canUndo / canRedo，无命令日志）；**新交互缺 op**（roll / slip / slide / ripple trim / 属性 / 关键帧 / 粘贴）。

## 2. 命令模型

### 2.1 数据形状与调用链

```ts
type CommandId = string;                    // `timeline.split`；稳定，不随文案变
interface CommandSpec { id: CommandId; title: string; args: JsonSchema; scope: 'doc' | 'view';
  when(ctx: CommandContext): boolean;       // 菜单禁用、键位、按钮共用的唯一判据
  coalesce?: 'none' | 'gesture' | 'scrub'; menu?: { group: string; order: number };
  defaultShortcuts?: string[] }
interface CommandRequest { commandId: CommandId; args: unknown; baseRev: number;
  source: 'key' | 'menu' | 'palette' | 'gesture'; coalesceKey?: string }
```

- `scope: doc` 的命令注册在 Dhampir（`dhampir-timeline::commands`，新增），经 `dhampir_command_specs()` 把 id / args schema / title 给 UI 生成 TS；每条映射一个 `EditOp` 或 `EditOp::Batch`。`scope: view` 的命令由 Web `EditorStore` 以同一 shape 注册，不碰 Dhampir。
- `EditOp` 仍是文档变更的唯一 wire（JSON `op` tag）；`CommandId` 是 UI 身份（键位 / 菜单 / 日志）。两者不合并：一个 `CommandId` 可以对应一个 `Batch`。
- 快捷键、右键菜单、命令面板只保存 `{ commandId, args?, when }`，**不保存 handler**。`CommandContext = { doc, view, activeLayer, selectionCount, canUndo, canRedo }`。

### 2.2 校验、apply、rev 与原子性

1. **参数形状**：生成的 TS 约束控件；运行时权威是 Dhampir 的 serde 反序列化（`bad_args`）与 `edit::apply` 的文档校验。schema 校验只提前反馈，不能当唯一闸门。
2. **`when`**：只用于 UI 可用性（菜单禁用 / 键位无效）；宿主仍完整校验。**提交**：先克隆再改，校验有 error 就返回原 doc（复用 `commit`）；只有成功才 `History.push`、`rev += 1`。失败返回 `issues`，doc / rev / history 一个字节都不动。
3. **`baseRev`**：`open` 时为 0；成功 doc 命令 / undo / redo 各 +1；view、noop 不涨。不匹配 → `stale_document`，不应用并让 UI 重新同步（单写者）。

- **批量**：新增 `EditOp::Batch { ops: Vec<EditOp> }`。在克隆上顺序执行，全部完成后做一次整文档校验，成功才一次提交 + 一次 History；多选移动、roll、slide、paste、duplicate 用它，避免半改。
- **新增宿主导出**：`dhampir_command_apply(command_id, args_json, base_rev) -> CommandOutcome`（`{ok, rev, summary, issues, history:{canUndo,canRedo,undoLabel,redoLabel}}`）、`dhampir_command_specs()`、`dhampir_editor_state()`（`{rev, history}`，重载后查）。现有 `dhampir_project_edit` 留作 `EditOp` 低层入口（CLI / 调试），UI 不直接调。
- **host_api 7 → 8**：新增导出也是破坏性变更；`host_api.rs::HOST_API_VERSION`、`docs/host-api.md` 的 Version 行与导出名单、`scripts/api-surface.mjs` 必须一起改。

### 2.3 undo / redo 与命令日志

- **只有 Dhampir `History`**：Web `EditorStore` 不存快照、不实现逆操作；`history.undo` 直接调 `dhampir_project_undo()`，成功后同步 `dhampir_editor_state()` + `dhampir_project_doc()`。
- **一次手势一步**：拖拽 / 拖滑杆 / 连续输入用 `History::push_coalescing`，key 形如 `gesture:<commandId>:<gestureId>`；松手提交，Esc 不提交；noop 不压栈。**撤销不动视图**：保留 view，只剔除失效 `selectedIds`、播放头 clamp 到 `[0,end]`；校正不进 History、不涨 rev。
- **生命周期**：`open` 清空历史（已有）；新编辑清 redo（History 已有）；历史是否跨保存持久化见未决 5。
- **命令日志**（诊断 / 复现，不是历史栈）：存 `EditorStore` 内存、每会话一份，不落盘、不参与 undo；只记 doc 命令与 `history.undo/redo`，`view.*` 不记。条目 `{ seq, revBefore, revAfter, commandId, args, source, status: 'applied'|'noop'|'rejected', issues, coalesceKey? }`。**replay 验收**：从初始 doc 重放所有 applied 的 `commandId+args`，最终 doc 字节必须相等；rejected / noop 的 rev 前后相等。

### 2.4 文档态 vs 视图态

| 类别 | 唯一归属 | 进 doc | 进 undo | 例子 |
|---|---|---|---|---|
| 文档态 | Dhampir `ProjectDoc` + `History` | 是 | 是 | timeline、assets、meta、render_hints |
| 视图态 | Web `EditorStore.view` | 否 | 否 | selection、playhead、zoom、scroll、snap、tool、playing |
| 瞬时态 | 组件局部 | 否 | 否 | 拖拽 delta、框选、吸附参考线 |
| 历史态 | Dhampir `History`（宿主内存） | 否 | — | past / future 快照、label |

```ts
interface EditorView { selectedIds: string[];   // layer id 集合；允许多选 / 跨轨
  playhead: number; zoomPxPerFrame: number;  // 整数帧；4..240
  scrollX: number; snap: boolean; tool: 'select' | 'razor'; playing: boolean }
```

- **`ProjectDoc.view` 删除**：当前 `View.selection` 还是单选 `Option<String>`，`zoom` 是浮点比例；换成 EditorView。`ProjectDoc` 只留渲染事实，`project_schema` 升版；按总决策不做旧版兼容 / 迁移。
- 可选持久化：按 `yekitrim.v2.editor.<pid>.<clip>` 存 localStorage（UI-only）或 workspace UI 文件；**绝不写回文档**。换项目重挂、换片段不重挂见阶段工作台文档。

## 3. 基础 NLE 交互分期

每期只新增 `CommandId` / `EditOp` / 测试；求值器与像素语义不动。验收 = 自动测试（A）+ 人工手测（H）。

### N0 命令地基（不交付新交互）

- 做：CommandSpec + dispatch + `EditorStore.view` 拆出；删 `ProjectDoc.view`（升 project_schema）；host_api 7→8 的三个导出；`EditOp::Batch`；命令日志；现有 split / move / trim / remove / set_sequence / insert 全部改走 dispatch，键位与右键菜单接同一入口。
- 验收（A）：六种现有 op 从键盘 / 菜单 / 命令面板结果一致；非法参数与 `when=false` 不改 doc / rev / history；undo roundtrip 逐字节；view 操作零历史；现有 golden frame 不变。

### N1 选择、播放头、缩放、吸附（全是 view）
- **选择**：点击选当前帧最上层元素；Shift+点击同轨连选；Ctrl/Cmd+点击切换；空白拖框选；点空 / Esc 清空。`selectedIds` 允许跨轨多选。文档变更后剔除不存在的 id。
- **播放头**：点 / 拖标尺；Space 播放 / 暂停；←/→ ±1 帧；Shift+←/→ ±1 秒；Home / End；到结尾停。全程整数帧。**缩放**：Ctrl/Cmd+滚轮以指针为锚；`zoomPxPerFrame` 4–240；fit；滚动位置随锚点不变；标尺刻度随缩放变。
- **吸附**：目标 = 元素起止边 / 播放头 / 标记 / 0；阈值 8 px 换算成帧；Alt 临时关；只画参考线，不改文档。
- 验收（A）：view reducer 单测；任意 view 命令后 doc 字节、rev、history 深度都不变；undo 后选区剔除失效 id、播放头 clamp 到 `[0,end]`；30 / 60 / 29.97fps 的吸附帧换算用例。

### N2 核心剪辑（move / trim / razor / ripple / roll / slip / slide）
- **通用**：拖动期间只更新瞬时态，松手才 dispatch 一次命令；一次手势 = 一个 `coalesceKey` = 一步 undo；Esc 取消不改 doc；重叠或越界 → 原 doc + issues，无半改。
- **move**：按帧 delta 移动选中元素；可跨同 kind 轨道；重叠拒绝；吸附生效。**trim**：入点拖 `start` 时同步推进 `source_in`（画面不动），出点只改 `end`；最短 1 帧；不越素材范围、不压邻层。
- **razor**：`S` 在播放头，或剃刀工具点击；切点必须严格在元素内部；右半段 `source_in` 接续；两半关键帧按原曲线切（沿用 `edit.rs` split 规则）；新 id 确定。
- **ripple / roll / slip / slide**：ripple delete / trim 只让同轨后面元素整体左移；roll 只对同轨紧邻左右层、移动切点且总时长不变；slip 只改 `source_in`、时长与位置不变；slide 移动选中层并相应 trim 前后紧邻层，须两侧都能容纳 delta，否则整体拒绝。
- 需在 Dhampir 新增的纯函数 `EditOp`：`RippleTrim`、`Roll`、`Slip`、`Slide`；`Batch` 供多选 / 粘贴复用。规则只写 `edit.rs` 一份。
- 验收（A）：属性测试（无重叠、时长 > 0、source 合法、roll 总长守恒、slip 位置 / 时长不变）；每个 fixture apply→undo→redo 逐字节；非法命令 doc 字节不变；razor 与 trim 的 golden frame 对拍。

### N3 关键帧与 schema 属性面板
- **属性面板**：选中层后按 `ElementTypeSpec.props` / `EffectSpec.params` 的 `ParamSpec` 生成；字段 `label / type / range / step / group`；不写按 kind 分支的 Vue 表单。编辑发 `timeline.setProps`（`layer, path, value`）；拖动滑杆按 `scrub` coalesce，松手一步 undo。
- **关键帧**：只有 `animatable=true` 的数值参数出现菱形；在播放头新增（取当前值）；拖时间、改值 / 缓动、删除、多选；关键帧 frame 相对层内帧；全部走 `timeline.setKeyframes` 与 Dhampir 校验。
- 验收（A）：每个 ParamSpec 都有控件且范围 / step 正确；越界或未知 path 被宿主拒绝；只加一个 EffectSpec 的 smoke 特效无需改 Vue 就出现在面板并可动画；关键帧编辑 undo roundtrip + golden frame；无新增 per-kind 表单（grep 守卫）。

### N4 复制粘贴、快捷键、右键菜单
- **剪贴板**：`{ format: 'dhampir/layers', version: 1, timebase, layers, assets? }`。copy 选区；cut = copy + remove；paste 放播放头所在轨道；duplicate 放原层之后；新 id 全局唯一；效果 / 关键帧 / 转场等字段原样带过。本期只支持同文档、同 timebase；跨文档 / 跨时基明确报错，不做换算。重叠则拒绝。
- **默认键位**（`Mod` = macOS Cmd / 其它 Ctrl；全是 commandId，不含 handler）：

| 键 | commandId |
|---|---|
| Space、← / →、Shift+← / → | `view.playPause`、`view.stepFrame`、`view.stepSecond` |
| Home / End、S | `view.goStart` / `view.goEnd`、`timeline.split` |
| Delete / Shift+Delete | `timeline.remove` / `timeline.removeRipple` |
| Mod+Z / Mod+Shift+Z | `history.undo` / `history.redo` |
| Mod+C / X / V、Mod+A、Esc | `clipboard.copy` / `cut` / `paste`、`view.selectAll`、`view.clearSelection` |
| C / V、N | `view.toolRazor` / `view.toolSelect`、`view.toggleSnap` |

- **右键菜单**：从 CommandSpec 生成 `{ commandId, args, when }`；右键已选中的层不改选区；点空白处用点击帧作 args；`when=false` 显示禁用与原因。键位、菜单、命令面板调用同一个 dispatch。
- 验收（A）：copy→paste 除 id 与位置外逐字段相等、文档校验通过、id 不重复；三种入口同一命令得到同一 doc；同 chord + 重叠 scope 的 keymap 冲突使构建失败；静态扫描无重复 handler。

## 4. 扩展契约

### 4.1 EffectSpec v2：参数表即 UI 真源

```rust
pub enum ParamType { Float, Int, Bool, Enum, Color, AssetRef, Text }
pub enum ParamValue { Number(f64), Bool(bool), Text(String) }
pub struct ParamSpec {
    pub id: &'static str, pub label: &'static str, pub ty: ParamType,
    pub min: Option<f64>, pub max: Option<f64>, pub default: ParamValue,
    pub step: Option<f64>, pub group: &'static str, pub animatable: bool,
    pub unit: Option<&'static str>, pub options: &'static [EnumOption], // ty=Enum 必填
}
pub struct EffectSpec { pub kind: &'static str, pub title: &'static str,
    pub params: &'static [ParamSpec], pub pipeline: EffectPipeline, pub space: EffectSpace,
    pub window_default: Option<WindowDefault>, pub slots: &'static [EffectSlot], pub menu_group: &'static str }
```

- `EffectSpec.params` 从 `&[(name,min,max)]` 换成 `&[ParamSpec]`；校验、管线取值、schema、属性面板只读这一张表。`Effect.params` 的值类型从 `BTreeMap<String,f32>` 升为 `BTreeMap<String,ParamValue>`（首批可只开 `Number`，Bool/Enum/Color 等值类型升级后启用，见未决 1）。
- 校验守卫（扩展 `check-effect-registry.mjs`）：id 唯一；default 在范围内；step > 0；Enum 必须有 options；animatable 只对数值类型为真；`slots[].param` 必须存在。首批把现有 16 个 kind 全部转成 `ParamSpec`，补 label / default / step / group，并在 fixture 钉住。

### 4.2 pipeline 与「新增特效最多改 3 处」
- `EffectPipeline` 仍是封闭 4 变体（`SeparableBlur | ColorAdjust | ColorMask | Warp`），按管线派发而非按 kind。新特效必须复用其中之一；**新管线是渲染工程，不是新特效**，另立提案，不在此 3 处预算内。
- 新增一个落在既有管线内的特效，只改：

| # | 位置 | 内容 |
|---|---|---|
| 1 | `crates/dhampir-core/src/effects.rs` | 新增一个 `EffectSpec` 常量：全部 ParamSpec + pipeline + space + window_default + slots |
| 2 | 同文件 `REGISTRY` | 加该常量名一行 |
| 3 | `fixtures/effects/<kind>.json` | smoke 用例：参数 + 期望 golden frame |

- **不许改**：`schema.rs` 的 EffectPipeline 枚举、渲染主路径、转译器、任何 Vue / SFC、手写 `.d.ts`、属性表单。schema / TS / 面板由脚本生成；超过 3 处 = 新管线 / 新元素 / 新能力，另立提案。

### 4.3 元素类型注册表
```rust
pub struct ElementTypeSpec { pub kind: &'static str,   // 首批：video | image | audio | adjustment（未决 4）
    pub label: &'static str, pub track_kinds: &'static [TrackKind],
    pub props: &'static [ParamSpec], // 与特效同一参数 schema / 控件
    pub capabilities: ElementCapabilities, // trim/split/ripple/roll/slip/slide/keyframe/effects
    pub default_duration: Option<Frame>, pub icon: &'static str }
```
- 元素类型是**通用编辑器概念**，不含 YekiTrim 业务：贴纸 / 花字由 YekiTrim adapter 编译成通用元素 + 预设；Dhampir 不认识 sticker 等词。
- `element_kind(layer, doc)` 纯函数从现有 `Layer` 形状推出 kind（有 source → 按 asset.kind；无 source 有 effects → adjustment）；**不给文档加业务字段**。命令的 `when` 读 `capabilities`，不许散落 `kind === 'audio'` 这类判断。新增元素类型通常需要渲染支持，另立提案。

### 4.4 资产 provider 与 UI 控件类型
```ts
interface AssetProvider { id: string; kinds: AssetKind[];   // video|audio|image|image_sequence|subtitle
  list(query?: string): Promise<Asset[]>; import?(file: File): Promise<Asset>;
  load?(assetId: string): Promise<ArrayBuffer>; }            // 如动图交给 wasm 解码
```
- Provider 产出必须恰好是 Dhampir `Asset` 形状（`project.rs:102-135`：id/kind/name/uri/frame_count/timebase/frame_delays_ms/width/height/content_hash/tags/note）。文档只存引用；provider 不写文档，插入走 `timeline.insert` 命令。`uri` 语义由宿主解释。
- `AssetProviderRegistry` 按 `id` 注册；素材 dock 读各 provider 的 `list` 合并；插入前必须用 `validate_project_doc` 校验（缺 frame_count 的动图等错误要在插入时红，不能等到导出）。
- **控件类型封闭集**（`ParamType → 控件`）：Float/Int → 数字 + 滑杆（min/max/step/unit）；Bool → switch；Enum → select；Color → 色板（hex）；AssetRef → 素材选择器；Text → 单行文本。未知 type / 控件在 schema 生成时报错。
- `ParamSpec` **不带 Vue 组件名、不带回调**；唯一渲染器是 `workbench/ui/SchemaField.vue`（见阶段工作台文档）。要新控件 = 新 `ParamType` + SchemaField 分支，而不是某个特效的私有表单。

### 4.5 schema 生成 TS 与属性面板
- 生成链：Rust `EffectSpec` / `CommandSpec` → `schemars` → `schema/effects.schema.json`、`schema/commands.schema.json` → `timeline-contract.mjs --write` → `schema/effects.d.ts`、`schema/commands.d.ts`（含 `EffectKind`、`EffectParams<K>`、`CommandId`、`CommandArgs<K>`）。生成物入库，`timeline-contract.mjs` 比对不通过就红。
- 属性面板 = `SchemaField(props: ParamSpec[], value, path, onChange)`；`onChange` 转成 `timeline.setProps` 命令。面板字段、分组、范围、step、可动画全部来自 schema，**没有第二张 UI 表**。
- 现有 `timeline-contract.mjs` 的 stem 列表加入 effects / commands；`emit_schema.rs` 增加对应模式。

> **实现注记（2026-12-25，N3/N4 落地后）**：本轮**没有落** `schema/effects.schema.json` / `commands.schema.json` / `effects.d.ts` / `commands.d.ts` 的生成链，`timeline-contract.mjs` 仍只生成 `doc-v1` / `timeline-v4`。实际用的是运行时 JSON：`dhampir_editor_schema()`（`ElementTypeSpec.props` + `EffectSpec.params`，含 `ParamSpec`）与 `dhampir_command_specs()`（15 条，字段 `args_schema`，不是本文写的 `args`；`when` 在 Web 侧 `editor-command-registry.js` 的元数据里）。TS 的 `EffectKind` / `CommandId` / `CommandArgs<K>` 与生成物 diff 守卫仍是待办（已记为偏离，不在本轮补）。

### 4.6 与 Dhampir / host_api 的边界
- Dhampir 是唯一权威：EffectSpec、管线派发、编辑规则、History、host_api。YekiTrim adapter 只做「阶段预设 → 编辑器文档」的编译与资产绑定，不建第二套特效注册表、校验或历史。
- 本契约要求 host_api **7 → 8**（新增 3 个导出；不改既有返回体字段）。YekiTrim 的 `MIN_HOST_API`（`crates/yekitrim-polish/src/render/dhampir.rs`）与 `xtask` 的版本下限一起抬；EditorHost ready 时断言 `dhampir_host_api_version() >= 8`。

### 4.7 EditorHost / EditorStore 接口（接阶段工作台 §6.3）
```ts
// EditorStore：usePolishWorkbench 持有，生命周期 = 编辑器实例；不是全局 store
interface EditorStore { doc: ProjectDoc; rev: number; view: EditorView;
  history: { canUndo: boolean; canRedo: boolean; undoLabel?: string; redoLabel?: string };
  saveState: 'clean'|'dirty'|'saving'|'error'; commandLog: CommandLogEntry[];
  dispatch(req: CommandRequest): Promise<CommandOutcome>; undo(): Promise<void>; redo(): Promise<void>;
  select(ids: string[], mode?: 'replace'|'toggle'|'range'): void;
  setPlayhead(frame: number): void; setZoom(pxPerFrame: number, anchorX?: number): void;
  reload(doc: ProjectDoc, rev: number): void }
// EditorHost：props 来自 store；只发意图，不直接改 props.doc
interface EditorHost {
  props: { engine: 'dhampir-vue'|'filmcraft'; doc: ProjectDoc; rev: number; view: EditorView; clipId: string };
  emits: 'ready' | 'error' | 'document-change' | 'view-change' | 'history-change' | 'save-state';
  expose: { dispatch(commandId, args): Promise<CommandOutcome>; undo(); redo(); seek(frame); play(); pause(); select(ids); reload(doc, rev) } }
```
- **单写者**：只有 `EditorStore.dispatch` 能改 doc；成功才用 `CommandOutcome` + `dhampir_project_doc()` 更新 `doc / rev / history`；失败显示 `issues`。EditorHost 不乐观改文档；`document-change` 是宿主提交后的通知（带 rev）。
- **现有约束保留**：`#dhampir-canvas` 不重挂；`#polish-props-dock` 空容器 + Teleport；`preview` / `saved` / `done` 三个信号不合并；`document-change` 接现有防抖保存链；`saveState` 不等于 `done`。换项目重挂、换片段不重挂。
- **FilmCraft 适配器**：只实现同一 EditorHost 接口（task-3 协议未定），不得共享 Dhampir 文档或 History。**stage workbench 边界**：`EditorStore` 只管编辑器视图；dock 页签、草稿、滚动位置等页面状态仍归页面局部，不写共享 store，也不写 manifest。

## 5. 测试 / 守卫 / 回归

| 守卫 | 判据 | 触发 |
|---|---|---|
| schema contract | `schema/effects.schema.json` + `.d.ts` 与 Rust 生成一致；16 个 kind 都有完整 ParamSpec；commands schema 一致；手改 `.d.ts` 打回 | `node scripts/timeline-contract.mjs`（`--write` 后 diff 为空） |
| golden frame | 每个新命令 / 新特效的 fixture 有 before/after + 指定帧 digest；同一文档同一求值器；缺 fixture 不许合入 | Dhampir golden 测试 + 新增 `check-editor-golden.mjs`（建议名） |
| undo roundtrip | apply→undo 与 before 字节相等；redo 与 after 字节相等；失败 / 无效命令 doc、rev、history 深度都不变；view 操作零历史 | command fixtures + reducer 单测 |
| host API 版本 | `HOST_API_VERSION=8`；`docs/host-api.md` Version 行与导出名单一致；UI ready 断言 ≥ 8；YekiTrim `MIN_HOST_API` 同步 | `node scripts/api-surface.mjs` + xtask |
| 扩展 smoke | 只加 `EffectSpec` + REGISTRY + fixture 的 smoke 特效：自动进 schema / 属性面板快照 / 能渲染一帧 / 能 undo；改动 ≤ 3 处 | CI + 扩展守卫 |

- **命令层回归**：replay（初始 doc + applied 日志 = 最终 doc 字节）；三入口等价（key / menu / palette）；keymap 冲突检测；`when` 与菜单禁用一致。
- **交互回归**：view reducer 单测；undo 后选区剔除 / 播放头 clamp；一次手势一步 undo；拖动中途 Esc 不改 doc。
- **扩展回归**：属性面板快照覆盖全部 ParamSpec；grep 守卫禁止按 kind 写的新 Vue 表单 / 转译器分支 / 手写 schema 表；`check-effect-registry.mjs` 继续检查「登记 ↔ 实现」一一对应。
- 实施时按仓规跑 Dhampir 的 `cargo test -p dhampir-timeline`、`cargo test -p dhampir-core`，以及 YekiTrim 的 `node scripts/gate.mjs --changed`、`npm --prefix webui run build`（改前端时）。

## 6. 风险与未决

| 风险 | 防护 |
|---|---|
| Web 又长出第二套 undo / 乐观改 doc | store 不存快照；成功才更新镜像；静态守卫禁止 Web 定义 History |
| view 混进 undo 或 doc | 删除 `ProjectDoc.view`；view 单测断言 doc 字节 / rev / history 深度不变 |
| 拖动逐帧压栈 | 只在 pointerup dispatch；coalesceKey；Esc 不落历史 |
| 扩展又长回表单 / 转译器 | SchemaField 唯一渲染；smoke 只改 3 处；grep 守卫 |
| 生成物漂 / 手改；host_api 不匹配 | contract guard 比对 schema 与 d.ts；ready 断言 ≥ 8；api-surface 与 xtask 下限同步 |

未决（需 lead / Dhampir owner 拍板）：

1. `Effect.params` 的值类型是否本批就升 `ParamValue`（bool / enum / color 的前提）？建议在 N3 之前一次性做完并升 schema。
2. 命令注册表的归属：建议 doc 命令在 Dhampir，view 命令在 Web；是否需要单一生成文件给两边共用，待确认。
3. roll / slip / slide / ripple trim 对关键帧、标记、效果参数的影响（是否重映射层内帧），需要 Dhampir 规则定义。
4. 元素类型首批清单；`text` / 字幕是轨道级（`subtitle` / `danmaku`），是否进 ElementType 注册表？
5. 跨文档 / 跨 timebase 的粘贴是否允许（本契约 N4 先禁止）；History 是否跨保存持久化（建议首期不持久化）；host_api 8 与 YekiTrim 版本 pin 的协同窗口。

## 7. 下一步

1. lead 确认未决 1–2 与首批元素类型；按 N0 起实现。
2. Dhampir：`EditOp::Batch` + RippleTrim / Roll / Slip / Slide → `CommandSpec` 注册表 → 三个 host_api 8 导出 → 删 `ProjectDoc.view` → 守卫。
3. Web：`EditorStore.view` 拆出 + dispatch + 命令日志；现有 `TimelineEditor` 操作逐个迁到命令；`SchemaField` 接属性 dock。按 N1 → N4 逐期落地，每期先写 fixture 与失败测试，再实现；每期结束跑 §5 五类守卫。

交接：**已完成** 本契约（现状证据 / 问题 / 目标边界 / 分期 / 风险 / 验证）。**未完成** 实现与 host_api 变更（本轮只设计）。**阻塞** 无。**关键决策** 命令层单入口、文档/视图硬拆、Dhampir History 唯一、扩展数据化、3 处上限、EditorHost 单写者。
