# 精修片头片尾（外挂拼接 · 不参与精修）实装设计（2026-11-27）

> 口径（用户二次拍板，范围收窄）：
> **「只是对原片进行一个片头片尾（准备好的视频）添加上，不做也不参与任何精修的处理，当然预览时能看到效果就更好了。」**
>
> 上一版"卡片内事件 / 文字动效 / 模板"方案**作废**（那会把片头拉进精修语义），本文只解决：
> **把用户自己做好的成片视频，按顺序接到主片首尾，且不让任何精修内容碰到它。**
>
> 事实基线：2026-11-27 工作区（`08c183b9` + 未提交改动）。

---

## 0. 结论先行

这条链路今天**没有一处是通的**，而且四个断点分布在四个层：

| # | 断点 | 层 | 症状 | 性质 |
|---|---|---|---|---|
| A | 保存白名单漏 `intro_outro` | HTTP | 面板点保存回 `{"ok":true}`，磁盘不变 | 静默 |
| B | 片头素材没被拷进项目 | 素材 | 画面腿 DROP 掉片头 ⇒ 与音轨帧数不符 ⇒ 导出失败 | 报错但难懂 |
| C | **主片内容串到片头/片尾** | 转译 | 片头里叠出主片开头几秒的字幕/文字/贴纸/音效/运镜 | **静默且最伤** |
| D | BGM 从 0 铺满、`fade_out` 按源时长算 | 音轨 | 片头被垫上正片 BGM；收尾淡出点错位 | 静默 |
| E | 成片轨 / 预览都看不见片头 | 前端 | 用户无法确认"到底加没加" | 静默 |

**C 的根因可以用一条命令复现**（不需要 ffmpeg，纯 JS）：

```bash
node -e "import('./tools/polish-to-dhampir.mjs').then(m=>{
  const clips=[{source_start:0,source_end:0.5,source_kind:'asset',asset_id:'op'},
               {source_start:0,source_end:2.0},
               {source_start:0,source_end:1.0,source_kind:'asset',asset_id:'op'}];
  console.log(m.buildKeepRanges(60,[],false,clips,30));
})"
```

输出（实测）：

```
[ {start:0, end:15,  assetId:'op',   outStart:0  },   ← 片头
  {start:0, end:60,  assetId:null,   outStart:15 },   ← 正片
  {start:0, end:30,  assetId:'op',   outStart:75 } ]  ← 片尾
```

**三段的帧号域从 0 开始重叠**：源帧 0~14 同时命中「片头 / 正片 / 片尾」三段。
而下游的 `remapFrames` / `remapCueMs` / `remapEndFrame` / `placeKeyframe` / 逐帧运镜循环
**都遍历全部 `keepRanges`**（`tools/polish-to-dhampir.mjs:2297`、`:2360`、`:2519`、`:2588`、`:6017`），
于是主片 0~1.5s 的字幕、文字、贴纸、音效、运镜、抖动、缩放会被**原样复制**到片头（和片尾）图层上。

> ⚠️ 这条**未能在本机端到端复现**：本机 node 子进程 spawn `ffmpeg`/`ffprobe` 被沙箱拒（EPERM），
> 转译器走"探不到媒体"降级路径，片头被 DROP（`片头素材「op」读不出时长`），
> 所以 `translate()` 根本走不到拼接分支。上面那条 `buildKeepRanges` 复现的是**同一根因**的
> 帧号域重叠，不依赖媒体探测。端到端复验见 §5 的门禁（需有 ffmpeg 的环境）。

---

## 1. 现状审计（代码级）

### 1.1 已经写好的部分（不用重做）

| 能力 | 位置 | 状态 |
|---|---|---|
| 数据结构 `IntroOutroConfig { intro, outro }` | `crates/yekitrim-polish/src/project/config.rs:644-720` | ✅ |
| 入出点语义 `trim()`（负值夹 0 / `out<=0` 到结尾 / 越界夹） | 同文件 `:676` | ✅ |
| 拼进 EDL 的唯一入口 `edl_clips_with_intro_outro` | 同文件 `:1684` | ✅ |
| 画面腿（Rust 帧数推导） | `crates/yekitrim-polish/src/render/pipeline.rs:326-395` | ✅ |
| 音轨腿（逐段换音源，探不到流补静音） | `render/ffmpeg.rs:883` `assemble_audio_from_edl_sources` | ✅ |
| 转译器拼接 + 素材登记 | `tools/polish-to-dhampir.mjs:2114-2215` | ✅（但见 1.2 B/C） |
| WebUI 面板 | `webui/src/views/PolishView.vue:517-560` | ✅（但存不进去，见 1.2 A） |

