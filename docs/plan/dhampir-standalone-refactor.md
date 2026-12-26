# Dhampir 独立化边界审计与重构设计

> 日期：2026-12-25 ｜ 状态：Phase 0 审计完成，待 lead 汇总与拍板 ｜ 任务：task-1（dhampir-auditor）
> 上游：`docs/plan/dual-track-editor-refactor-2026-12-25.md`（下称「总决策」）
> 审计对象：`F:/Sinsa/Code/dhampir`（main）与 `F:/Sinsa/Code/YekiTrim`（dev）对它的接入
> 本轮只读：没有改任何代码、配置或其他文档；唯一写入就是本文件。

## 0. 一页结论

1. **Dhampir 的骨架已经是通用时间线引擎**：5 个 crate 单向依赖（root `Cargo.toml:3-14`、`16-24`），wasm 与 worker 互不依赖、共用同一份 core 求值与 WGSL；契约（`TimelineV2`，v4）与文档壳（`ProjectDoc`，v1）已经分层，版本各自独立。
2. **真正的边界问题不是编译期耦合**：`dhampir` 源码里没有 `yekitrim_*` 依赖（`crates/**/*.rs` 里 `yekitrim` 命中 18 处 / 11 个文件，全是注释/测试说明）。问题是 **职责混装**：`dhampir-timeline` 19,438 行里同时装着 schema、文档壳、edit/history、host 返回体 DTO、字幕/弹幕/文字排版；**效果注册表不是结构性单源**（类型在 timeline、实例在 core、注册表由调用方自己传）；**host 协议没有 TS 类型**，返回体仍靠 `json!` 手拼。
3. **YekiTrim 侧是四份语义实现 + 三条预览腿**：转译器（7,945 行）、模板 canvas（3,229 行）、`engine.js`（2,906 行）、`render-core/timeline.rs`（1,664 行）。其中 `render-core/timeline.rs` 已无生产消费者；模板 canvas 已降为惰性参照；**当前默认预览腿仍是 DOM 近似腿**（`dhampirMode` 初值 `false`，`PolishPreview.vue:319`，只有点「Dhampir」按钮才走 wasm，`938`/`958`）。
4. **推荐顺序**：先切契约边界（host 协议独立 + 删 v1 死 schema）→ 效果注册表单源化 → 薄宿主（清 `json!`、生成 TS）→ DOM 预览腿改吃 `dhampir_project_frame` → 删旧语义路径。**不重写渲染器**；90% 的工作是把「哪一份是事实」说清并删掉副本。
5. **与 FilmCraft 线只共享外壳/素材/预设，不共享任何文档格式**（总决策 `:8`、`:20`、`:22`）：不写 `.fcproj` ↔ Dhampir 文档互转，不做双格式双写。

## 1. 审计基线与计数口径

### 1.1 仓库基线（2026-12-25）

| 仓 | 分支 / 提交 | 工作区 | 说明 |
|---|---|---|---|
| dhampir | `main` @ `f770297`（2026-11-26 15:35 +0800） | 18 个文件 modified，+28/−28 | 改动是把注释/测试里的 `F:\para\...` 路径串换成 `F:\Sinsa\...`，非本轮产生；审计按 HEAD 读，不改它 |
| YekiTrim | `dev` @ `e10c84b5` | 仅 `docs/plan/dual-track-editor-refactor-2026-12-25.md` 未跟踪（本轮 lead 所建） | 干净基线 |

### 1.2 计数口径

- 行数一律用 `[IO.File]::ReadAllLines(path).Count`（含空行、注释）。**本机 PowerShell 的 `Get-Content` 会少算**：同一个转译器 `Get-Content` 给 5,626 行，`ReadAllLines` / read 工具给 7,945 行。**旧文档里的行数可能因此偏低，引用前请按本口径重算。**
- 「crate 总行数」不含 `target/`、`www/pkg/`、`pkg-node/` 生成物（后者约 2,887 + 2,030 行 JS）。
- 本轮只读跑过两条门禁：`node scripts/check-dhampir-wiring.mjs` → **105 项全绿**；`node scripts/check-effect-registry.mjs` → **221 个消费点与词汇表一致**。
- 未跑 `cargo test` / `npm run build`（本轮不改代码）。

### 1.3 五 crate 规模与依赖（ReadAllLines）

| crate | 文件 | 行数 | 内部依赖 | 职责 |
|---|---:|---:|---|---|
| dhampir-timeline | 25 | 19,438 | 无（serde/schemars 可选） | 数据模型 + 文档壳 + edit/history + host DTO + 文字/字幕/弹幕 |
| dhampir-media | 2 | 406 | timeline | 解码/编码 trait 词汇（`VideoInfo.timebase` 复用 `Timebase`） |
| dhampir-core | 42 | 21,031 | timeline + wgpu（仅 API+WGSL，无后端） | 求值 + 渲染核心 + 特效注册表 + WGSL |
| dhampir-wasm | 13 | 8,045 | core + media（wasm32: wasm-bindgen/web-sys/webgpu） | 浏览器宿主，31 个 `#[wasm_bindgen]` 导出 |
| dhampir-worker | 41 | 34,670 | core + media（native: wgpu vulkan/dx12/metal） | native 宿主 + `dhampir` CLI + `dhampir-render` |
| **合计** | **123** | **83,590** | | |

依赖证据：`crates/dhampir-wasm/Cargo.toml:19-20`（core+media）与 `30-54`（wasm32 专属依赖）；`crates/dhampir-worker/Cargo.toml:21-33`（core+media、wgpu 三后端、两个 bin）；`crates/dhampir-core/Cargo.toml:10-34`（**不依赖 dhampir-media**）；`crates/dhampir-media/Cargo.toml:11-12`；`crates/dhampir-wasm/src/lib.rs:3-4` 与 `crates/dhampir-worker/src/lib.rs:6-12` 都写着「两个宿主互不依赖」。`dhampir-core/src/lib.rs:5-26` 的硬规矩「本 crate 内不出现任何 `#[cfg]`」由 `scripts/check-core-purity.*` 守；依赖方向由 `scripts/check-dep-graph.mjs` 守（root `Cargo.toml:14`）。

### 1.4 主要文件（ReadAllLines，按行数）

| 文件 | 行 | 职责（据文件头/符号） |
|---|---:|---|
| `dhampir-timeline/src/layer.rs` | 3,849 | `TimelineV2` 图层/关键帧/转场/遮罩/校验/迁移 |
| `dhampir-timeline/src/text_layout.rs` | 2,099 | 文字行盒与度量 |
| `dhampir-timeline/src/host_api.rs` | 2,006 | 宿主返回体形状（23 pub struct / 6 pub fn） |
| `dhampir-timeline/src/schema.rs` | 1,714 | v1 schema（`Project`…）+ `EffectSpec`/`EffectPipeline` 类型 |
| `dhampir-timeline/src/project.rs` | 1,459 | `ProjectDoc` 壳（`PROJECT_SCHEMA_VERSION=1`） |
| `dhampir-timeline/src/edit.rs` | 1,162 | `EditOp`（:655）与 `apply` |
| `dhampir-core/src/render/timeline.rs` | 3,211 | 时间线渲染主路径（按 pipeline 派发） |
| `dhampir-core/src/overlay.rs` | 2,623 | 覆盖层求值 / 文字覆盖层 |
| `dhampir-core/src/render/scene.rs` | 2,183 | 场景渲染 |
| `dhampir-core/src/compose.rs` | 1,336 | 帧 → 图层清单（v1 `evaluate` + v2 `evaluate_v2`） |
| `dhampir-core/src/effects.rs` | 1,127 | 特效注册表（`REGISTRY` 16 条） |
| `dhampir-wasm/src/timeline_host.rs` | 4,349 | wasm 宿主主实现 |
| `dhampir-worker/src/text_raster.rs` | 5,318 | 文字栅格化 |
| `dhampir-worker/src/bin/dhampir.rs` | 4,039 | `dhampir` CLI |
| `dhampir-worker/src/pipeline.rs` | 2,947 | 出片管线（`evaluate_v2_with_assets`） |

YekiTrim 侧（同一口径）：`tools/polish-to-dhampir.mjs` 7,945；`webui/src/components/PolishPreview.vue` 4,351；`crates/yekitrim-polish/templates/index.html` 3,229；`webui/src/polish/engine.js` 2,906；`crates/yekitrim-polish/src/render/dhampir.rs` 2,622；`crates/yekitrim-render-core/src/timeline.rs` 1,664；`crates/yekitrim-server/src/api/polish/dhampir.rs` 1,077；`spec/effects.json` 515；`scripts/check-effect-registry.mjs` 929；`scripts/check-dhampir-wiring.mjs` 755。

## 2. 现状证据

### 2.1 dhampir-timeline：一个 crate 装了五类东西

`crates/dhampir-timeline/src/lib.rs:29-80` 的模块表就能看出来：`schema`（:58）、`layer`（:52）、`project`（:55）、`edit`（:44）、`history`（:48）、`host_api`（:50）、`subtitle`（:61）、`danmaku`（:65）、`text_layout`（:67）、`text_motion`（:72）、`text_perchar`（:75）、`text_perchar_anim`（:77）、`easing`（:33）、`path`（:34）、`curve`（:41）。

五类职责：① 渲染契约（layer）；② 文档壳（project）；③ 编辑命令/撤销（edit、history）；④ 宿主返回体（host_api）；⑤ 文字/字幕/弹幕排版与解析（text_*、subtitle、danmaku）。**它们共享同一个 crate 版本、同一套 `#[cfg(feature = "serde")]` 门控**（lib.rs:40-77），任何一个 host DTO 的改动都会牵动纯数据 crate。

### 2.2 host_api.rs：宿主返回体形状（在 timeline crate 里）

- 定位：`host_api.rs:1-35` 自述「跨边界的不止渲染契约……把形状提出来命名」，`HOST_API_VERSION = 7`（:251）；`docs/host-api.md:3` 的 `Version: 7` 与它由 `scripts/api-surface.mjs` 互钉（host_api.rs:19-21）。版本规则：「字段增减都要 +1」（:15）。
- 内容：**23 个 `pub struct`、6 个 `pub fn`**。包括 `Capabilities`（:97，含 `effects: Vec<String>` :103）、`Capabilities::new(effects, …)`（:117）、`precheck`（:144）、`FrameResult`（:541）、`OverlayView`（:519）、`gop_slices`（:1553）、`gop_index_for_frame`（:1449）。
- 它是**两个宿主共用**的：wasm 的 `timeline_host.rs` 与 worker CLI 的 `bin/dhampir.rs:38` 都 `use …host_api::{…}`。
- **类型化不完整**：`timeline_host.rs` 里仍有 **54 处 `json!(`**，其中 **12 处**是 `to_json(&serde_json::json!(…))` 直接手拼返回体（例：`:2026`、`:2037`、`:2064`）；worker CLI 也有 **31 处 `json!(`**。这些形状没有进 `host_api.rs`、也不会有 TS 类型。

### 2.3 dhampir-wasm：浏览器宿主（4,349 行 + 31 个导出）

- 导出面（`docs/host-api.md:67` 起是名单）：`dhampir_host_api_version`（:1816）、`dhampir_project_open`（:1850）、`dhampir_project_edit`（:2021）、`dhampir_project_undo/redo`（:2123/:2128）、`dhampir_project_doc`（:2138）、`dhampir_project_frame`（:2150）、`dhampir_project_render_probe`（:2206）、`dhampir_project_attach`（:2446）、`dhampir_project_bind_source`（:2509）、`dhampir_project_begin_frame`（:2595）、`dhampir_project_set_bitmap`（:2831）、`dhampir_project_sources_for`（:2947）、`dhampir_project_draw`（:3001）、`dhampir_project_text_frame`（:3115）、`dhampir_project_set_subtitles`（:3468）、`dhampir_project_text_probe`（:3603）、`dhampir_project_resize`（:3916）、`dhampir_project_precheck`（:3949）。
- **全局单例状态**：`thread_local!` 的 `PROJECT_HOST`（:151-153）、`MASK_IDS`（:163）、`ANIMATION_TIMING`（:177）、`PROJECT`（:237）、`HISTORY`（:246）、`SUBTITLES`（:266）等。
- **调用顺序是隐式协议**：`timeline_host.rs:23-70` 把 `open → attach → resize → sources_for → seek → clear_bitmaps → set_bitmap → draw`、`text_frame → 栅格化 → set_text_bitmap → draw` 写成文件头契约；每条顺序错都「画面看起来完全正常，只是慢了半拍」。
- `dhampir_project_attach` 一页只能一次、没有 detach：`PolishPreview.vue:1525-1541` 因此要 `sessionStorage` + `location.reload()` 自救。
- `preview.rs`（389 行）是 M3 单视频预览老路；`web.rs`（412 行）是 M0–M2 验收取证（`web.rs:22-28` 自述「不是给下游用的接口」）；都不是主 API。