### 1.2 四个断点

**A. 保存白名单**

`crates/yekitrim-server/src/api/polish/project.rs` 的 `polish_project_put_locked` 是逐字段白名单，
里面有 `canvas` / `stage` / `sticker` / `sfx` / `edl` / `elements` / `camera` / `bgm`，
**没有 `intro_outro`**。前端 `webui/src/api/polish.js:94` 的 `saveProjectPatch` 打的正是这个 PUT。

⇒ 今天只有手改 `polish.toml` 才能开片头片尾。函数自己的注释就写着这个形状的事故
（`project.rs:479-486` 那段 `bgm` 的教训："实现了但没人能打开"）。

**B. 素材没进项目**

`crates/yekitrim-polish/src/process/download.rs:160`：

```rust
let edl_asset_ids = assets::downloader::collect_edl_asset_ids(&config.edl.clips);
```

只收集 `[edl.clips]`，而片头片尾是**渲染时**才拼进去的（不在 `config.edl.clips` 里）。
转译器却去 `<项目>/assets/videos/` 找它（`polish-to-dhampir.mjs:2126-2160`）——
找不到就 `DROP`：`片头素材「op」在项目里没有拷贝……这一段不会出现在成片里`。

⇒ 画面少 I+O 帧、音轨按 I+M+O 拼 ⇒ `mux_checked` 拒（帧数/样本对不上）。
**表现是"导出失败"，不是静默**——但用户完全看不出是素材没拷。

⚠️ 而且**音轨那条腿不会报错**：`pipeline.rs:576` 的 `audio_of` 在项目里找不到拷贝时返回 `None`，
而 `None` 的语义是"**读主素材**"（`assemble_audio_from_edl_sources` 的缺省分支）。
于是那两段会"借"主片的声音——一旦帧数恰好对得上，成片就是
**"画面放着片头、声音还是正片开头"**，正是 `ffmpeg.rs:876-882` 注释里记录过的那个事故形态。
所以 B 必须在**素材入库**这一层修，不能指望合流断言兜底。

**C. 串味（见 §0 复现）**

除上面列出的五个遍历点，还有两处同源：

- `sourceFrameForOutput`（`:5865`）：从**输出帧**反查源帧，同样遍历全部区间 ⇒ 片头第 10 帧会被当成源第 10 帧；
- 逐帧运镜循环（`:6017`）：对每个输出帧，凡命中的区间都写一份 `x/y/scale/rotation` 关键帧。

⇒ 片头会被主片的相机状态机推拉、抖动、荷兰角、`FIT` 缩放全部覆盖一遍。**这已经不是"不参与精修"，而是"被精修得很彻底"。**

**D. BGM 与限幅**

`render/pipeline.rs:824` 的 `Ffmpeg::mix_bgm` 以 0 为起点、`-stream_loop` 铺满全片
（`ffmpeg.rs:607` 的注释写明循环在输入侧），`fade_out` 的位置按 `total` 算，而 `total` 取的是
**源时长**（`pipeline.rs:817` `let total = duration;`）——不是成片时长。开了片头之后：

- 片头被垫上正片 BGM（`[bgm]` 的 `fade_in` 也从片头开始算）；
- `fade_out` 落在源时长末尾 ⇒ 大约在片尾起点前后，**位置由素材长度决定，不是设计出来的**。

限幅 `apply_limiter`（`ffmpeg.rs:494`）是 `alimiter=limit=0.95:level=false`，**纯峰值限幅、不归一键响度**，
对片头原声基本透明——这一条可以保留（写进契约的"允许加工"清单）。

**E. 可见性**

- 成片轨：`webui/src/components/TimelineEditor.vue:1763` 的 `edlOn` 只看 `[edl.clips]`，
  拼出来的片头片尾不在里面 ⇒ 三块只显示中间那块；
- 预览：`PolishPreview.vue` 只播主视频，`metaDuration` 取 `config.duration`（源时长）。

**F. process 的片头渐入**

`process/mod.rs:2160` 的 `ensure_intro_fade_in` 给"最早段 start<0.5s"补一条黑场 `fade_in`。
开了片头之后，这 0.5s 落在**正片起点**（成片 I 秒处），观感是"片头播完又黑一下"。
这条不是片头的问题，但会被用户算在片头头上。

---

## 2. 契约：「不参与精修」的可测定义

先把这句话变成断言，后面每一条实现都对着它做：

| 维度 | 契约 | 允许的加工 |
|---|---|---|
| **像素** | 外挂段每帧 = 素材文件对应帧 | 等比适配画布（contain）、统一编码参数 |
| **图层** | 外挂段区间内，除 `main-*` 与 `voice-*` 外**零图层**；`main-*` 在该区间**无逐帧关键帧**（只有适配常量） | — |
| **声音** | 外挂段 = 素材自身音轨 | 全局峰值限幅（alimiter）、AAC 重编码、采样率统一 |
| **时间** | 成片 = I + M + O，三段**硬切** | — |
| **不触碰** | 字幕 / 弹幕 / 文字 / 贴纸 / 音效 / 运镜 / 抖动 / 转场 / 调色 / BGM / 闪避 | — |

⚠️ 一句话判据：**"把片头素材换成同长度的纯色视频，成片里那一段的图层结构与之前逐帧相同"** ——
只有底色变了，没有多出任何东西。这条可以直接做成门禁（§5 ①）。

---

## 3. 实装设计

### 3.1 A：保存通路（半天，含探针）

在 `polish_project_put_locked` 里加一支，形状照 `canvas`/`stage`/`edl`（整块 `serde_json::from_value`）：

```rust
// 片头 / 片尾（`[intro_outro]`）—— 项目设置第三个页签提交它。
// ⚠️ 漏了这一支 = "点了没反应、重开变回原样"（与 edl/elements 同一形状的事故）。
if let Some(v) = body.get("intro_outro") {
    cfg.intro_outro = serde_json::from_value(v.clone())
        .map_err(|e| err(StatusCode::BAD_REQUEST, format!("intro_outro 解析失败: {e}")))?;
}
```

配套探针单测（照 `polish_project_put_locked` 现有那批的写法）：

- PUT `{intro_outro:{intro:{asset_id:"op"}}}` ⇒ `polish.toml` 里出现 `[intro_outro.intro]`，`asset_id = "op"`；
- 同一次 PUT 不碰 `[segments]` / `[edl]`（逐字段白名单的语义）；
- 空 `IntroOutroConfig` **不写键**（`skip_serializing_if` 负责，R4：老工程逐字节不变）。

### 3.2 B：素材入项目（半天）

把片头片尾的素材 id 并进 `ensure_assets` 的收集：

```rust
// download.rs:160 附近
let mut edl_asset_ids = assets::downloader::collect_edl_asset_ids(&config.edl.clips);
// ⚠️ 片头/片尾的素材**不在** `[edl.clips]` 里（它们是渲染时拼的），
//    漏掉这一步的症状是：转译器在项目里找不到拷贝 ⇒ DROP 片头 ⇒ 帧数与音轨不符 ⇒ 导出失败。
for id in config.intro_outro.asset_ids() {          // 新方法，返回非空 id
    if !edl_asset_ids.contains(&id) { edl_asset_ids.push(id); }
}
```

`ensure_assets_should_run` 的判据同步扩一条（纯函数，配单测）：
`!segments.is_empty() || !collect_edl_asset_ids(edl).is_empty() || config.intro_outro.is_enabled()`。

⚠️ 别在转译器里加"回退到全局素材库"的兜底：那条腿只认项目内拷贝，是**故意的**
（`downloader.rs:622` 那条实测："删掉库里的素材后项目照样出片"）。兜底会把"素材没进项目"这个
可诊断的错误变成"换个机器就出不了片"。

### 3.3 C：隔离（核心，1–1.5 天）