### 2.4 dhampir-worker：native 宿主 + CLI（34,670 行）

- `dhampir` CLI 子命令（`bin/dhampir.rs:2625-2636`）：`probe` / `info` / `gop` / `frame` / `render` / `import` / `edit` / `undo|redo` / `clip|sequence` / `batch`；用法表 `:51`；stdout 是「一个 JSON 文档 / NDJSON 进度」，退出码 0/2/1 是契约（`:12-28`）。
- 管线：`pipeline.rs:104` 调 `compose::evaluate_v2_with_assets`（`:2161`、`:2411` 另两处）；`render_plan` / `render_frames_png` 是出口。`text_raster.rs` 5,318 行（ffmpeg drawtext）、`text_overlay.rs` 3,259 行、`audio.rs`、`offscreen.rs`、`baseline.rs` 等。
- native-only 守卫：`dhampir-worker/src/lib.rs:37-42` 对 wasm32 直接 `compile_error!`。

### 2.5 文档模型：契约 + 壳；两代 schema 并存

- `ProjectDoc`（`project.rs:246-270`）字段：`project_schema`、`generator`、`meta`、`assets`、`timeline: TimelineV2`（:255）、`view`（:257）、`render_hints`（:259）、`extensions: BTreeMap<String, Value>`（:262）、`#[serde(skip)] migrated_from`（:270）。「是否影响这一帧的渲染 → 契约；不影响 → 壳」的判据在 `:12-19`；asset 的 `uri` 只在壳里（浏览器是 URL、服务端是路径）。
- 版本：`PROJECT_SCHEMA_VERSION = 1`（project.rs:36）；`LAYER_SCHEMA_VERSION = 4`（layer.rs:36），另留 v2/v3 迁移常量（:39/:43）；v1 `SCHEMA_VERSION = 1`（schema.rs:27）。
- **v1 `schema::Project` 与 v4 `TimelineV2` 并存**：生产路径只走 `TimelineV2`（`bin/dhampir.rs` 只引 `TimelineV2`；`pipeline.rs:104` 是 `evaluate_v2_with_assets`）；`schema::Project` 的剩余命中在 examples / tests / `compose.rs:136 evaluate()`（v1 合成）与 `validate_project_with_effects`。→ v1 是「可删候选」，但先要确认没有外部使用者（见 §9）。

### 2.6 特效扩展链路（从注册表到画面）

Dhampir 侧（类型 → 实例 → 校验 → 派发 → 能力）：

```text
dhampir-timeline/src/schema.rs   EffectSpec(:629) · EffectPipeline(:605) · EffectSlot · WindowDefault · EffectSpace
        ↓
dhampir-core/src/effects.rs     REGISTRY(:209-229，16 条) · spec_of(:592) · kinds(:597)
        ↓
dhampir-core/src/render/timeline.rs   PassStage::of(spec.pipeline) (:464-470) → effect_passes (:479-494) → 各管线函数
        ↓
dhampir-wasm / dhampir-worker    validate_project_doc(doc, REGISTRY)（wasm :1856/:2043/:2314；CLI :1169/:1202/:1824/:2384/:2522）
        ↓
dhampir-timeline/src/host_api.rs   Capabilities { effects: Vec<String> }（:103） ← 由 Capabilities::new 的调用方传进来（:117）
```

- **16 个 kind / 4 条 pipeline**：ColorAdjust 7、ColorMask 4、Warp 4、SeparableBlur 1。`PassStage::of` 是穷尽 `match`（加 pipeline 会编译不过，这是好的）；加同一管线的新 kind 只需在 `REGISTRY` 加一条 + `EffectSpec.slots` 声明。
- 派发已从「字符串比较」改成「认 `spec.pipeline`」：`render/timeline.rs:252-276`（`blur_radius` 只看 SeparableBlur）、`:464-470`、`:479-494`。`effect_passes` 按 stage 稳定分组（PerPixel → Warp → Neighborhood）。
- **但注册表仍是「调用方传参」而不是单一来源**：`validate_project_with_effects(project, effects)`（schema.rs:770）与 `validate_project_doc(doc, effects)`（project.rs:488）都收 `&[EffectSpec]`；`Capabilities::new(effects: Vec<String>, …)`（host_api.rs:117）也是调用方给。三处 wasm + 五处 CLI 各自把 `dhampir_core::effects::REGISTRY` 传进去。
- **「能力」也不是推导出来的**：`Capabilities.effects` 由调用方传（host_api.rs:103），与 `blend_modes` 的「从谓词筛」（:126-129）不同。

YekiTrim 侧（另一套词汇表 + 转译）：

```text
spec/effects.json  → 12 个 id / 43 个 fields / 5 个 dhampir_rule（camera, flash, vignette, hue_shift, noise）
        ↓
tools/polish-to-dhampir.mjs
   4201-4324  声明式分支：有 dhampir_rule 的效果在这里处理完就 continue
   4327       switch (event.type) 只剩 8 个 case：
              camera:4328  shake:4473  sticker:4554  element:4882  sfx:5142  overlay:5164  pulse:5324  blur:5343
   7799       project_schema: 1
   7807       timeline: { schema: 4, timebase, markers: [], tracks }
        ↓
dhampir CLI render / dhampir wasm preview
```

两套词汇表**不是同一套**：YekiTrim 12 个 id（camera、sticker、overlay、sfx、shake、flash、blur、vignette、hue_shift、noise、pulse、element）对 Dhampir 16 个 kind；例如 `blur → gaussian_blur`、`hue_shift → flash`（带色）、`noise → noise`。Dhampir 还留着 YekiTrim 已下线的 `split` / `zoom_bounce`。**这是合理的 adapter 层，但必须说清谁是 capability 的来源**。

### 2.7 YekiTrim 侧：多份语义定义与当前预览腿

| 文件 | 行 | 现状定位（据文件头 / AGENTS） |
|---|---:|---|
| `tools/polish-to-dhampir.mjs` | 7,945 | 唯一转译器（`polish.toml` → Dhampir 文档） |
| `webui/src/components/PolishPreview.vue` | 4,351 | WebUI 预览；Dhampir wasm 路径在这里 |
| `crates/yekitrim-polish/templates/index.html` | 3,229 | 旧 canvas `renderFrame` 参照（T13 起不是出片路径） |
| `webui/src/polish/engine.js` | 2,906 | DOM/GSAP **近似**预览求值（`engine.js:1-15` 自述） |
| `crates/yekitrim-render-core/src/timeline.rs` | 1,664 | CPU 参考求值；**无生产消费者** |
| `crates/yekitrim-polish/src/render/dhampir.rs` | 2,622 | 出片：`prepare_project`(:1032) → `render_video_only`(:1730)；`find_translator`(:300)、`readiness`(:813) |
| `crates/yekitrim-server/src/api/polish/dhampir.rs` | 1,077 | wasm 转发(`:50`) + 工程转译缓存(`:281`) |
| `crates/yekitrim-server/src/api/routes.rs` | — | 三条路由 `:295` `/polish/dhampir-project`、`:298` `/polish/dhampir-status`、`:299` `/polish/dhampir-wasm/*path` |

**Dhampir wasm 预览的实际调用链**（`PolishPreview.vue`）：`toggleDhampir()`（:938）→ `startDhampir()`（:1517）→ `POST /api/polish/dhampir-project`（:1544）→ 动态 `import` Dhampir 的 `engine.js`（:1571-1592）与 wasm pkg（:1610）→ 问 `dhampir_host_api_version`（:1612-1620，**版本不等已不再拦**）→ 建 `<video>` 源（:1566）→ `draw`。热重载认的是 `props.persistedConfig`（watch `:3983`，150ms 防抖 `:4007`）→ `reloadDhampirProject()`（:849）。

**当前预览腿（必须说清）**：
- WebUI 里 `dhampirMode = ref(false)`（`PolishPreview.vue:319`）；只有点「Dhampir」按钮才 `toggleDhampir()`（:938）→ `startDhampir()`（:958）；失败 `dhampirMode.value = false` 并退回 DOM（:970-971）。**默认预览腿 = `engine.js` 的 DOM 近似腿**，Dhampir wasm 是可选的主预览。
- `yekitrim polish preview` 仍通过 `render/server.rs:47` 的 `include_str!("../../templates/index.html")` 服务模板 canvas 页（预览服务）。
- 「三条预览腿」的官方口径在 `crates/yekitrim-polish/AGENTS.md:36-49`：真值方向 = 转译器 + 时间线数学；`engine.js` 是降级近似；T13（`:47`）说模板 canvas 的 `renderFrame` 不是出片路径。

**矛盾与漂移（都是「权威」表述不一致）**：
- `webui/src/polish/AGENTS.md:62` 与 `:70` 仍把 `templates/index.html` 叫「**出片权威路径**」/「出片权威」；`crates/yekitrim-polish/AGENTS.md:47` 的 T13 已明确它**不是**出片路径。
- `crates/yekitrim-polish/AGENTS.md:38` 说「真值方向 = 转译器 + `yekitrim-render-core/src/timeline.rs`」；`crates/yekitrim-render-core/AGENTS.md:45` 说 `timeline.rs`「**现在没有生产消费者**……别拿它当预览的参照」。
- `tools/AGENTS.md:58`、`docs/yekitrim-integration.md:545` 仍写转译器有 **11 个 case**；实际 switch 是 **8 个 case + 5 个 dhampir_rule**（4 个 envelope 规则 + camera 的 keyframe_camera 放行）。

### 2.8 边界模糊处（本次审计要指出的）

| # | 模糊点 | 现状证据 | 倾向 |
|---|---|---|---|
| B1 | 字幕/弹幕算通用能力还是业务 | `dhampir-timeline/src/subtitle.rs`（873）、`danmaku.rs`（951）、`text_layout.rs`（2,099）都在纯数据层；解析与泳道分配是通用结构 | 算 Dhampir 通用能力；YekiTrim 只负责「给什么文本/何时」 |
| B2 | 贴纸预设在 Dhampir 里的影子 | `text_motion.rs:54-59` 写 `back_out3` 是照 YekiTrim 的贴纸弹入（`s=3`）；「贴纸」在 Dhampir 注释/测试里 37 处 | Dhampir 不认识 sticker；预设常量属于 YekiTrim adapter，编译成关键帧 |
| B3 | 运镜档位倍率 | YekiTrim 的 `CameraStyle::factor` 表（中 1.3 / 近 1.5 / 远 0.55）由转译器算成 `scale` 关键帧 | 属 YekiTrim preset，不进 Dhampir |
| B4 | 弹幕窗口 / travel | `danmaku.rs:13-27` 只做通用「逐条 travel 优先」；YekiTrim 的 8s 窗、`danmakuExitMs` 在转译器 | 通用归 Dhampir，业务窗口归 YekiTrim |
| B5 | `view` / `render_hints` | `ProjectDoc` 的 `view`（project.rs:257）、`render_hints`（:259）是什么归属没有文档定义 | 明确为「通用编辑器状态」或降为宿主私有（extensions） |
| B6 | `extensions` 的用法 | `extensions: BTreeMap<String, Value>`（project.rs:262）是通用扩展位 | 只放宿主私有，禁止再往顶层塞业务字段 |
| B7 | 两套 effect 词汇 | Dhampir REGISTRY 16 vs YekiTrim `spec/effects.json` 12；Dhampir 还留 `split`/`zoom_bounce` | 允许两套；Dhampir 的能力清单由注册表导出，YekiTrim 只做映射 |
| B8 | 文档里的 YekiTrim 引用 | Dhampir 源码 `yekitrim` 18 处（11 个文件）、`贴纸` 37 处，都是注释/测试夹具；**无编译期依赖** | 文档可引，但代码/类型/字段不得带业务词 |

## 3. 问题（按严重度）

**P1 — `dhampir-timeline` 职责混装（结构问题）。** 19,438 行里 5 类职责（§2.1）。任何 host DTO 或编辑命令的改动都落在一个「纯数据」crate 的版本面上；`host_api` 的 2,006 行和 `edit`+`history` 的 1,439 行不属于「时间线 schema」。→ 拆 `dhampir-host-protocol`、`dhampir-edit`。

**P2 — 效果注册表不是结构性单源。** 类型在 `schema.rs:605/629`、实例在 `core/effects.rs:209`、校验必须调用方传 `&[EffectSpec]`（`schema.rs:770`、`project.rs:488`）、能力表也必须调用方传 `effects`（`host_api.rs:103/117`）。→ 现在「单一来源」靠 8 个调用点自觉传同一个 `REGISTRY`；漏传/传错不会编译错。