**一个谓词，八个消费点。** 谓词只有一句：

```js
/// 这一段的画面/声音是否来自**主素材**（`assetId === null`）。
/// ⚠️ 外挂段（片头/片尾/用户插入的 b-roll）的 `start/end` 是**素材局部帧**，
///    与源帧号同域 ⇒ 任何"用源帧号去匹配区间"的地方都必须先过这一关。
const isMainRange = (range) => range.assetId === null;
```

| 消费点 | 位置 | 现在 | 改法 | 漏了会怎样 |
|---|---|---|---|---|
| `remapFrames` | `:2297` | 遍历全部区间 | 跳过 `!isMainRange` | 字幕/文字/贴纸/音效/特效**复制到片头** |
| `remapFrame` | `:2318` | 同上 | 同上 | 同上（只取第一个命中的调用点） |
| `remapEndFrame` | `:2340` | 同上 | 同上 | 事件结束帧被算到片头段上（时长错） |
| `remapCueMs` | `:2360` | 同上 | 同上 | 字幕/弹幕**跨段切分到片头** |
| `placeKeyframe` | `:2588` | 遍历全部区间 | 跳过 `!isMainRange` | 运镜/手持/抖动关键帧**写到片头层** |
| `sourceFrameForOutput` | `:5865` | 同上 | 同上 | 片头第 N 帧被当成源第 N 帧 ⇒ 相机状态错 |
| 逐帧运镜循环 | `:6017` | 同上 | 同上 | 同上，且逐帧写一份（更密） |
| 特效挂载 | `:6111` 前后 | 按区间挂层 | 同上 | shake/flash/fade 挂到片头层 |

**三个不动的地方**（改了会坏）：

1. `buildKeepRanges` **不能**给 asset 段另编一套帧号：`start/end` 同时是"素材内偏移"的基准，
   `source_in` 靠它换算（`:2559`）。要隔离就在**消费侧**过谓词。
2. `voice-*`（原声层）**必须保留** asset 段——那是片头自己的声音（`:6111`）。
3. 主画面层 `main-*` **必须保留** asset 段——那是片头自己的画面（`:2519`）。

> ⚠️ 为什么不在 `buildKeepRanges` 里给 asset 段加一个 `isAsset` 字段就够了？
> 因为**判据已经被写进 `assetId`**，再加一个字段就是第二个真源（迟早漂）。
> 谓词只读 `assetId`，与 `edlClipAssetId` 同一个来源。

### 3.4 C′：几何（外挂段用自己的尺寸适配画布）

现状：`FIT = SR.w / srcW`（`:5589`），`SR`/`srcW` 都是**主素材**的。
直接把它套到片头 = 按主片比例缩放片头 ⇒ 拉伸或裁切。

改法：给 asset 段单独算一次 contain：

```js
// 伪代码：asset 段用素材自己的 width/height（registerVideoAsset 已经探到，:1929）
const fitForAsset = (assetRec, canvasW, canvasH) =>
  Math.min(canvasW / assetRec.width, canvasH / assetRec.height);
```

- 该值写成 asset 层的**基础 `transform.scale`**（不是关键帧），并配一个居中位移；
- 保留黑边（`render_hints.background` 已有清屏色机制，`bg_mode=color` 那条路）；
- 探不到素材尺寸时**按画布尺寸当源**（与现有 `stage` 的降级口径一致，并打 NOTE）。

⚠️ 这条只影响外挂段；主片的 `FIT` 一个字节不动（R4）。

### 3.5 D：音频窗口（半天）

BGM 只覆盖正片：

```
成片：  [0, I)  片头（原声）      [I, I+M)  正片（原声 + BGM + 音效）      [I+M, I+M+O) 片尾（原声）
BGM：            ✗                                 ✓                                 ✗
```

`mix_bgm` 加两个参数（`offset_secs`、`span_secs`），实现是给 BGM 那一路挂 `adelay` +
`atrim`，并把 `fade_in`/`fade_out` 的基准从 0 改成 `span`：

- `fade_in` 从 `I` 起算（片头一结束就起音乐，这是想要的观感）；
- `fade_out` 到 `I+M` 收（不在片尾里拖尾）；
- `duck_expr` 的段落仍然按 `segments` 算（片头不属于任何 segment，天然不参与闪避）。