**P3 — host 协议没有闭环的类型。** `host_api.rs` 有 23 个 struct，但 wasm 仍有 54 个 `json!`（12 个直接 `to_json(&json!(…))`），worker CLI 31 个；**没有 host API 的 `.d.ts`**（`schema/*.d.ts` 只覆盖 timeline schema：`scripts/timeline-contract.mjs`）。改返回体键只能靠 `docs/host-api.md` + `api-surface.mjs` 人工名单。

**P4 — 宿主不薄，形状双写。** wasm 4,349 行、worker pipeline 2,947 + CLI 4,039 行；两宿主里同名的 JSON 拼装函数有三个：`text_item_json`、`danmaku_item_json`、`text_style_json`（函数名交集统计），另 `new`/`texture_for`/`mask_texture_for` 三个。wasm 还是 6 个 `thread_local` 全局单例 + 隐式调用顺序（§2.3）。→ 薄宿主 = 只留「取帧/绑定源/画」三件事，协议进 `host-protocol`。

**P5 — 两代 schema 并存，死路径仍占维护面。** v1 `schema::Project`（1,714 行的 `schema.rs` 里）在生产路径已经没有调用（§2.5）；`compose.rs:136 evaluate()` 是 v1；`yekitrim-render-core/src/timeline.rs` 1,664 行无生产消费者（render-core AGENTS:45）。→ 先删/冻结。

**P6 — YekiTrim 仍是四份语义实现，且默认预览是近似腿。** 转译器、模板、`engine.js`、`render-core/timeline.rs`（§2.7）；`dhampirMode` 初值 false。当前「预览与出片同一份文档同一个求值器」**只在用户点 Dhampir 按钮后成立**。→ DOM 腿改吃 `dhampir_project_frame`（`unified-architecture-plan.md` §0 已提过，未落地）。

**P7 — 「权威」在文档里互相矛盾（§2.7）。** 这是重构必须先清的事：否则改哪一份都会被另一份文档说成「权威」。

**P8 — 隐性业务耦合在注释/默认值。** Dhampir 注释/测试 18 处 yekitrim、37 处贴纸；`text_motion.rs:54-59` 的 `back_out3` 明说照 YekiTrim；`host_api.rs` 的字段（如 `anchor_bottom`）为 YekiTrim 需求而加。→ 规则：代码/类型/字段不得带业务词；业务默认值回 adapter。

**P9 — 跨仓守卫依赖并排目录 + 版本号已放宽。** `check-dhampir-wiring.mjs:28` 把 Dhampir 固定为 `../Dhampir`；`:31` 读 `host_api.rs`。`PolishPreview.vue:1614-1620` 已把「host API 版本不等」从阻断改成仅提示（底座新/旧都不拦）。→ 跨仓漂移将静默，需要 TS 类型 + 生成物 diff 补位。

**P10 — 门禁覆盖有盲区。** `check-effect-registry`（221 点）只守 YekiTrim 自己的 12 个 id，不检查「YekiTrim 词汇 → Dhampir kind」是否都指向真实注册项；`check-dhampir-wiring` 只守路径/方法/导出名，不守返回体键。→ 新增 `check-host-protocol-ts`、`check-dhampir-boundary`、跨词汇映射覆盖门禁。

## 4. 目标边界

### 4.1 归属判定表

| 概念 | 归属 | 目标 |
|---|---|---|
| 帧号 / 有理数时间基 / 时间码 | Dhampir | 保持 `timeline`（`timebase.rs`、`timecode.rs`） |
| `TimelineV2` 图层 / 变换 / 关键帧 / 转场 / 遮罩 / 混合 | Dhampir | 保持 `layer.rs` |
| `ProjectDoc` 壳（assets 引用、view、render_hints、extensions） | Dhampir | 保持；`uri` 只由宿主解释 |
| 字幕 / 弹幕解析与排版、逐字动效 | Dhampir（通用） | 保持 `subtitle.rs` / `danmaku.rs` / `text_layout.rs` / `text_motion.rs` |
| 特效 spec（kind、params、pipeline、slots、window_default） | Dhampir | 单源 `dhampir-effects`（新） |
| `EditOp` / `History` | Dhampir | 独立 `dhampir-edit`（或留 `timeline` 的 `edit` 模块） |
| host 协议 DTO / `Capabilities` / `precheck` / 版本 | Dhampir | 独立 `dhampir-host-protocol` + 生成 `.d.ts` |
| 事件（camera/sticker/sfx…）、切片、ASR、LLM、弹幕生成 | **YekiTrim** | 不进 Dhampir |
| `polish.toml` / `Event` / `Segment` / 时长上限 / 默认值 | **YekiTrim** | `yekitrim-render-core/src/types.rs` 等 |
| 贴纸预设（popIn 0.35s、`back_out3`、floatUp、fadeOut） | **YekiTrim adapter** | 编译成关键帧，Dhampir 不出现 sticker |
| 运镜档位倍率（中 1.3 / 近 1.5 / 远 0.55） | **YekiTrim** | 编译成 `scale` 关键帧 |
| 弹幕 8s 窗 / travel 公式 / `danmakuExitMs` | **YekiTrim** | Dhampir 只解析通用 ASS/SRT |
| 字体栈、颜色、字号、时长上限 | **YekiTrim** | 预设表留在 YekiTrim |
| 素材库 / 项目 / 账号 / 任务队列 | **YekiTrim** | |
| 渲染器 / wasm 包 / CLI | Dhampir | |

### 4.2 建议的目标 crate 图（名称可议）

```text
dhampir-timeline        schema + ProjectDoc + 文字/字幕/弹幕数据（不再含 edit / host_api）
   ├── dhampir-edit            EditOp + History
   ├── dhampir-effects         EffectSpec 类型 + REGISTRY + 校验入口（无 GPU）
   ├── dhampir-host-protocol   host_api DTO + Capabilities + precheck + HOST_API_VERSION
   └── dhampir-core            求值 + 渲染 + WGSL（依赖 timeline + effects）
            ├── dhampir-wasm   （依赖 core + media + host-protocol）
            └── dhampir-worker （依赖 core + media + host-protocol）
dhampir-media → dhampir-timeline
```

最小可行：先只拆 `dhampir-host-protocol` 与 `dhampir-effects`；`edit` 可以第二步。**依赖箭头必须保持无环**：host-protocol 只依赖 timeline（`Capabilities` 需要 `BlendMode`），不得依赖 core；effects 也不得依赖 core。`EffectSpec` 的类型定义随注册表一起搬到 effects crate；timeline 侧只留 `Effect { kind, params }` 数据与一个接受 catalog 的校验入口（可用 trait 或 `&[EffectSpec]`，但**默认值只能是 `dhampir_effects::REGISTRY`**）。

### 4.3 可机检的边界规则（建议写进守卫）

1. **业务词禁令**：`dhampir-*/src/**/*.rs` 的非注释代码里不得出现 `yekitrim_*` / `polish.toml`；类型名/字段名不得叫 `sticker`、`llm`、`segment`（注释与 docs 不管）。
2. **依赖方向**：`dhampir-timeline` 不得依赖 core / host-protocol；`dhampir-host-protocol` 不得依赖 core / wgpu；`dhampir-effects` 不得依赖 core。（`scripts/check-dep-graph.mjs` 扩表。）
3. **效果 kind 唯一字面量**：`spec_of(kind)` 之外不得有按 kind 字符串的 `match`/`if`；`Capabilities.effects` 必须由 registry 派生，不得由调用方传。
4. **host 导出闭环**：每个 `#[wasm_bindgen]` 导出必须出现在 `docs/host-api.md` 名单里；公开导出的返回体必须是 `host_api` 的命名 struct 或生成 `.d.ts` 里有类型（`json!` 只允许内部诊断）。
5. **schema 单一**：删 v1 后，`dhampir-*/src` 里不得再出现 `schema::Project`（tests/examples 例外，单独目录）。
6. **文档单一权威**：仓库里只能有一处写「真值方向」；其余文档引用它。旧句子（「出片权威 = 模板」「timeline.rs 是参照」）删掉。
7. **跨仓**：`check-dhampir-wiring` 增加「YekiTrim 的 effect id → Dhampir kind」映射覆盖检查（12/12 都要能落到 `REGISTRY`）；TS 生成物必须与 Rust 同步（diff 即红）。

### 4.4 与 FilmCraft 线的共享边界（写死，不做）

按总决策 `:8`（两条线不在同一条渲染/文档链上互相转译）、`:20`（不做旧版兼容/迁移/双格式双写）、`:22`（不让两条线共享时间线文档格式或做文档互转）：

| 共享（可以） | 不共享（禁止） |
|---|---|
| 阶段工作台外壳（路由/布局/导航） | `ProjectDoc` / `TimelineV2` / `.fcproj` 文档格式 |
| 素材库 / 账号 / 任务 / LLM 配置 | 特效注册表、evaluator、host protocol |
| 阶段预设（阶段设置、LLM 预设、用户偏好） | 任何 `.fcproj` ↔ Dhampir 文档的转换器 / 双写 |

共享的「预设」是独立的小 JSON（自带 version），**不得**把 `TimelineV2` 类型当公共类型 import 到 FilmCraft 适配器。FilmCraft 线只共享外壳/素材/预设——这是总决策，不是本审计的推论。

## 5. 分阶段方案（2–4 个月）

假设：1 名主程 + 1 名评审，周粒度；不改像素语义（golden 不变）。

| 阶段 | 周 | 内容 | 退出门槛 |
|---|---|---|---|
| P1 契约切分 | W1–4 | **S1** host 协议独立 + TS 类型；**S3 前半**：删 v1 schema / 死路径 | `cargo check --workspace --all-targets`、`check-dep-graph`、`api-surface` 绿；host API 仍 v7；golden 不变 |
| P2 效果单源 | W5–8 | **S2** `dhampir-effects` + `Capabilities` 派生 + 校验单一入口 | registry 测试；`Capabilities.effects` 由 registry 推导；无 kind 字符串分支；YekiTrim 映射 12/12 |
| P3 薄宿主 + 单求值器 | W9–14 | **S4** 清重复 JSON 拼装；**S5** DOM 预览改吃 `dhampir_project_frame`（先 spike） | 公开导出 0 个 `json!`；DOM 数值对拍一致；`engine.js` 语义函数删掉；只剩一个求值器 |
| P4 清场 | W15–18 | **S3 后半**：删 `render-core/timeline.rs`、模板 canvas 参照、旧文档句子；终验 | 行数/引用/门禁全过；单一权威表述 |

- **下限 2 个月** = 只做 P1+P2（S1–S3）。**上限 4 个月** = 含 S4/S5 与清场。
- 依赖顺序：S1 → S2（两者都动 host_api/effects 的边界，先切干净再单源）；S3 前半可与 S1 并行（不同文件）；S5 必须在 S4 之后（DOM 腿要吃 typed `FrameResult`）。
- 每个阶段的**退出门槛**都是「现有门禁 + 本轮新增门禁全绿 + golden 逐字节不变」；任何像素变化都必须另立 task 并先出测量。

## 6. 首批 3–5 个可实施切片（含验收判据）

| # | 切片 | 估时 | 依赖 | 一句话 |
|---|---|---:|---|---|
| S1 | host 协议独立 + TS 类型生成 | 1.5–2 周 | — | 把 `host_api.rs` 搬出 timeline，生成 `.d.ts` |
| S2 | 效果注册表单源 + 能力派生 | 2–3 周 | S1 | `dhampir-effects`，`Capabilities` 不再由调用方传 |
| S3 | 删旧语义路径（v1 schema + render-core timeline.rs） | 1–2 周 | S1（同周可并行） | 1,664 行 + 1,714 行的死代码 |
| S4 | 薄宿主：清 `json!` 手拼 | 2–3 周 | S1 | 把 12 个未类型化返回体换成 struct |
| S5 | DOM 预览腿改吃 Dhampir 求值器 | 3–4 周 | S4 | `dhampir_project_frame` → 删 `engine.js` 语义 |

### S1 — host 协议独立 + TS 类型（1.5–2 周）

- 范围：`crates/dhampir-timeline/src/host_api.rs`（2,006 行）→ 新 crate `dhampir-host-protocol`；把 `HOST_API_VERSION`、`Capabilities`、`precheck`、`gop_slices` 一起带走。wasm / worker / `scripts/api-surface.mjs` / `docs/host-api.md` 的路径引用同改。
- 生成 `schema/host-api-v7.d.ts`（用已有 `json-schema` feature 的 `schemars`，对照 `examples/emit_schema.rs`）。
- 验收：
  1. `cargo check --workspace --all-targets`、`cargo test --workspace` 绿；`node scripts/check-dep-graph.mjs`、`node scripts/api-surface.mjs` 绿。
  2. `docs/host-api.md` 的 `Version: 7` 与 `HOST_API_VERSION` 仍一致；31 个导出全部在名单里。
  3. 新 `.d.ts` 生成 + diff 门禁（`node scripts/timeline-contract.mjs` 同款「--write/--check」）；`host_api` 的键集单测（如 `host_api.rs:772-…` 的「只出现三个键」等）原样绿。
  4. JSON 输出**逐字节不变**：`node scripts/check-host-parity.mjs` / `node scripts/check-dual-end.mjs` 绿；golden 记录不改。