⚠️ `assemble_audio_from_edl_sources` 里 asset 段**已经有自己的音轨**（`:883` 的注释：
"画面放了 1.5 秒片头、声音还是正片开头那 1.5 秒"就是没接这个的后果）——别重复处理。
⚠️ `mix_sfx` 不动：它的 `time` 走 `remapFrames`，隔离之后片头区间自然没有音效。

### 3.6 E：可见性（1 天）

**成片轨**：`edlBlocks` / `edlOn` 之前先拼一次（与 Rust 同源的前端派生）：

```js
// webui/src/polish/edl.js 新增
// ⚠️ 与 Rust `edl_clips_with_intro_outro` 同一条推导：前端只做展示，不做渲染决策。
function withIntroOutro(edl, introOutro) { /* 头尾各插一项，transition_in = null */ }
```

- 三块分别标「片头 / 正片 / 片尾」，外挂段用 `.edl-block.asset` 已有角标样式（`:150` 的 `sourceKind`）；
- 块宽 = 时长 × 比例；点击块 ⇒ 定位/预演（§3.7）；
- ⚠️ **`edlOn` 的判据要跟着改**：开了片头但 `[edl.clips]` 为空时，成片轨也该出现（否则"开了片头却什么都没有"）。

**错误可见化**（这一条比 UI 更值钱）：现在所有失败都只在 `tracing::warn`。改成三层：

1. **保存时**：面板校验（素材存在 / 时长探得到 / 出点>入点），实时红字；
2. **导出前**：预检一次，缺素材直接拒绝启动并给出"把 xxx 放进素材库"的具体路径；
3. **导出后**：把转译器的 `DROP`（`intro_outro` 那两条）回传到 WebUI 的任务日志（现有任务日志面）。

### 3.7 预览（P1，可选）

**第一档（P0 附带，半小时）：预演按钮。** 面板上「▶ 预演片头 / 片尾」= 在预览舞台里单独播那一段
（第二个 `<video>`，播完回到原画面）。零时钟风险，用户能确认"我做的那段对不对"。

**第二档（P1，0.5–1 天）：连播。** 播放头在 0 时先播片头 → 切主视频 → 主视频结束播片尾：

- 主时钟仍是主 `<video>`；片头/片尾是"前置/后置状态"；
- 字幕/弹幕/贴纸/文字在片头/片尾区间**一律不绘制**（它们本来就是源时间内容，隔离后在成片里也不存在，
  预览必须同口径，否则"预览有、成片没有"）；
- 总时长显示 = 成片时长（I+M+O），播放头位置换算 = `I + 主视频位置`（有 EDL 时走 `edlOutStart`）；
- 已知坑：seek 跨段、双 video 音频切换、`ended` 与 rAF 时钟的竞态。

⚠️ 预览**不引入**底座预览 API（成本远高于收益，另立项）。

### 3.8 F：与 process 的边界

`ensure_intro_fade_in` 增加一条前置：`if config.intro_outro.intro.is_enabled() { return false; }`。
理由：片头已经自带淡入的话，正片起点再补一条黑场就是"片头播完又黑一下"。
`intro_fade_seeded` **不置位**（用户关掉片头后仍能拿回默认渐入）。

---

## 4. 分期

| 期 | 内容 | 代价 | 交付判据 |
|---|---|---|---|
| **P0** | A 保存 + B 素材入库 + **C 隔离** + C′ 几何 + D BGM 窗口 + E 成片轨/错误 + F | **2–2.5 天** | 手改 TOML 与面板两条路都能出片；片头区间零非 main 图层；`mux_checked` 通过 |
| **P1** | 预览预演（+ 连播） | 0.5–1 天 | 预览能看片头；总时长 = 成片 |
| **P2** | `fit = contain\|cover` 可配、片头→正片叠化（0.4s） | 各半天 | — |

**明确不做**：卡片内文字/动效/模板/纯色卡/卡片专属音乐（上一版方案，作废）、
卡片里再剪多素材、底座改动。

---

## 5. 门禁与验收