### S2 — 效果注册表单源 + 能力派生（2–3 周）

- 范围：把 `EffectSpec`/`EffectPipeline` 的类型（`schema.rs:605/629`）与实例表（`core/effects.rs:209`）搬到 `dhampir-effects`（纯数据、无 GPU）；`REGISTRY` 只留一份；`validate_project_doc(doc)` 不再收 `effects` 参数（内部用 `REGISTRY`）；`Capabilities::new` 不再收 `effects: Vec<String>`，从 registry 派生。
- 同时把 YekiTrim 的 `spec/effects.json` 中 `dhampir_rule.kind` 与 8 个 switch case 产出的 kind 做「全部能落到 Dhampir REGISTRY」的跨仓检查。
- 验收：
  1. 8 个 `validate_project_doc(doc, REGISTRY)` 调用点（wasm 3 + CLI 5）收敛到 1 个默认入口；grep 计数下降。
  2. 新测试：在测试用 registry 里加一条 dummy `EffectSpec`（同一条管线），`validate` 接受、`Capabilities.effects` 出现它、`render/timeline.rs` 不改一行（证明「加同管线特效只改注册表」）。
  3. `cargo test -p dhampir-core effects`、`cargo test -p dhampir-wasm`、`cargo test -p dhampir-worker` 绿；`node scripts/check-effect-registry.mjs` 仍 221 点全绿。
  4. 无像素变化：golden 记录 / `check-dual-end` / `check-preview-parity` 不变。

### S3 — 删旧语义路径（1–2 周）

- 范围：删 `crates/yekitrim-render-core/src/timeline.rs`（1,664 行；先把 `overlay_stops` 的契约正文挪进 Dhampir 文档）；删 v1 `schema.rs` 的 `Project`/`validate_project_with_effects`（1,714 行里大部分）与 `compose.rs:136 evaluate()`（先确认无外部使用者）。
- 验收：
  1. `rg 'render_core::timeline|timeline::overlay_stops'` 在 `crates/` 里零命中（`process/mod.rs` 的断言改写）。
  2. `cargo test -p yekitrim-render-core --lib`、`cargo check --workspace --all-targets` 绿；`python3 scripts/check_module_map.py`、`python3 scripts/check_module_boundaries.py` 绿。
  3. 删后 `cargo test --workspace` 里没有新增 skip；`node webui/scripts/check-overlay.mjs` 仍绿（它只对拍 engine.js ↔ 模板）。
  4. 计数证据：`yekitrim-render-core/src/timeline.rs` 从 1,664 → 0；`dhampir-timeline/src/schema.rs` 的 `pub struct Project` 命中 0（tests/examples 另计）。

### S4 — 薄宿主：清 `json!` 手拼（2–3 周）

- 范围：把 `timeline_host.rs` 的 12 个 `to_json(&serde_json::json!(…))` 返回体换成 `host_api` 的命名 struct；把两宿主重复的 `text_item_json` / `danmaku_item_json` / `text_style_json` 合并到 `host-protocol` 的 serde 类型。
- 验收：
  1. `timeline_host.rs` 的 `json!(` 54 → 只允许内部诊断（公开导出 0 个）；worker CLI 31 → 内部。
  2. 返回体 JSON 键集与当前**逐字节一致**（现有 key-set 单测 + `check-host-parity`）。
  3. `host_api` 的 23 个 struct 覆盖所有公开返回体；`host-api-v7.d.ts` 新增字段全部有类型。
  4. wasm 编译（`cargo check -p dhampir-wasm --target wasm32-unknown-unknown`）与 native `cargo check --workspace --all-targets` 都绿。

### S5 — DOM 预览腿改吃 Dhampir 求值器（3–4 周）

- 先做 1 天 spike：**没有 WebGPU 时 wasm 模块能不能只调求值函数**（`dhampir_project_open` + `dhampir_project_frame`；`frame` 在 `timeline_host.rs:2150` 只读 `PROJECT`，不碰 GPU）。若不能，另选：删 DOM 腿或冻结为「明确标注的近似」。
- 能行则：DOM 腿改为吃 `FrameResult` / `OverlayView`（`host_api.rs:541/519`），`engine.js` 只留「把值画成 DOM」的展示层；删 `cameraAt`/`stickersAt`/`subsAt`/`danmakuAt` 等语义求值。
- 验收：
  1. 同一帧 DOM 数值 == `dhampir_project_frame` 的 layers/overlay 数值（容差 ε 与现 13 条 parity 一致；先出测量）。
  2. `engine.js` 的语义函数数从现清单降到 0（只留绘制）；`webui/scripts/check-*.mjs` 的 13 条 parity 判据删到 ≤3 条（保留的必须是「DOM 画出来没」类）。
  3. 默认（不点按钮）预览也吃同一份 doc + 同一求值器；`dhampirMode` 不再是「可选」。
  4. `npm --prefix webui run build` 绿；`check-preview-engine` / `check-preview-audio` 绿。

## 7. 风险与对策

| # | 风险 | 概率 | 影响 | 对策 |
|---|---|---|---|---|
| R1 | crate 搬迁破坏跨仓守卫（`api-surface.mjs` 读路径、`check-dhampir-wiring` 读 `host_api.rs`、`docs/host-api.md` 名单） | 高 | 中 | 同一提交里改守卫路径；先 `pub use` 过渡一版；`api-surface` 仍绿才合并 |
| R2 | 拆 crate 导致 schema 版本/序列化变化 | 中 | 高 | S1/S2 只搬代码，不改字段；golden 逐字节比对；新增字段必须 `#[serde(default)]` |
| R3 | 删 `engine.js` / DOM 腿后，无 WebGPU 机器没有预览 | 中 | 中 | S5 先 spike wasm 求值；不行则保留「明确标注的近似」而不是删掉 |
| R4 | 删模板 canvas 破坏 `yekitrim polish preview`（`render/server.rs:47`）与黄金帧参照 | 中 | 中 | 先迁 preview 入口；模板冻结为 fixture 再删；`check-overlay` 等 30 条门禁改指向 |
| R5 | 效果注册表单源后老工程校验结果变化 | 中 | 高 | 冻结 registry 快照；S2 不改 bounds/defaults；只改「谁传表」 |
| R6 | host API 版本不等已不拦（`PolishPreview.vue:1614-1620`）导致漂移静默 | 中 | 中 | TS 类型 + 生成物 diff；`check-dhampir-wiring` 扩返回体键集 |
| R7 | 文档「权威」矛盾（§2.7）导致改错文件 | 高 | 中 | S3 同步清文档；加「单一权威」门禁 |
| R8 | 范围蔓延到 NLE 交互（task-4）或 FilmCraft 文档统一 | 中 | 高 | 本线只做边界/注册表/宿主；NLE 契约与 FilmCraft 由其他文档负责；禁止 `.fcproj` 转换器 |
| R9 | Dhampir 工作区脏（18 文件）混进重构提交 | 中 | 低 | 先记录基线（§1.1）；重构提交不碰路径串 |
| R10 | 迁移 DOM 腿后逐帧 wasm 调用性能下降 | 中 | 中 | 先量（现 7.0ms/帧 的实测口径见 `docs/yekitrim-integration.md`）；缓存/批量 |
| R11 | `dhampir-core` 的「零 `#[cfg]`」与 wasm 目标被破坏 | 低 | 高 | `check-core-purity` 留在 CI；新 crate 依赖不得带 native-only feature |

## 8. 验证办法

### 8.1 现有门禁（本轮已核，或已在仓库里）

- Dhampir：`cargo check --workspace --all-targets`；`cargo test --workspace`；`node scripts/check-dep-graph.mjs`；`node scripts/check-core-purity.mjs`；`node scripts/api-surface.mjs`；`node scripts/timeline-contract.mjs`；`node scripts/check-host-parity.mjs`；`node scripts/check-dual-end.mjs`；`node scripts/check-preview-parity.mjs`；`node scripts/check-capabilities.mjs`；`node scripts/check-cli.mjs`。
- YekiTrim：`python3 scripts/check_module_map.py`；`python3 scripts/check_module_boundaries.py`；`node scripts/check-dhampir-wiring.mjs`（105 项，本轮绿）；`node scripts/check-effect-registry.mjs`（221 点，本轮绿）；`node scripts/check-yekitrim-translator.mjs`（+ `--mutate`）；`node scripts/check-dhampir-drop-list.mjs`；`node webui/scripts/check-overlay.mjs` 等 13 条 parity；`npm --prefix webui run build`。
- 像素基线：`records/` 下的 golden 记录与 `cargo test -p dhampir-worker --test timeline`（2,537 行）等；本轮所有切片都要求它们**不变**。

### 8.2 需要新增的门禁（建议随切片落地）

| 门禁 | 守什么 | 落地切片 |
|---|---|---|
| `check-dhampir-boundary` | Dhampir 源码无 `yekitrim_*` / 业务类型词（非注释） | S1 |
| `check-host-protocol-ts` | `.d.ts` 与 Rust `host_api` 同步；31 个导出都有类型 | S1 |
| `check-effect-single-source` | `spec_of` 外无 kind 字符串分支；`Capabilities.effects` 由 registry 派生 | S2 |
| `check-schema-single-generation` | 无 `schema::Project` 生产引用 | S3 |
| `check-vocab-mapping` | YekiTrim 12 个 id 的产出 kind 全部在 Dhampir `REGISTRY` | S2 |
| `check-authority-doc` | 仓库里「真值方向」只出现一处 | S3 |

### 8.3 每切片的验收命令（照抄即可）

```bash
# Dhampir 侧
cargo check --workspace --all-targets
cargo test --workspace
node scripts/check-dep-graph.mjs && node scripts/api-surface.mjs
node scripts/timeline-contract.mjs
node scripts/check-host-parity.mjs && node scripts/check-dual-end.mjs
# YekiTrim 侧
python3 scripts/check_module_map.py && python3 scripts/check_module_boundaries.py
node scripts/check-dhampir-wiring.mjs
node scripts/check-effect-registry.mjs
node scripts/check-yekitrim-translator.mjs
node webui/scripts/check-overlay.mjs   # 及 check-caption-wrap / check-sticker-anchor / check-handheld / check-stage-backdrop
npm --prefix webui run build
```

## 9. 未决问题（需 lead / 用户拍板）

1. **crate 数量**：接受 5 → 7（host-protocol、effects；edit 可选）吗？还是先在 timeline 里用 module 边界？
2. **v1 `schema::Project` 能否删**：Dhampir 已发布 0.5.0（Apache-2.0，有外部用户可能）。「不兼容旧版」是总决策对 YekiTrim 说的，Dhampir 自己的版本政策（不兼容就 +1）是否允许删 v1？
3. **没有 WebGPU 时 wasm 求值能否加载**（S5 的 spike）：能则 DOM 腿改吃 `dhampir_project_frame`；不能则保留近似腿还是删掉？
4. **字幕/弹幕是否算 Dhampir 通用能力**：本审计倾向「算」；若拍板「不算」，`subtitle.rs`/`danmaku.rs`/`text_layout.rs`（约 3,900 行）要搬回 YekiTrim。
5. **effect 注册表数据放哪**：`dhampir-effects` crate 还是 timeline 内 module？中文 `label` 文案属于 YekiTrim，不能进 Dhampir。
6. **`view` / `render_hints` 的归属**：通用编辑器状态还是宿主私有（`extensions`）？
7. **YekiTrim effect id ↔ Dhampir kind 是否机器可读**：现在 5 个 rule + 8 个 case 手写；是否把映射收进 `spec/effects.json` 让门禁覆盖？
8. **模板 canvas 的删除时点**：`yekitrim polish preview` 仍用 `render/server.rs:47` 的 `INDEX_HTML`；要先迁这个入口。
9. **`HOST_API_VERSION` 的语义**：继续整数 +1，还是改用 semver？跨仓「版本不等不拦」后需要什么替代守卫？
10. **FilmCraft 共享「预设」的物理位置与 schema 归属**：需另立共享 schema（自带 version），不在本文件范围。

---

### 附：一句话交接

已确认：Dhampir 依赖方向干净、双宿主共享同一 core；问题集中在 `dhampir-timeline` 职责混装、效果注册表靠调用方传表、host 协议无 TS、YekiTrim 四份语义实现与默认 DOM 预览。下一步：lead 从 S1（host-protocol + TS）与 S2（effects 单源）里挑首批，拍板 §9 的 10 个未决项，然后进入实现。