新 `scripts/check-intro-outro-isolation.mjs`（照 `scripts/check-yekitrim-translator.mjs:4799`
的 `checkIntroOutro` 夹具写，用 ffmpeg 造真媒体）：

**夹具**：主片 2s（60fps 或 30fps，与门禁一致）、片头 1s、片尾 1s；
主片 0~2s 里放：字幕 1 条、文字元素 1 条、贴纸 1 条、音效 1 条、运镜 1 条（`zoom=近`）。

| # | 断言 | 钉的是 |
|---|---|---|
| ① | 片头区间 `[0, I)` 内，除 `main-*`/`voice-*` 外**零图层** | C 隔离（字幕/文字/贴纸） |
| ② | 片头区间内零 `sfx` 图层 | C 隔离（音效） |
| ③ | 片头 `main` 层的 `keyframes` 里**没有** `scale != fit` / `rotation != 0` | C 隔离（运镜/抖动/荷兰角） |
| ④ | 正片 `main` 层的关键帧数 **> 0**（运镜仍落在正片上） | 防"一刀切把正片也关了" |
| ⑤ | 片尾区间 `[I+M, I+M+O)` 同样满足 ①②③ | 片尾不是只修片头 |
| ⑥ | 成片总帧数 = I + M + O（硬切，无重叠） | 时间轴 |
| ⑦ | 用纯色片头替换真片头，图层结构**逐帧相同**（只差底色） | §2 的一句话判据 |

⚠️ 拿不到 ffmpeg 时这条门禁**返回 0 项**（SKIP），**不是通过**——`gate.mjs` 的 SKIP 口径。

其余：

| 判据 | 命令 | 断言 |
|---|---|---|
| 保存落盘 | `cargo test -p yekitrim-server` | PUT `intro_outro` 后 TOML 有键；空配置不写 |
| 素材入库 | `cargo test -p yekitrim-polish` | `ensure_assets_should_run` / 收集函数含 intro/outro |
| 出片对账 | 真出片一次 | `mux_checked` 通过（帧数与解码样本对账） |
| 前端 | `npm --prefix webui run build` + `node scripts/gate.mjs --changed` | 成片轨三块 |

---

## 6. 风险清单

| # | 风险 | 症状 | 对策 |
|---|---|---|---|
| R1 | 白名单再漏键 | 保存回 ok、值没写 | 每键一条探针（已发生一次） |
| R2 | 隔离是**八个消费点** | 漏一个 = 某一类内容串到片头，不报错 | 门禁 ①~⑤ 覆盖四类（字幕/文字/贴纸/音效/运镜） |
| R3 | 帧域重叠是"一对多"设计的副产物 | 在 `buildKeepRanges` 里乱改会把重放/冷开场弄坏 | 只改消费侧；`buildKeepRanges` 的行号/口径不动 |
| R4 | `FIT` 用主片尺寸套外挂段 | 片头被拉伸/裁切 | 每素材单独 contain；主片路径零改动 |
| R5 | 素材帧率/分辨率与主片不同 | 片头掉帧或错位 | 底座 per-asset 时基已有（`:1929`）；门禁加一条 25fps 片头 |
| R6 | 片头无音轨 | `assemble` 补静音（已有）；若期望"有声音"会困惑 | 面板提示"这段素材没有音轨" |
| R7 | 预览连播时钟 | 预览 21.5s、成片 19.2s | 总时长/播放头走同一条派生；门禁对拍 |
| R8 | BGM 窗口改动的边界 | 正片 BGM 淡入晚 1.5s（观感变化） | 归入"片头不参与"的预期；写进 release note |
| R9 | 素材缺项目拷贝 | 画面腿 DROP、音轨腿**静默借主素材**（`None` 分支） | B 修根因；导出前预检再加一道（§3.6） |

---

## 7. 一句话

**片头片尾不是"再加一种效果"，而是"在精修管线外面接两段不归它管的东西"**：
把保存与素材两条断路接上（A/B），在**八个消费点**上守住"源帧号只匹配主素材段"（C），
给外挂段一套自己的几何与音频边界（C′/D），最后让它在前端看得见（E）。
做完之后，`[intro_outro]` 就真的只是"首尾各挂一段视频"，别的什么都不碰。
