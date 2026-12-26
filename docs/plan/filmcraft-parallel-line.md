# FilmCraft 并行线验证与接入方案

> 日期：2026-12-25 ｜ 共享任务：task-3 ｜ 作者：filmcraft-scout
> 唯一写入：`docs/plan/filmcraft-parallel-line.md` ｜ 状态：Phase 0 审计完成；Day 0 已复核（2026-12-25，§12，未改代码）
> 总决策：`docs/plan/dual-track-editor-refactor-2026-12-25.md`

## 0. 结论摘要

**建议给 FilmCraft 线一个 3–4 周、1 人 16–22 人日的时间盒 spike；它是可行的第二编辑器候选，但现在还不足以替代 Dev 线。** 先按 §4 的 gate 验证；任何关键 gate 失败就 no-go，Dev 线照常推进。

- 本机 `filmcraft-cli 0.21.1` 的无头链路已复现：新建 `.fcproj`（schema 19）→ 建序列 → 导入并放置片段 → 导出 H.264（90 帧，1,786,961 B，640×360@30，0.55 s）。详见 §1.1。
- FilmCraft Web 是同一 egui 引擎的 wasm 构建；`?host=parent` 的 postMessage 宿主桥和 `data-host="page"` 同页模式都在 v0.21.1 文档中。但宿主桥要求**同源**，宿主模式**不恢复 OPFS**，且 Web 构建**全单线程**（§1.2）。
- 它能覆盖编辑器、轨道时间线、关键帧/特效、字幕轨、文字/形状图形与 `.fcgt` 模板；**没有**原生弹幕轨、贴纸/emoji 素材库、图片图形层、账号/项目归属、任务队列/路径安全、封面设计器（§1.4、§2）。这些要么留在 YekiTrim 外壳，要么必须 fork。
- **最大未验证点不是编辑器，而是媒体通路**：`.fcproj` 只存媒体路径、不嵌媒体；Web 编辑在浏览器里，服务器 CLI 出片在服务器上。宿主 `filmcraft:open` 有 512 MiB 单文件上限（§1.2）。第 1–2 周先打通“同源 URL 取媒体 → Web 编辑 → 服务器 CLI 导出”，失败即 no-go。
- **版本必须钉住**：本机 0.21.1 写 `schema_version: 19`（CLI 实测 + v0.21.1 标签文档 `docs/project-files.md:11`）；GitHub main 的文档已写 v22（0.21.0 之后的版本）。拿 main 文档当 0.21.1 现状会做错。spike 期间只认 tag `v0.21.1`，不追 main。

## 1. 现状证据

### 1.1 本机安装与无头冒烟（2026-12-25 实测）

- 安装目录 `D:\Sinsa\app\ArtCraft\FilmCraft`：`filmcraft-cli.exe` 103,257,456 B，`filmcraft.exe` 143,834,992 B；另有 OFL 字体许可文件。
- `filmcraft-cli.exe --version` → `filmcraft-cli 0.21.1`。
- `filmcraft-cli.exe commands --json` → **748** 条命令。主要族：`graphics 83`、`timeline 58`、`file 57`、`clip 57`、`sequence 51`、`edit 39`、`captions 23`、`export 19`、`effects 16`、`masks 12`、`lumetri 8`、`tts 7`。
- 无头链路（系统临时目录，未写仓库）：

| 步骤 | 参数 | 结果 |
|---|---|---|
| 生成测试片 | ffmpeg testsrc2 640×360@30 + sine，3 s | `test.mp4` 329,368 B |
| 新建项目 | `file.newProject {{name:"spike"}}` | revision 2 |
| 建序列 | `file.newSequence {{name:"S", width:640, height:360, fps:30}}` | sequence 7 |
| 导入 | `file.import {{paths:[test.mp4]}}` | items [8]，errors [] |
| 存盘 | `--save-as project.fcproj` | 4,296 B；`schema_version=19`、`generator="FilmCraft 0.21.1"`、`format="filmcraft.project"` |
| 放置 | `timeline.place {{item:8, track:"V1", time:0}}` | clips [10,11] |
| 导出 | `file.exportMedia {{format:"h264", wait:true}}` | job 1；**90 frames**；**1,786,961 B**；`render_fps 162.83`；`seconds 0.5527`；`encoder "software"`；`offlineMedia []` |
| 探测 | `filmcraft-cli probe out.mp4` | MPEG-4，H.264 High 640×360@30，YUV420 8-bit；AAC 48 kHz 2 声道 |
| 再存盘 | `--save project.fcproj` | 5,662 B（含片段） |

> 这是 3 秒 640×360 的冒烟，**不能当 1080p 性能基线**；真正基线见 §4 / §7。

**实现注意**：`run` 的 JSONL 必须是 UTF-8 **无 BOM**。PowerShell 旧语义的 `Set-Content -Encoding utf8` 带 BOM 时，`filmcraft-cli run` 报 `line 1: expected value at line 1 column 1`；改无 BOM 后同一脚本成功。适配器要自己写无 BOM JSONL（或走 stdin），不依赖终端编码。

### 1.2 FilmCraft v0.21.1 文档事实（均按 tag v0.21.1）

引用格式：`docs/web.md:34` 等是 tag 内文件的行号，链接指向 GitHub 的 tag blob。

**Web 与宿主桥**

- Web 是同一引擎 + egui UI 编到 `wasm32-unknown-unknown` 的静态站；媒体留在用户机器；没有服务端代码（[docs/web.md](https://github.com/storytold/filmcraft/blob/v0.21.1/docs/web.md)）。
- 宿主桥：`?host=parent` 用 postMessage，消息为 `filmcraft:ready / open / save / dirty / failed`（[packaging/web/README.md:78-95](https://github.com/storytold/filmcraft/blob/v0.21.1/packaging/web/README.md#L78-L95)）；要求**同源 iframe**（:80）；`filmcraft:open` 的 bytes 超过 **512 MiB** 会拒绝（:87）；宿主模式**不打开 demo、不从上次访问恢复（无 OPFS snapshot）**（:92）；FilmCraft 没有账号名，所以没有 `?author=`（:156）；信任面：host 模式页面与 FilmCraft 同文档，页面脚本可驱动应用；host 传来的文件按不可信输入处理（:164-167）。
- 跨域 iframe 可用（:69），但没有宿主桥；无服务端代码、没有账号/权限。
- 同页模式：`data-host="page"` 在 canvas 上启用，DOM CustomEvent 同款消息（:102 起）；同样只建议自控页面使用。
- Web 限制：**全单线程**（[docs/web.md:60](https://github.com/storytold/filmcraft/blob/v0.21.1/docs/web.md#L60)）；帧任务在 UI 线程 24 ms/40 ms 预算内执行（:48）；桌面需要线程的命令在 Web 报错（:63）；Blob 384 MiB LRU（:70）；文件最长 4 GiB 可进 OPFS（:80）。必须测 60 s 1080p 而不是只看 demo。
- 服务要求：`.wasm` 用 `application/wasm`，开 gzip/Brotli；HTTPS 或 localhost 才有 WebGPU；不要求 COOP/COEP（packaging/web README 的 Required server settings）。
- Release 资产（GitHub API v0.21.1，50 条）：`filmcraft-web-0.21.1.zip` 23,528,275 B；`filmcraft-0.21.1-windows-x64-portable.zip` 122,961,678 B。

**项目、图形、字幕**

- `.fcproj` 是 UTF-8 JSON，v0.21.1 写 `schema_version: 19`（[docs/project-files.md:11](https://github.com/storytold/filmcraft/blob/v0.21.1/docs/project-files.md#L11)）；**媒体以路径引用，不嵌入**（:21）；读到比自身新的 schema 会**整份拒绝**（:87）；有迁移、自动保存、崩溃恢复、效果预设等（同文件）。
- 图形（graphics）：graphic clip 里有 **text / shape layer**，逐字符样式、pins/响应式时间、roll/crawl、渐变填充、`.fcgt` 模板与字幕升级为 graphic（[docs/graphics.md:221,279](https://github.com/storytold/filmcraft/blob/v0.21.1/docs/graphics.md#L221)）；`graphics.newFromFile` 是导入图片/视频并“放到 playhead 上方，作为独立 clip”，且文档明说 **graphics 还没有 media layers**（:112）；**Not yet** 包括 graphics 内媒体层、逐层 blend mode 等（:298）。`graphics` 命令 83 条。
- 字幕：**caption track**（不是 danmaku），caption 在同一 track **不重叠**（[docs/captions.md:19](https://github.com/storytold/filmcraft/blob/v0.21.1/docs/captions.md#L19)）；有 23 条 `captions.*` 命令，支持 SRT/VTT/SCC 等导入导出、样式、烧录（:25 起）。
- 命令面：`effects` 16 条、`masks` 12 条、`lumetri` 8 条、`export` 19 条（`commands --json` 实测）。
- 成熟度：README `Status` 明说 **alpha**：feature breadth ≈86%、ready for real work ≈56%（[README.md:296-299](https://github.com/storytold/filmcraft/blob/v0.21.1/README.md#L296-L299)）；许可 MIT OR Apache-2.0（LICENSE-MIT / LICENSE-APACHE，另有 ATTRIBUTION / OFL 字体许可）。

### 1.3 YekiTrim 现状（本轮读到的源码事实）

> 行号基准：`e10c84b5`（dev，2026-12-21）。2026-12-25 并行 Dev 线 S3 删了 `timeline.rs` 并让 `types.rs` 行号平移（Event 93→99 等）；核对旧引用请走 `git show e10c84b5:<path>`。

| 领域 | 现状与证据 |
|---|---|
| 文档模型 | `polish.toml` 是事件列表。`crates/yekitrim-render-core/src/types.rs:93` `pub enum Event` 共 12 个变体：Sticker(:95)、Camera(:142)、Shake(:248)、Flash(:259)、Blur(:270)、Vignette(:280)、HueShift(:290)、Noise(:301)、Pulse(:311)、Overlay(:323)、Sfx(:347)、Element(:368)。没有轨道/片段/关键帧结构。 |
| 轨道 | 6 条 lane 只是显示/渲染开关：`crates/yekitrim-polish/src/project/config.rs:1144-1162`（Subtitles/Danmaku/Camera/Sticker/Effects/Sfx）；`StageLanes` 在 :1203。 |
| 弹幕 | `DanmakuStyle`（types.rs:1205；`offset_secs` 字段 :1255、默认 -3 在 :1299）；渲染输入 `Danmaku`（:1869）；`render/server.rs:536` 读 `data/danmaku.json`；出片写 `dhampir-danmaku.ass`（`render/dhampir.rs:1332`）。没有逐条编辑/拖拽的 clip。 |
| 贴纸 / emoji | `crates/yekitrim-polish/assets/emoji_catalog.json` **881** 条；`emoji_taxonomy.json` 6 个维度（emotion 21 / intensity 3 / action 24 / object 22 / usage 12 / tone 3）。贴纸索引 `crates/yekitrim-polish/src/assets/sticker_index.rs`；素材库位置 `docs/file-layout.md:42,81-82`。 |
| 图片层 | `Event::Element.kind` 只有 `text` / `sticker`（types.rs:372-381），没有 image 事件。只有封面的 `cover.image`（`project/config.rs:723`）。 |
| LLM | 提示词是配置字段：`llm.toml` 的 `[llm.links.detect.prompt]`（`webui/src/views/SettingsView.vue:334-370`）；`crates/yekitrim-core/src/config/types.rs:969-974` 另有一组 ScatteredConfig 的 system_prompt / prompt_template。**没有具名预设**：`preset` 在 `crates/yekitrim-llm` 与 `crates/yekitrim-polish/src/llm` 命中 0。 |
| 账号 / 项目归属 | 账本 schema v8（`crates/yekitrim-service/src/db.rs:29`）；`ProjectRow.owner_id`（db.rs:133）；`find_owned`（`service/projects.rs:266`）；`project_scope`（`server/scope.rs:69-75`）。 |
| 任务队列 | `crates/yekitrim-server/src/jobs.rs`（1761 行）：三档 JobClass（Light 无闸门 / Medium=3 / Heavy=2，:57-74）；每账号活动 12、全服 64、每分钟建 60（:85-95）；资源键互斥；`JobSpec` :185。 |
| 路径安全 | 三道防线：`server/scope.rs:237` `EXTRA_PATH_FIELDS` 2 项（`source`、`cover.image`）；`server/api/config.rs:178` `PROJECT_PATH_KEYS` 9 项；消费侧 `polish/cover.rs:1122` `ensure_within`。 |
| 封面 | `polish/cover.rs` 2009 行；图层 id `bg / frame / filter / title / fx:*`（:463-468）；`CoverConfig.image`（config.rs:723）。封面是 HTML/CSS + Takumi，不走 Dhampir。 |
| 前端 | `webui/src/views/PolishView.vue` 3908 行、`webui/src/components/TimelineEditor.vue` 3924 行（read 工具 totalLines），当前是事件/泳道式编辑器，不是 clip 时间线。 |

### 1.4 能力对照（FilmCraft 0.21.1 vs YekiTrim）

| 能力 | FilmCraft 0.21.1 | YekiTrim 现状 | 判断 |
|---|---|---|---|
| 编辑器 / 时间线 | 序列、轨道、clip、修剪/滚动/滑移/变速/剃刀、嵌套、标记、撤销 | 事件列表 + 六条 lane | 采用 FilmCraft；不转译回 `polish.toml` |
| 特效 / 关键帧 | effects 16、masks 12、lumetri 8、关键帧、转场 | 事件式特效（Shake…Pulse 等）+ 运镜；无通用关键帧模型 | 用 FilmCraft 的；YekiTrim 39 档文字动效需映射或放弃 |
| 字幕 | caption track 23 命令；SRT/VTT/SCC 导入导出；烧录；样式 | 字幕文件 + `SubtitleStyle`；`data/subtitles.json` 编辑 | SRT 可迁；字幕编辑可试 FilmCraft caption track |
| 图形 | 文字/形状 layer、逐字符样式、pin、响应式时间、roll/crawl、`.fcgt`、渐变 | `Element(kind=text/sticker)` + 39 档文字动效 | FilmCraft 覆盖图形；动效预设映射是缺口 |
| 原生弹幕轨道 | **无**（文档无 danmaku；caption 不可重叠） | `DanmakuStyle` + `data/danmaku.json` + `dhampir-danmaku.ass` | **缺口**；需 fork 或另做 overlay |
| 贴纸 / emoji 库 | **无**（文档无 sticker/emoji；可导入图片 clip） | 881 emoji + 6 维分类；贴纸索引/库 | **缺口**；素材库/选图留 YekiTrim，图片以 clip 导入 |
| 图片层 | 可导入图片为独立 clip / `graphics.newFromFile`；graphic 无 media layer | 无 image 事件（只有 `cover.image`） | FilmCraft 部分覆盖；用 clip 做图片层原型 |
| LLM 预设 | 无 | 只有按链路 prompt 字段，没有具名预设 | **两边都没有**；新共享契约，不是现成复用 |
| 账号 / 项目归属 | 静态站，无账号、无 server | users / projects / `owner_id` | 归 YekiTrim 外壳 |
| 任务队列 / 路径安全 | 无；CLI 可读本地任意路径 | JobManager + 三防线 | 归 YekiTrim 外壳；`.fcproj` 路径要额外校验 |
| 封面 | 无封面设计器；可 `render` 截帧 | cover.rs 图层栈 + Takumi | 留 YekiTrim，不进 spike |
| 文档格式 | `.fcproj` schema 19 | `polish.toml` + `data/` | **不共享、不互转** |

## 2. 问题

**P1 文档模型不能互转。** YekiTrim 是事件列表，FilmCraft 是 clip/track/keyframe。任何双向同步都会制造第二个转译器和第二份真源，违反总决策“两条线不在同一条渲染/文档链上互相转译”“不双格式双写”（`docs/plan/dual-track-editor-refactor-2026-12-25.md:8-16`）。适配器只能**单向编译输入**：从片段、字幕、弹幕、素材生成 `.fcproj`；生成后 `.fcproj` 是 FilmCraft 线唯一真源，不回写 `polish.toml`。

**P2 缺口必须明确归属（不是“以后再说”）：**

| 缺口 | 现状 | 建议归属 |
|---|---|---|
| 原生弹幕轨道 | FilmCraft 无；caption 不可重叠（captions.md:19） | **fork**（或 lead 明确豁免“出片后再叠 ASS”） |
| 贴纸 / emoji 素材库 | FilmCraft 无；YekiTrim 有 881 emoji + 贴纸索引 | YekiTrim 资产服务；FilmCraft 只接收图片 clip |
| 图片层 | YekiTrim 无 image 事件；FilmCraft 可导入图片为 clip | 适配器用图片 clip 原型；是否要“图层”语义另议 |
| LLM 预设 | 两边都没有具名预设（YekiTrim 只有按链路 prompt） | 共享外壳的新契约，需要 task-4 / task-2 对齐 |
| 账号 / 项目归属 | FilmCraft 无；YekiTrim 有 owner_id + Scope | YekiTrim 外壳 |
| 任务队列 / 路径安全 | FilmCraft 无；YekiTrim 有 JobManager + 三防线 | YekiTrim 外壳 + `.fcproj` 路径校验 |
| 封面 | FilmCraft 无封面设计器 | 留 YekiTrim（Takumi） |

**P3 媒体通路（第一优先验证）。** `.fcproj` 媒体只存路径（docs/project-files.md:21）；Web 的媒体读取发生在浏览器内存/OPFS（docs/web.md:70,80），服务器 CLI 导出读的是服务器文件系统。宿主 `filmcraft:open` 可以送 bytes，但单文件上限 512 MiB（host README:87）；`window.filmcraft.importUrl(url, name?)` 在 web.md 的 agent/test API 里，但文档明确标 “(tests)”。因此“浏览器里看到视频”不等于“服务器能导出”；必须在第 1 周用真实样本验证（同源 URL + Range / proxy / 上传 三选一）。

**P4 版本 / schema 漂移。** 0.21.1 写 v19；main 文档写 v22（“0.21.0 之后”的下一版）；读到更新 schema 整份拒绝（project-files.md:87）。若不 pin，按 main 文档写字段会写出 0.21.1 不认识的文档。spike 全程锁 tag `v0.21.1`，并记录 web zip / CLI 的 sha256。

**P5 Web 性能边界。** 全单线程（web.md:60）；24 ms/40 ms 的 UI 线程帧预算（:48）；需要线程的命令在 Web 报错（:63）；384 MiB Blob LRU（:70）；4 GiB OPFS 上限（:80）。所以 Web 只用于编辑预览，出片走服务器 CLI；必须用 60 s 1080p 样本测，不用 3 s 640×360 的冒烟当性能。

**P6 Rust egui 的 UI 边界。** Web 版是同一套 egui UI（不是 Vue/DOM）：不能复用现有 Vue 组件、主题、i18n、无障碍；iframe 里的键盘快捷键要用户点进 iframe 才生效（host README:68）。缓解：把它当黑盒 iframe，不为了样式去 fork；给用户验收的 UI 门槛；Dev 线保留。

**P7 信任面。** host 模式页面与 FilmCraft 同文档（host README:166）；host 送来的文件不可信（:167）；`.fcproj` 是用户可改 JSON，里面有媒体路径。若直接把这个 JSON 交给 `filmcraft-cli`（748 条命令、可读写本地文件），就是任意文件读取/写入面。必须做路径白名单和命令白名单，不能把浏览器可调的任意 command 暴露给服务端。

**P8 宿主持久化。** 宿主模式不从上次访问恢复（host README:92）；`filmcraft:save` 不只保存工程，还带导出、字幕、schema backup 等（:88）；桥里没有 revision 字段。宿主必须自己存文件、维护 revision/冲突、用 `filmcraft:dirty` 做离开提示；否则会静默丢稿。

## 3. 目标边界

### 3.1 本轮边界（Phase 0）

- 只写本文件；未改代码、未提交、未改其他 agent 的文档。
- 未下载 Web 包、未启动浏览器 spike、未测性能。下面所有“可做”都是下一步计划。

### 3.2 FilmCraft 线（spike 假设）

- **定位**：与 Dev 线并行的实验性精修编辑器；只有 go/no-go 通过后才谈产品化。
- **文档**：FilmCraft 线自己的 `<clip>/filmcraft/project.fcproj`（schema 19，pin v0.21.1）。**不与 Dev 线 `polish.toml` 共享格式或互转**；无旧工程迁移、无双写。
- **引擎**：编辑 = `filmcraft-web 0.21.1`（同源静态托管 + iframe host bridge）；出片 = `filmcraft-cli 0.21.1`（服务器子进程）。**预览与导出同一 `.fcproj`、同一引擎版本**。
- **外壳**：账号/会话、项目归属、素材库（贴纸/emoji/字体）、LLM 配置（含未来预设）、任务队列、路径安全、封面全部由 YekiTrim 外壳提供。FilmCraft 只负责“编辑 + 求值 + 导出”。
- **不碰**：`yekitrim-render-core`、`yekitrim-polish`、`tools/polish-to-dhampir.mjs`、Dhampir 文档/渲染；不新增 Dhampir 业务类型。
- **默认关闭**：没有 feature flag 就没有入口。

### 3.3 非目标

- 全量 NLE 交互重写、旧路由兼容、`polish.toml` 迁移、双格式双写、两条线的文档互转。
- 本轮不 fork FilmCraft，不实现原生弹幕轨（只给结论与估算）。
- 不把封面/账号/任务队列搬进 FilmCraft。

## 4. 3–4 周时间盒 spike（分阶段方案）

**规模**：1 名工程师，15–20 个工作日（预算 16–22 人日，含 20% 缓冲）。**Day 0 先测 Dev 线同素材基线**，否则“比现在快/慢”没有判据。

| 时间 | 工作 | 产出 | Gate（通过才继续） |
|---|---|---|---|
| Day 0（0.5 天） | pin `v0.21.1`：记录 web zip / CLI sha256；保存 tag 文档；用同一素材测 Dev 线出片基线 | 版本锁 + 基线 | 没 pin 不进入 |
| Week 1（4.5 天） | 同源托管 web dist；iframe `?host=parent`；接 `filmcraft:ready/open/save/dirty/failed`；adapter 存 `.fcproj` + revision；新项目→打开→加文字→保存→刷新重开 | 嵌入往返原型 | **G1**：5/5 往返；schema=19；保存后重开不丢；dirty 提示可见 |
| Week 2（5 天） | `filmcraft-cli --project … export`（或 `run` 的 `file.exportMedia`）接 JobManager；日志落文件/取消杀树/超时；`.fcproj` 路径校验；媒体桥（URL/Range、proxy 或上传） | 服务器出片 + 安全 | **G2**：3/3 1080p 60s H.264+AAC；≤1.5× Dev 基线；20/20 越界拒绝 |
| Week 3（4 天） | SRT→caption track；200 条弹幕原型（graphics 文本 clip，或 fork 结论）；2 张 PNG 贴纸；图片 clip；共享素材 / LLM 预设契约 | 能力原型 + fork 结论 | **G3**：字幕导入可出片；贴纸/图片可出片；弹幕有量化结论（无解则写清 fork 代价） |
| Week 4（2–3 天） | 性能矩阵（冷/热启动、打开、seek、内存、导出）；go/no-go memo；fork 成本 | 决策报告 | **G4**：见下；不通过就 no-go |
| 缓冲 | 20% | | |

**硬规则**：Week 1 的宿主/媒体通路或 Week 2 的 G2 失败 → **立即 no-go**，不要拖到弹幕 fork。G3 的弹幕若只能 fork 且 > 时间盒 → 记录后 no-go/等预算。

### 4.1 Gate 的通过标准（建议阈值，lead 可在 Day 0 调整）

**G1（嵌入往返）**：连续 5 次：从测试片段创建/打开工程 → 在 iframe 里加一条文字（`graphics.newText`）→ 保存 → 刷新页面 → 从服务器重新打开，`graphics.list` 仍能看到该文字；磁盘 `schema_version=19`；`filmcraft:save` 的 saveAs 语义与宿主保存记录一致；无未捕获错误。

**G2（服务器出片 + 安全）**：
- 60 s 1080p30 H.264+AAC 样本，3 次全部成功；`filmcraft-cli probe` 核对 1920×1080 / 30 fps / 60 s ±1 帧 / 有音轨；`offlineMedia []`。
- 墙钟 ≤ 1.5× Dev 线同素材同设置的 Dhampir 出片时间（3 次中位数）。
- 20 个恶意 `.fcproj`（绝对路径、`..`、UNC、盘符、符号链接逃逸）20/20 被拒绝；只允许白名单命令；他人项目 404；取消后无残留 `filmcraft-cli` 进程。

**G3（能力原型）**：
- 一条 20 cue 的 SRT 通过 `captions.import` 进入 caption track，能保存、能出片。
- 2 张 PNG 贴纸 + 1 张图片 clip 能放进轨道并导出。
- 30 s / 200 条弹幕样本：能给出可编辑/可导出的路径，记录项目大小、创建耗时、导出耗时；若只能 fork，给出按文件/模块的改动面与 15–25 人日估算。
- 若图片/贴纸透明度不可用，写明（docs/graphics.md 的 Not yet 含 blend mode；alpha 需实测）。

**G4（性能与体验，建议）**：localhost 新浏览器缓存首次可交互 ≤15 s（热启动 ≤5 s）；打开 60 s 1080p 工程 ≤10 s；seek 到任意点 p95 ≤500 ms；60 s 工程浏览器 tab 内存 ≤1.5 GB；导出 G2 达标。用 Chrome + `filmcraft.info()` 记录 backend/compositor。阈值在 Day 0 与 Dev 线基线一起定。

> 所有阈值都是**建议值**，不是既成事实；测完把原始数字写进 go/no-go 报告，不能只写“通过”。

## 5. 适配器边界与 feature flag

### 5.1 拓扑（推荐）

```
YekiTrim WebUI（Vue 外壳：登录/项目/素材/设置）
├─ Dev 线（不动）：PolishView → polish.toml → 转译器 → Dhampir
└─ FilmCraft 线（feature filmcraft-line，默认关）
      ├─ /filmcraft/ 静态站（filmcraft-web 0.21.1，同源）
      │    └─ iframe ?host=parent ←postMessage→ host-bridge
      └─ yekitrim-server 的 feature-gated filmcraft 适配器
           ├─ 文档：<clip>/filmcraft/project.fcproj + meta.json
           ├─ 校验：schema 19、路径白名单、revision
           ├─ 素材桥：YekiTrim 素材/源视频 → Web / CLI
           └─ 导出：filmcraft-cli 0.21.1 子进程（JobManager）
共享外壳：users/projects、asset dirs、llm.toml、jobs.rs、scope.rs
```

### 5.2 边界规则

1. **文档边界**：`.fcproj` 只属于 FilmCraft 线；不修改、不回写 `polish.toml`。适配器可以**只读**阶段事实（`clip.mp4`、字幕、`data/danmaku.json`、片段时长等）单向生成 `.fcproj`；生成后只在 `.fcproj` 上编辑。
2. **代码边界**：新逻辑放 `yekitrim-server` 的 feature-gated `src/filmcraft/` 模块（先不新增 crate，避免动 7-crate 依赖图；规模大了再抽）；只依赖 `yekitrim-service` / `yekitrim-core` 的公共 API，**不依赖** `yekitrim-polish` / `yekitrim-render-core`。这两个 Dev 核心目录里不能出现 `filmcraft` 字样（用现有边界脚本加一条门禁）。
3. **所有权边界**：`/api/filmcraft/*` 必须走现有 auth + `Scope`/`project_scope`（`scope.rs:69`）做 owner 校验；任务带 `owner_id`，`/api/jobs` 按 owner 过滤（`ProjectRow.owner_id` 是唯一依据，db.rs:133）。管理员豁免按既有规则。
4. **路径边界**：`.fcproj` 是用户输入。每次 CLI 调用前解析 JSON 中所有路径字段，canonicalize 后必须落在允许根（项目根 / 共享素材只读）。拒绝绝对路径、盘符、UNC、`..`、符号链接逃逸；复用 `yekitrim_core::tenant`（`jail_join` / `ensure_within`）。不要只靠 `Path::is_absolute()`（Windows 上 `/etc/passwd` 会漏，见 scope.rs:241-251）。允许根由适配器持有，不让浏览器传。
5. **任务边界**：导出走 `JobManager`（`jobs.rs`）：建议 `JobClass::Heavy`（或专门档位）、资源键 `filmcraft:<clip>`；`wait_start()` 后才起子进程；stdout/stderr 落 `data/logs` 文件，**不能管道**（现有渲染链路同款教训）；取消 = 杀进程树；超时；失败路径清临时文件。任务创建要过 `MAX_ACTIVE_PER_OWNER` / `MAX_CREATE_PER_MINUTE`（jobs.rs:85-95）。
6. **保存边界**：`filmcraft:save` 带 `name / saveAs / bytes`，还可能是导出、字幕、schema backup（host README:88）。按 `saveAs` + 扩展名/已知名字分类：project 存 `.fcproj`，其它存 `filmcraft/saves/` 或丢弃；所有名字 sanitize。宿主维护 revision（`If-Match`，冲突 409）。host 模式没有 OPFS 恢复（:92），离开页面用 `filmcraft:dirty` 提示。
7. **素材 / LLM 边界**：贴纸/emoji/字体库仍由 YekiTrim 资产服务（`Owner` / `asset_dir`）管理；LLM 提示词/模型仍读 `llm.toml`。适配器给 FilmCraft 的只是“解析好的素材路径 / 已选图片”；不让 FilmCraft 自己扫素材库，不把 `emoji_catalog` 复制进工程。
8. **封面边界**：封面仍由 `cover.rs` 负责；FilmCraft 只在需要时提供一帧（`filmcraft-cli render --seconds … --out …`），不迁移图层栈。
9. **默认关闭**：见 5.3。

### 5.3 分支与 feature flag

- **Git**：从 `dev` 拉 `filmcraft/spike`（或 `feature/filmcraft-line`）；只在分支上做，不合并 `dev`、不提交 `main`。spike 结束只把报告/测量数据合并回文档。
- **Cargo feature**：`yekitrim-server` 增加默认关闭的 `filmcraft-line`，门控 `src/filmcraft/`、`/api/filmcraft/*` 路由与能力位；`yekitrim-cli` 可转发（仅本地 dev）。不开 feature 时编译产物与今天一致：不增依赖、不增路由、不增静态文件。
- **运行时**：`<data>/filmcraft.toml`（新文件，不改 `config.toml` schema）`enabled=false`；或仅 dev 用 `YEKITRIM_FILMCRAFT=1`。`/api/health` 增加 `filmcraft: {{compiled, enabled, version, schemaMax}}`（参照 `cover_static`）。
- **前端**：仅 capability=true 时显示入口；默认 PolishView 不变。入口路由（`/p/:pid/edit` 或阶段工作台内）待 task-2 的文档决定，**本轮不实现**。
- **回滚**：关 feature 即可；数据只在 `<clip>/filmcraft/`，可整体移除；不影响 `polish.toml` / Dhampir。

### 5.4 适配器 API 草案（命名未定，需与 task-4 契约对齐）

| 端点 | 作用 | 关键约束 |
|---|---|---|
| `GET /api/filmcraft/capability` | 能力位 | 需登录；不泄露路径 |
| `POST /api/filmcraft/projects` | 由片段生成 / 打开 `.fcproj` | `project` + `clip` 经 `Scope`；不存在时建空工程并导入 `clip.mp4` |
| `GET /api/filmcraft/projects/:id/document` | 返回 `.fcproj` bytes | 支持 `If-None-Match` / rev |
| `PUT /api/filmcraft/projects/:id/document` | 保存 | `If-Match` revision；大小上限；schema=19；路径校验；原子写 |
| `POST /api/filmcraft/projects/:id/export` | 创建导出任务 | JobManager；首版只允许固定 h264 设置；owner 校验 |
| `GET /api/filmcraft/projects/:id/media` | 同源媒体 URL | 需 cookie；只读；Range；走现有 `jail_existing` 语义 |

**不做**：不把 `window.filmcraft.execute` 的任意 command 暴露成服务端 API；不把 FilmCraft 的 command id 当通用 RPC。适配器只调用自己白名单内的命令/参数。

### 5.5 文件与状态

- `<clip>/filmcraft/project.fcproj`：编辑唯一真源（schema 19）。
- `<clip>/filmcraft/meta.json`：只存 YekiTrim 侧的映射（clip、源文件指纹、revision、创建时间、pin 的 FilmCraft 版本/schema）。**不是第二份文档**。
- `<clip>/filmcraft/saves/`：从 `filmcraft:save` 来的非工程文件（导出、字幕、backup）。
- 状态：未创建 → 已打开 → 已修改（dirty）→ 已保存 → 导出中 → 导出成功/失败。保存冲突 409 时返回当前 revision，由宿主提示。

## 6. 成本估算

> 以下为**估算**，不是承诺；假设 1 名熟悉 Rust/axum + 浏览器调试的工程师，测试机与 60 s 1080p 样本可用；不含 UI 设计重做。

| 工作 | 人日 |
|---|---:|
| Day 0：pin、sha256、tag 文档、Dev 基线 | 1 |
| Week 1：同源托管 + host bridge + 文档存储 + revision | 4–5 |
| Week 2：CLI 导出 + JobManager + 路径校验 + 媒体桥 | 4–5 |
| Week 3：字幕 / 弹幕 / 贴纸 / 图片原型 | 4–5 |
| Week 4：性能测量 + go/no-go 报告 | 2–3 |
| 缓冲（约 20%） | 3–4 |
| **合计** | **16–22** |

后续（不在时间盒内）：

- 原生弹幕轨 fork：**15–25 人日**（要改 format / project / render / UI，并处理 schema 与回归）；若上游不接受，这是长期分叉成本。
- 每次上游 release：adapter 侧 0.5–2 人日（pin bump + 回归）；有 fork 后 2–5 人日/次（估算）。
- 直接授权费：0（FilmCraft 是 MIT OR Apache-2.0）；需保留 NOTICE / ATTRIBUTION / OFL 字体许可并加到 `THIRD-PARTY-NOTICES.md`。
- 传输：`filmcraft-web-0.21.1.zip` 23,528,275 B（解压 29 个条目；zip 内 deflate 后 wasm 23,420,622 B）。**实测** `filmcraft_web_bg.wasm` 69,985,540 B、`filmcraft_web.js` 197,234 B；官方 HOSTING.md / packaging/web README 写的「约 13 MB、压缩 5 MB」与 0.21.1 实际包不符（§12.1），预算按实测值。静态资源同源托管，无额外云服务。
- 未计入：产品设计、UI 重做、无障碍、长期维护。

## 7. Fork 边界

### 7.1 只做 adapter 的部分

- 账号/会话/项目归属/配额（复用 YekiTrim users/projects）。
- 任务队列（JobManager）、路径安全（scope + tenant + .fcproj 白名单）、日志/取消/超时。
- 素材库（贴纸/emoji/字体）与 LLM 配置；封面（cover.rs/Takumi）。
- 阶段事实 → `.fcproj` 的**单向编译**；SRT → caption track；图片 → clip；导出调度。
- 编辑器/时间线/特效/字幕/图形/导出引擎本身：用 FilmCraft 现成命令，不 fork。

### 7.2 必须 fork 或推动上游的（按优先级）

1. **原生弹幕轨道**：FilmCraft 没有 danmaku 概念（docs 全文无 danmaku），caption track 的 caption 不可重叠（captions.md:19），装不下滚动弹幕。需要新 track 类型 + schema + 渲染 + UI；不能只靠 adapter 伪装成普通 caption。**这是最大 fork 候选**。
2. **贴纸/emoji 素材库语义**：FilmCraft 没有素材库/选图/emoji 分类。若只把已选图片导入成 clip，adapter 可做；若要在 FilmCraft 内浏览 881 条 emoji 并按 6 维选，则要 fork/上游。
3. **图片层/透明/混合**：图片可以独立 clip 导入（graphics.newFromFile）；但 graphics 内的 media layer、per-layer blend mode 在 “Not yet”（graphics.md:298）。若需要“图形内的图片层”或高级混合，fork 或降需求。
4. **媒体 URL 桥**：若 `filmcraft.importUrl` 不是稳定接口/不能带 cookie，需要上游小改或 host 侧上传/代理（adapter 优先；未必要 fork）。
5. **其它**：字幕轨能否承载 YekiTrim 字幕样式/LLM 校正结果；如不能，保留 YekiTrim 字幕链或 fork。

### 7.3 Fork 纪律（若 go）

- 从 `v0.21.1` 建 fork，分支名如 `yekitrim/filmcraft`；不追 main，按需 rebase。
- 优先提 upstream PR；patch 保持小而可测；每个 patch 带测试。
- **schema**：fork 若加弹幕轨道，必须自己声明 schema 版本（不要假装成上游 v22；上游 0.21.0 之后是 v22）。fork 的 .fcproj 只由 fork 的 Web/CLI 读写，不与上游/Dev 线互读。
- 许可：MIT OR Apache-2.0；保留 `LICENSE-MIT` / `LICENSE-APACHE` / `NOTICE` / `ATTRIBUTION.md` 与字体 OFL；在 YekiTrim 的 `THIRD-PARTY-NOTICES.md` 登记。
- 升级：记录 upstream commit；每个 release 重跑 gate；fork 补丁清单单独维护。

## 8. 风险与缓解

| 风险 | 证据 / 触发 | 缓解 | Gate |
|---|---|---|---|
| 版本/schema 漂移 | 0.21.1 v19 vs main v22；新 schema 拒绝（project-files.md:87） | pin tag + sha256；读前检查 schema；不追 main | G1 |
| alpha 成熟度 | README:296-299（86% / 56%） | 时间盒；只验核心场景；不承诺全量 parity | — |
| Web 单线程性能 | web.md:48,60,63,70,80 | Web 只编辑；出片走 CLI；60 s 1080p 实测；超阈值 no-go | G4 |
| 媒体通路断 | .fcproj 只存路径；512 MiB 上限（host:87） | Week 1 验证 URL/Range；proxy；上传 | G1/G2 |
| 路径逃逸 / 任意读 | .fcproj 是用户输入；CLI 748 commands | 白名单根 + canonicalize；只调白名单命令；不暴露通用 RPC | G2 |
| 宿主丢稿/冲突 | host 模式无 OPFS（:92）；save 多文件（:88）；桥无 revision | 宿主存 revision；dirty 提示；保存分类；备份 | G1 |
| Rust egui UI | Web 是同一 egui（不是 Vue/DOM） | iframe 黑盒；不改 UI；用户验收；失败则 no-go | G3/G4 |
| fork 维护 | 弹幕轨要改 format/render/UI | 尽量 adapter；fork 后 patch series + upstream 优先 | — |
| 许可/字体 | MIT OR Apache-2.0 + OFL 字体 | 保留 LICENSE/NOTICE/字体许可；THIRD-PARTY-NOTICES | — |
| 测量偏差 | 3 s 640×360 冒烟不等于 1080p | 固定样本/机器/设置；3 次中位数；报原始数据 | G4 |

## 9. 验证办法

### 9.1 本轮已做（证据）

- `filmcraft-cli --version`、`commands --json`、无头冒烟（§1.1）；按 tag 核对官方文档；YekiTrim 源码 grep/read 行号（§1.3）。
- **Day 0 复核（2026-12-25，lead）**：已下载 web zip、解压并逐条核对官方 tag 引用；按附录 A 复跑冒烟，数字与 §1.1 一致（§12）。未改代码。
- 未做：未在浏览器里跑宿主桥（G1）、未做性能测量、未改代码/未跑仓库门禁。

### 9.2 Spike 测量协议

- 样本：固定 60 s 1080p30 H.264/AAC；G3 另用 30 s / 200 条弹幕与 20 cue SRT。
- 环境：同一台 Windows 机器、同一 Chrome 版本；记录 CPU/磁盘、`filmcraft.info()` 的 backend/compositor；冷/热缓存分开记。
- 每项 3 次，报中位数和全量；失败也留日志。
- 输出验证：`filmcraft-cli probe out.mp4`；ffprobe 核对帧数/时长/音轨；与 Dev 线同素材出片对比墙钟。
- 记录：首次可交互、打开项目、seek p95、内存 RSS、导出墙钟、输出大小、并发、失败重试。
- 3 s 640×360 的冒烟只用于“链路存在”，不用于性能结论。

### 9.3 失败即 no-go

- Week 1 G1 或 Week 2 G2 不过 → 停。
- Week 3 弹幕无可行路径且 fork 估算超时间盒 → 不 go。
- Week 4 性能低于阈值 → no-go。
- 任何路径逃逸/越权 → 立即停并修，未修好不得 go。

### 9.4 实现后要跑的仓库门禁（下一阶段）

- 新增 feature-gated 模块/路由后：`cargo check --workspace --all-targets`、`cargo test -p yekitrim-server`、`python3 scripts/check_module_map.py`、`python3 scripts/check_module_boundaries.py`、`npm --prefix webui run build`（若动前端）。
- 新模块要登记 `docs/module-map.json` + `AGENTS.md`；新路由要过 `scripts/route_manifest.py`。

## 10. 未决问题

1. **媒体通路选型**：同源 URL + Range、host 上传（512 MiB 上限）、还是服务器 proxy 文件？Week 1 必须先测。谁提供带 cookie 的 Range 端点？
2. `window.filmcraft.importUrl` 被文档标为 “(tests)”——能否依赖？不能的话是否推动上游加稳定接口？
3. **弹幕**：必须 fork 原生轨道，还是 lead 接受“FilmCraft 出片后另叠 ASS”的例外？默认按“不豁免”走（否则违反“预览与出片同一求值器”）。
4. **LLM 预设**：目前两边都没有具名预设。数据模型（prompt / model / params / stage / schema 版本）、存储位置、归属谁？需与 task-4 / task-2 对齐。
5. **阶段工作台入口**：FilmCraft 入口在 `/p/:pid/edit` 还是阶段工作台的一个 tab？等 task-2 的文档。
6. **字幕编辑归谁**：用 FilmCraft caption track 做精修字幕，还是保留 YekiTrim 字幕链？LLM 校正结果怎样进入？需要产品口径。
7. **版本策略**：spike 期间锁 v0.21.1；go 后追 0.22 的 v22 schema 还是继续 fork 0.21.1？需要 lead 拍板。
8. **性能阈值**：G4 的 15 s / 10 s / 500 ms / 1.5 GB 只是建议；需 Day 0 的 Dev 线基线和 lead 确认。
9. **fork 归属**：若 fork，谁维护、多久同步一次、是否向上游贡献？许可与字体归档谁审？
10. **封面**：保留 YekiTrim Takumi 是否足够？FilmCraft 只提供“导出帧”是否要接？
11. **Web 包实机验证**：已下载并解压 web zip（§12），尚未在浏览器里跑；实际 host bridge、中文界面字体、浏览器兼容要在 Week 1 真跑。

## 11. 交接

- **已完成**：task-3 调研与本文档（§1–§10）；lead 复核（§12）与 Day 0 pin、冒烟复跑。
- **未完成**：spike 本身——未开浏览器、未测性能、未改代码；G1 待做。
- **下一步**：Week 1 G1（§12.4）：同源静态托管 web 包 → iframe `?host=parent` → 接 ready/open/save/dirty/failed → 5/5 往返。
- **阻塞**：无。用户 2026-12-25 指示继续 FilmCraft 线。
- **关键决策**：不共享文档格式；适配器单向编译；默认 feature flag 关闭；弹幕是 fork 候选；媒体通路是首个 gate。

## 12. Lead 复核与 Day 0 钉住（2026-12-25）

用户 2026-12-25 指示「继续 FilmCraft 线的开发」，本线从 Phase 0 转入 Day 0 / Week 1 验证。

### 12.1 文档复核结论

- **YekiTrim 行号**：§1.3 的行号与 `e10c84b5`（dev，2026-12-21）逐条对上。并行 Dev 线 2026-12-25 的 S3 删了 `timeline.rs` 并让 `types.rs` 行号平移（Event 93→99、DanmakuStyle 1205→1239、Danmaku 1869→1903）；这是基线切换，不是文档错误。
- **官方 tag 引用**：`docs/web.md:60` 单线程、`:48` 24/40 ms、`:63`、`:70` 384 MiB、`:80` 4 GiB；`docs/project-files.md:11` schema 19、`:21` 媒体只存路径、`:87` 新 schema 拒绝；`docs/graphics.md:112` graphics 无 media layers、`:298` Not yet；`docs/captions.md:19` caption 不重叠；`README.md:296-299` alpha 86% / 56%——全部对上。main 的 `docs/project-files.md:11` 确为 `schema_version: 22`。
- **数字复核**：CLI `--version` 0.21.1、`commands --json` 748、web zip 23,528,275 B、portable zip 122,961,678 B、release 50 个资产、emoji 881 条都对。
- **更正**：0.21.1 web 包内 `filmcraft_web_bg.wasm` 实测 **69,985,540 B**（zip 内 deflate 23,420,622 B）；HOSTING.md / packaging/web README 的「13 MB / 5 MB」是旧数字（§6 已改）。
- **补充**：`TimelineEditor.vue` 的真实路径是 `webui/src/components/TimelineEditor.vue`。

### 12.2 Pin（v0.21.1）

| 资产 | 大小 (B) | SHA-256 |
|---|---:|---|
| `filmcraft-web-0.21.1.zip` | 23,528,275 | `76ac2218397c3a1452dd3b9c7f434be1040820e9d4eff0d6c25f272276200854` |
| `filmcraft-cli.exe`（本机安装） | 103,257,456 | `00ea846ffb5b6a473e0dec8440e46145674f809d2a97f9676415ffcc8fc7f0a5` |
| `filmcraft.exe`（本机安装） | 143,834,992 | `f046f3089e2e84e6b75926e6b9d325cdfff9989be329d7d807fb02b03ff78916` |

- 来源：<https://github.com/storytold/filmcraft/releases/tag/v0.21.1>（tag `v0.21.1`，release id 471832001）。
- web zip 解压 29 个条目：`index.html` 5,077 B、`filmcraft_web.js` 197,234 B、`filmcraft_web_bg.wasm` 69,985,540 B，另有 `HOSTING.md`、`NOTICE`、`LICENSE-MIT/APACHE`、13 份 OFL 字体许可；带 `_headers` / `.htaccess`。
- 本机安装为 CLI 0.21.1（同一 tag），安装目录 `D:\Sinsa\app\ArtCraft\FilmCraft`。
- 下载包与解压只落系统 TEMP（`.workbuddy/` 下 Node 写入 EPERM，未改 ACL）；仓库只记哈希。

### 12.3 冒烟复跑（2026-12-25，lead，TEMP）

按附录 A 复跑：

| 项 | 结果 |
|---|---|
| 测试片 | ffmpeg testsrc2 640×360@30 + sine，3 s → 329,368 B |
| newProject / newSequence / import | revision 2 / sequence 7 / items [8]，errors [] |
| save-as project.fcproj | 4,294 B |
| timeline.place | clips [10,11] |
| file.exportMedia h264 wait | 90 帧；1,786,961 B；`encoder=software`；`render_fps 158.16`；`seconds 0.569`；`offlineMedia []` |
| 保存后 project.fcproj | 5,660 B；`schema_version 19`、`generator "FilmCraft 0.21.1"`、`format "filmcraft.project"` |
| probe | MPEG-4 / H.264 (High) 640×360@30 / YUV420 8-bit；AAC 48 kHz 2 声道 |

### 12.4 下一步（Week 1 G1）

1. 用 TEMP 解压的 `filmcraft-web-0.21.1/` 起同源静态站（`.wasm` 用 `application/wasm`；无 COOP/COEP 要求）。
2. 宿主页 iframe `?host=parent`，接 `filmcraft:ready / open / save / dirty / failed`，把 `save.bytes` 落回 `.fcproj` 并维护 revision。
3. G1：连续 5 次 新建→打开→`graphics.newText`→保存→刷新→重新打开→`graphics.list` 仍有该文字；schema 19 不变。
4. 然后先验媒体通路（`.fcproj` 只有路径）：同源 URL + Range 首选，512 MiB host 上限是备选。

### 12.5 Week 1 G1 第一次尝试与阻塞（2026-12-25）

- 已备（未入仓，TEMP）：Node 静态站 + 宿主页（同源 iframe `?host=parent`，自动 5 轮 `graphics.newText → graphics.list → file.save → 重载 iframe → 重开`，末轮 `sequence.inspect` 断言 5 条文字都在）；`/auto` 200、`/state` 正常。
- Chrome 阻塞：`workspace-write` 下 Chrome 157 headless 启动即 `FATAL mojo/.../platform_channel.cc:112 拒绝访问 (0x5)`（`--single-process` 同）。`danger-full-access` 审批两次（120s / 600s）超时无答复。
- CUA 阻塞：`cua.getApp("Chrome")` 授权 `APP_ACCESS_TIMED_OUT`（未重试）。
- Firefox 阻塞：headless 启动后立刻 exit 0（只打印 headless 提示），`--screenshot` 120s 超时；`/state` 没有收到任何 `/auto` 日志。
- 结论：当时 **G1 未执行，不计通过**。当天稍晚权限策略改为 `danger-full-access` 后重试通过（§12.6）。

### 12.6 G1 通过（2026-12-25，danger-full-access 下重试）

- 环境：权限改为 `danger-full-access`（不再弹审批）后，Chrome 157 headless + SwiftShader 正常启动（CDP 9333），导航到 TEMP 的自动宿主页 `/auto`。`filmcraft.info()`：backend `Gl`、compositor `cpu`、`threads:false`、`crossOriginIsolated:false`、webcodecs `avc/vp9/av1`。
- 自动 5 轮（run tag `G1-091931`）：每轮 `graphics.newText {text, seconds:2}` → `graphics.list` 见该文字 → `file.save` → 收到 `filmcraft:save`（name `project.fcproj`，saveAs false）→ 宿主落盘 → iframe 重载 → 新 `filmcraft:ready` → 重新打开最新 doc。
- 结果：revision 1→6；doc 5660→21403 B（逐轮 8750 / 11689 / 14927 / 18165 / 21403）；5 次 save 全 `saveAs:false`；末轮 `sequence.inspect` 找到 5/5 文字（present 5、missing []）；无 uncaught exception / console error。
- 整页刷新：`Page.navigate` 到 `/`（host.html，非自动轮次）→ ready → 从服务器重开 → `sequence.inspect` 仍含 `G1-091931-0..4` 5/5。
- 最终文件 schema_version 19、generator FilmCraft 0.21.1、format filmcraft.project；sha256 `31d8ca859e3dcf86677bbe415e1fffa3529763254e1526b1638a1c75e315e11e`。
- G1 判据映射：连续 5 次往返 ✓；schema 19 ✓；saveAs 语义一致（5 次都保存当前文件）✓；无未捕获错误 ✓。iframe 重载与顶层重载两种都验过。

### 12.7 媒体通路：同源 URL + relink 可行（2026-12-25）

**问题**：Web 打开 doc 后 `media.status {item:8}` → `status:"missing"`（路径 `test.mp4` 相对 doc 目录，但浏览器没有磁盘）；`filmcraft.files()` 只有 `/projects/project.fcproj`。Web 端 `file.exportMedia` 报 `cannot build the 1-thread pool`（单线程编码器；导出仍走服务器 CLI）。

**验证过的步骤**（Chrome headless + CDP）：
1. 把 `test.mp4` 放到同源 `/filmcraft/test.mp4`。
2. `filmcraft.importUrl(url,'test.mp4')` → `{items:[23], paths:['/files/test.mp4']}`；虚拟文件表出现 `/files/test.mp4`，新 item 23 online。
3. `media.relink {item:8, path:'/files/test.mp4'}` → `relinked:[8]`, `remaining:[]`；item 8 online（identity 校验通过：fingerprint `477a7530ee79d1e4`、size 329368）。
4. 保存 → doc 的 `media.File.path` 写成 `/files/test.mp4`；CLI 把它解析成 `C:\files\test.mp4` → missing。**浏览器虚拟路径不能直接交给 CLI**。
5. 宿主侧归一化：把 `/files/test.mp4` 换回相对 `test.mp4`，并把 `test.mp4` 放到 doc 同目录 → CLI `media.status` online。
6. `project.delete {items:[23]}` 可删 importUrl 留下的重复 item（返回 `{items:1}`，不动 item 8/时间线）；再重载：importUrl 得新 id（24）→ relink → delete 24 → 保存 → 再归一化。
7. CLI `file.exportMedia` 成功：90 帧、1,850,296 B、`offlineMedia []`、H.264 High + AAC；归一化后 doc 回到 21403 B，5 条 graphic 仍在。

**结论**：可走路线 = 同源 URL + `filmcraft.importUrl` + `media.relink` + 删临时重复 item + 宿主保存时把 `/files/...` 归一化回相对路径 → CLI 导出。每次重载都要重新 importUrl/relink（虚拟文件表是内存态）；adapter 需要维护“虚拟路径 ↔ 服务器相对路径”的映射。
**未做 / 风险**：目前只测了 3 s / 329 KB 全量 fetch，没测 Range 与 60 s 1080p；重复 item 靠 `project.delete` 清理，undo 交互未验；归一化须按 JSON 字段做、不能全文替换；安全面（G2 的 20 个恶意文档等）未开始。

## 13. Week 2 适配器设计（feature-gated，2026-12-25 lead）

> 依据 §12：G1 与媒体通路已验证。下面是可实现的边界与顺序，**尚未写产品代码**。

### 13.1 开关、模块与托管

- **Cargo feature**：`yekitrim-server` 加 `filmcraft-line = []`（默认关；形态同 `cover-takumi`，`Cargo.toml:25`）。所有 filmcraft 代码 `#[cfg(feature = "filmcraft-line")]`；不开 feature 时不增路由、不增静态文件。
- **运行时**：`<data>/filmcraft.toml` 的 `enabled=false` 默认，或 dev 的 `YEKITRIM_FILMCRAFT=1`；`compiled && enabled` 才挂 `/api/filmcraft/*` 与 `/filmcraft/*`。
- **模块**：`crates/yekitrim-server/src/filmcraft/{mod,doc,media,export}.rs` + `src/api/filmcraft.rs`（feature-gated handler）。不新增 crate；**不得** use `yekitrim-polish` / `yekitrim-render-core`（`lib.rs:25-43` 模块表）。
- **门禁**：boundary 脚本加一条「`crates/yekitrim-render-core` / `crates/yekitrim-polish` 不得出现 `filmcraft`」；`docs/module-map.json` 补 `server-filmcraft` + `AGENTS.md`。
- **静态站**：`/filmcraft/*` 从 `<data>/filmcraft/web/0.21.1/` 读（web zip 已 pin；70 MB wasm 不入 git，安装时落盘）。`.wasm` 用 `application/wasm`；index `no-cache`、hash 资产 immutable；缺资源 → 明确 503；不要和 `web.rs` 的 SPA fallback 打架。
- **能力位**：`/api/filmcraft/capability` → `{compiled, enabled, version:'0.21.1', schema_max:19}`（不含路径）；前端据此显隐入口。

### 13.2 文档存储与 revision

- `<clip>/filmcraft/project.fcproj`（schema 19）唯一真源；`<clip>/filmcraft/meta.json` 只放 YekiTrim 映射：`{version, schema, revision, created_at, updated_at, source_clip_fingerprint, media:[{item, relpath, size, fingerprint}]}`。
- 初始 revision=1，每次成功 PUT +1；PUT 带 `If-Match: <rev>`，不等 → 409 + 当前 rev；同目录 temp + rename；锁用 `yekitrim_core::filelock::with_path_lock`。
- 写前校验：JSON 可解析、`format==filmcraft.project`、`schema_version==19`；文档上限（建议 16 MiB → 413）；所有路径字段过 13.5。
- API 草案（经 `Scope`/`project_scope`，`scope.rs:45,69,117`；他人项目 404；同步 IO 走 `api::blocking`，`api/mod.rs:54`）：

| 端点 | 说明 |
|---|---|
| `GET /api/filmcraft/capability` | compiled/enabled/version/schema；无路径 |
| `GET /api/filmcraft/projects/:pid/document?clip=<clip>` | 原 bytes + `ETag: "rev-N"` + revision |
| `PUT .../document` | `If-Match`；原子写；返回 `{revision, sha256}` |
| `GET .../media/:name` | 走 `media::serve_file_from_headers`（Range/304/gzip，`media.rs:157`）；文件名只收单段 |
| `POST .../export` | 建 JobManager 任务（13.4） |

- 拒绝通用 RPC：**不暴露** `window.filmcraft.execute` / command id 给服务端 API。

### 13.3 宿主页状态机（前端）

- 同源 iframe `src="/filmcraft/?host=parent"`（§12 已证同源是硬要求）。
- `ready` → 取 document bytes → `postMessage {type:'filmcraft:open', name, bytes}`。
- 打开后 `filmcraft.execute('media.status', {})` → 对每个 missing：`filmcraft.importUrl(<同源 media URL>, <name>)` → `media.relink {item, path:'/files/<name>'}` → `project.delete {items:[新 item]}`（§12.7）；然后才可编辑。
- `filmcraft:save` 分类：`.fcproj` → **按字段**把 `media.File.path=/files/<name>` 归一化回 `meta.media[].relpath` → PUT If-Match；其他 name（导出/字幕/备份）落 `filmcraft/saves/<sanitized>`，不覆写文档。`saveAs:true` 另行确认。
- `dirty` → 离开确认；`failed` → 错误条。每次 iframe 重载都要重做 importUrl/relink（虚拟文件表是内存态）。
- **风险**：`importUrl` 在 0.21.1 文档标 `(tests)`；产品化要 pin 该 API，失败则回 host 上传（512 MiB 上限）。

### 13.4 导出任务（G2 核心）

- 固定命令（不接浏览器传入 command id）：`filmcraft-cli --project <doc> <run script>` → JSONL `{"id":"file.exportMedia","params":{"path":<out>,"format":"h264","wait":true}}`。白名单只有导出、probe 这类固定动作。
- `JobSpec::new("filmcraft_export", msg, vec!["filmcraft:<clip>"], JobClass::Heavy)` → `jobs.create(owner_id, spec)`（`jobs.rs:185,666`）→ `wait_start()` 后才起子进程。
- stdout/stderr 落 `<data>/logs/filmcraft-<job>.log` 文件，不用管道；`api::spawn_job`（`api/mod.rs:196`）兜 panic；取消 → `render_proc::kill_tree(child.id())`（`render_proc.rs:97`）；超时（按片长或 10 min 起）杀树；失败清临时文件。
- 成功条件：JSON `ok:true`、`offlineMedia:[]`、`frames==预期`，产物经 `probe` 复核；写一条 job 日志。

### 13.5 安全边界（G2）

- `.fcproj` 是用户输入：每次 CLI 调用前解析所有 media/proxy 路径（`project.items[*].kind.Media.media.File.path` 等）。
- 只认相对 doc 文件夹的 canonical 路径：拒绝空/绝对/盘符(`:`)/前导 `/` 或 `\`/UNC/`..`（Windows `Path::is_absolute()` 挡不住 `/etc/x`，见 api 卡 T19）；canonicalize 后必须 `ensure_within` 允许根（`<clip>`）；符号链接逃逸也靠 canonicalize。
- 允许根只由服务端持有，**绝不**从浏览器传；导出路径由服务端拼。
- 命令白名单：仅导出/probe；不接受自由 command id，也不接受服务端文件路径参数。

### 13.6 实施顺序（下一轮起）

1. feature + 模块骨架 + capability（feature off 时 0 新路由要有回归）。
2. 文档 store（读/写/If-Match/原子）+ 大小/schema 校验 + 单测（409、400、413）。
3. media serve（Range）+ 路径校验表（20 恶意 samples）单测。
4. 导出 job：JobManager、日志文件、取消/超时、probe 断言；G2 60 s 1080p ×3 与 Dev 基线对比。
5. 宿主页组件 + 入口 capability 门控（留到 UI 阶段）。

## 14. Week 2 G2 性能部分（2026-12-25 lead）

**结论：性能部分达标** —— FilmCraft 中位 21.76 s、Dev 中位 25.99 s（FC/Dev = 0.837，门槛 ≤1.5×）。**安全项未做（w2-sec），G2 仍未全绿。**

### 14.1 样本与设置

- 同素材：ffmpeg testsrc2 1920×1080@30 + sine 440，60 s，veryfast/crf23 + aac 128k → `sample60.mp4` 43,897,621 B。
- FilmCraft：`g2.fcproj`（newProject → newSequence 1920×1080 fps30 → import → timeline.place V1；5,678 B）；3 次 `file.exportMedia {format:h264, wait:true}`，CLI 0.21.1。
- Dev：`.workbuddy/fc-dev-60`（`polish init` + 0–60 段 + `duration=60` + 空 subtitles.json / 空 clip.srt；process 自动补 1 条内容空窗、1 个运镜、片头淡入）；`target/debug/yekitrim.exe`（0:35 构建）+ `VTEDIT_DHAMPIR=…\dhampir-0.5.0+f770297\bin\dhampir.exe`；`polish render` 自动先 process。
- ⚠ 偏差：Dev 用的是 **debug 二进制**（log 自称逐帧比 release 慢得多），FilmCraft 是 release —— 对比对 FilmCraft 有利；Dev 默认 process 还加了 fade/运镜；两边编码参数也不同（FC 152,427,732 B vs Dev 61,133,039 B）。只用于量级对比。

### 14.2 FilmCraft 3 次（均成功）

| 轮 | 墙钟 s | result.seconds | render_fps | 帧 | 字节 | offlineMedia |
|---|---:|---:|---:|---:|---:|---|
| 1 | 21.71 | 21.483 | 83.79 | 1800 | 152,427,732 | [] |
| 2 | 21.80 | 21.605 | 83.31 | 1800 | 152,427,732 | [] |
| 3 | 21.76 | 21.559 | 83.49 | 1800 | 152,427,732 | [] |
| 中位 | **21.76** | | | | | |

- probe×3：1920×1080、30/1、`duration` 15,240,960,000,000 ticks（=60 s）、H.264 High、AAC 48k 2ch；ffprobe `nb_read_packets=1800`、yuv420p、format duration 60.01。
- 3 份输出 SHA-256 相同：`020BA2030FE6D0D719DDD87B70E8274999ABD310DD540398CD8184295C818438`。

### 14.3 Dev 3 次（均 exit 0）

| 轮 | 墙钟 s | 产物 |
|---|---:|---|
| 1 | 26.53 | `vtuber-clip.mp4` 61,133,039 B（Dhampir 出片 24.9 s + 合流 0.5 s） |
| 2 | 25.99 | `vtuber-clip_1.mp4` 61,133,039 B |
| 3 | 25.94 | `vtuber-clip_2.mp4` 61,133,039 B |
| 中位 | **25.99** | |

- Dev 产物 ffprobe：1920×1080、30/1、1800 包、60.000 s、yuv420p；SHA-256 `B7CDB09B0EF4C075B5222C36457F4ADDFECF629763E5B9CCB5B74E58DE913D08`。
- 转译报告「丢失 2 / 降级 0」（有 2 条 DROP）；只用于计时对比，不当像素等价结论。

### 14.4 计算与状态

- FilmCraft 中位 21.76 s ÷ Dev 中位 25.99 s = **0.837×** ≤ 1.5× ✓。
- **G2 还差安全项**：20 个恶意 .fcproj、命令白名单、他人项目 404、取消后无残留进程（w2-sec）。完成前不宣布 G2 全绿。

## 15. Week 2 安全：路径校验原型（2026-12-25 lead）

**已做（TEMP spike，不是产品代码）**：`sec-validate.mjs` 对 `.fcproj` 的 `project.items[*].kind.Media.media.File.path` 做校验器原型 + 23 个恶意 `.fcproj` 变体（从 §12.6 的 21403 B doc 生成，在 `g1/sec-bad/`）。

规则（§13.5）：拒绝空/类型错、NUL、>240 字符、任何盘符（含 `C:relative`）、前导 `/` 或 `\`（含 UNC、`\\?\`）、任何 `:`（ADS）、`..` 段（严格拒绝，含 `sub/../test.mp4`）、Windows 设备名（CON/NUL/COMx/LPTx，含带扩展名）、段尾点/空格、percent-encoded `%2e/%2f/%5c`；resolve 必须在 root 内；`realpathSync.native` 之后仍须在 root 内；最后必须是普通文件。允许根只由服务端持有（原型 `g1/`），不从文档读。

**结果：23/23 拒绝**。分类：盘符/绝对/UNC 7、`..` 4、扩展前缀 2、ADS 1、设备名 3、尾部点/空格 2、NUL 1、超长 1、percent 编码 1、junction 逃逸 1（`g1/link-out -> ../sec-outside` → `symlink-escape`）。正样本 `test.mp4` = ok（不会「全拒」）。

**未做（g2 安全仍未全绿）**：

- 命令白名单：目前只体现在 spike harness 的写死 JSONL（无浏览器可传 command id 的入口）、§13.4 的设计；产品端点层未实现。
- 「他人项目 404」：可复用现有 `project_scope`（`scope.rs:69` → `find_owned`，找不到回 404），但 filmcraft 端点尚未写，未实测。
- 取消后无残留进程、20 个恶意文档的**adapter 端到端**拒绝：等 JobManager/adapter 代码，未做。

### 15.1 下一步

把该规则原样搬进 Rust 的 `filmcraft` 模块（feature-gated）+ `media.status`/JSON 全路径遍历（不只 `File.path`）；再接 13.2 的文档 store / 13.4 的导出 job 后补 API 层 404/取消测试。

## 16. Week 2 实现切片 1：路径校验进 Rust（feature 默认关，2026-12-25 lead）

- 新增 `crates/yekitrim-server/src/filmcraft/{mod.rs,paths.rs,AGENTS.md}`；`Cargo.toml` 加 `filmcraft-line = []`（**默认关**）；`lib.rs` 的 `#[cfg(feature = "filmcraft-line")] pub mod filmcraft;`；`docs/module-map.json` + 根 AGENTS 索引登记 `server-filmcraft`；server 卡 feature 说明更新。
- 入口：`classify_raw_media_path` / `validate_media_path` / `document_media_paths` / `validate_document_media_paths`。`validate_media_path`：形状检查 → root canonicalize → candidate canonicalize → `starts_with(root)` → `is_file()`；`MediaPathError::code()` 给稳定 reason。
- 与 §15 原型一一对应（22 条字符串恶意形状 + 正样本 + missing/not-file + junction 逃逸 + document 抽取）。
- 测试：`cargo test -p yekitrim-server --features filmcraft-line filmcraft` → **3 passed, 0 failed**（321 filtered）。junction 用 `mklink /J` 建成功 → `SymlinkEscape`。
- 门禁：`check_module_map.py` 0；`check_module_boundaries.py` 21 条 / 750 文件 / 0 违规（修了一次：测试的 `Command::new` 换成 `yekitrim_core::process::cmd`）；`cargo check -p yekitrim-server`（默认 feature）exit 0。
- 注意：测试 scratch 目录放 `target/filmcraft-test-tmp`（本机 TEMP 子目录对 Rust 子进程 ACL 拒绝写）。
- **还没做**：document store / media bridge / 导出 Job / 端点（§13.2–13.4）；w2-sec 仍差 API 层 404/cancel/白名单实测。

## 17. Week 2 实现切片 2：文档 store（2026-12-25 lead）

- 新增 `crates/yekitrim-server/src/filmcraft/doc.rs`：`validate_document_bytes(bytes)`；`DocumentMeta { schema, revision, updated_at }`；`DocumentStore::new(dir)` 的 `create` / `load` / `put(expected, bytes)`。
- 语义：`dir` = `.fcproj` 所在目录（`<clip>/filmcraft`），也是媒体相对路径的允许根（与官方 doc_path 的「相对 doc 文件夹」一致）；`create` → revision 1；`put` 先读 meta 的 revision，不等 → `DocumentError::Conflict { current }`；校验顺序 ≤16 MiB → JSON → `format==filmcraft.project` → `schema_version==19` → `validate_document_media_paths(dir, doc)`；同目录 `.tmp` 再 rename；成功后 meta.revision+1 + `updated_at`（RFC3339）。
- 错误枚举 `DocumentError { Io, Missing, InvalidJson, NotFilmCraftProject, UnsupportedSchema(n), TooLarge, InvalidMeta, InvalidMediaPath, Conflict }`，`code()` 给稳定 reason。
- 测试：`cargo test -p yekitrim-server --features filmcraft-line filmcraft` → **7 passed**（原 3 + doc 4：create/load/冲突、非法文档、路径逃逸、缺失 load）。map=0；boundaries=0 违规（753 文件）；默认 feature `cargo check` 0。
- **还没做**：HTTP 端点、锁层/跨进程并发、doc↔meta 两次写之间的崩溃一致性、media store。

## 18. Week 2 实现切片 3：capability 端点（2026-12-25 lead）

- 新增 `crates/yekitrim-server/src/api/filmcraft.rs`：`capability()` → `{compiled:true, version:'0.21.1', schema_max:19, feature:'filmcraft-line'}`（不含路径）。
- `routes.rs`：`filmcraft_routes()` 在 feature 开时 `.route("/filmcraft/capability", get(...))`，关时 `Router::new()`；在 `protected` 链 `.merge(assets)` 之后、layers 之前 `.merge(filmcraft_routes())`（仍在 `require_user` 等层之内）。`api/mod.rs` 加 cfg 的 `pub(crate) mod filmcraft;`。
- 验证：`cargo test -p yekitrim-server --features filmcraft-line capability` → 1 passed；默认 `cargo check -p yekitrim-server` 0；module map 0；boundaries 0（756 文件）；route_manifest 抽出 `GET /filmcraft/capability → api::filmcraft::capability`；`check-api-contract.mjs` exit 0（该路作为「后端多出」提示，不红）。
- 未做：没有为此新增独立 auth 测试（它挂在 protected 链 + 全局认证兜底之内）；document / export / media 端点还没写。

## 19. Week 2 实现切片 4：document 端点（2026-12-25 lead）

- `GET /api/filmcraft/document?project=<pid>&clip=<name>` → raw .fcproj 字节 + `ETag: "rev-N"` + `X-Filmcraft-Revision: N`；`PUT` 同路径，body=raw bytes，必须 `If-Match: <revision>`（接受 `3` / `"3"` / `W/"rev-3"` / `rev-12`）。缺 → 428；首次创建用 `If-Match: 0`；missing + 非 0 → 412；不匹配 → 409 + `{ok:false,error,current}`；成功 → `{ok:true,revision,bytes}`。
- 归属：axum `Scope` extractor（`?project=` → `project_scope` → 他人项目 404）；clip 走 `api::project_data::clips::resolve_clip_dir`（数字 rank 或目录名；`is_safe_component`）。`resolve_clip_dir` 从 pub(super) → pub(crate)，直接走 `project_data::clips::…`（不做无条件 re-export，否则 feature 关会有 unused 警告）。
- document 目录 = `<clip>/filmcraft`；读写走 `DocumentStore` 的 load/put/create。
- 验证：filmcraft 相关测试 **9 passed**（7 module + capability + If-Match parse）；默认 `cargo check` 0 警告；module-map 0；boundaries 0（756 文件）；route_manifest 抽出 GET/PUT `/filmcraft/document`；`check-api-contract` exit 0。
- **未做**：HTTP 级 409/401/404 接口测试、并发锁（两个 PUT 同时）、media 端点。

## 20. Week 2 实现切片 5：document 端点接口级测试（2026-12-25 lead）

- `api/filmcraft.rs` 加 `http_tests`（2 个，走整张路由表的 `TestApp`）：
  - `document_requires_auth_and_known_project`：未登录 GET → 401；未知 project 999999 → 404。
  - `document_roundtrip_revision_and_conflict`：404（无 doc）→ 428（无 If-Match）→ If-Match 0 → 200 rev1 → GET 得 `ETag: "rev-1"` / `X-Filmcraft-Revision: 1` / 原字节 → If-Match 1 → rev2 → stale If-Match 1 → 409 `current=2` → 非法 JSON → 400 → 读回仍 rev2 原字节 → 合法 schema 但 `../escape.mp4` → 400 不覆盖 → 未知 clip → 404。
- 环境注意：`TestApp` 用 `tempfile::tempdir()`，本机 TEMP 的 ACL 拒写；把 `TEMP=TMP=target/fc-test-env` 后通过（既有 `route_without_auth_layer_is_still_401` 同样，确认不是新代码问题）。正常环境无需此步骤。
- 结果：`cargo test -p yekitrim-server --features filmcraft-line filmcraft` → **11 passed**（9 + 2 HTTP）。
- 仍未做：并发锁、media 端点；「他人账户的项目 404」只测了不存在的 project id（未建第二账号）。

## 21. Week 2 实现切片 6：document PUT 并发锁（2026-12-25 lead）

- `document_put`：先 blocking 解析 store + document_path → `yekitrim_core::filelock::lock_path(&document_path).await` → 拿锁后在 blocking 里重新 `store.load()` 再比较/写。把「读-比较-写」放同一把锁内 → 并发同一个 expected 的 PUT：恰一个 200（rev+1），另一个 409 current。
- 新增 HTTP test `concurrent_puts_with_same_revision_only_one_wins`：`tokio::join!` 并发两个 If-Match: 1 的 PUT（初始 rev1）→ 恰一 200 一 409，最终 rev2。
- 结果：`cargo test -p yekitrim-server --features filmcraft-line filmcraft` → **12 passed**；默认 `cargo check` 0。
- 注：锁是**进程内**的（filelock::lock_path；server 单进程）。GET 无锁（临时文件+rename）；doc↔meta 两次写之间的崩溃一致性仍未做。

## 22. Week 2 实现切片 7：media 端点（2026-12-25 lead）

- `GET /api/filmcraft/media?project=<pid>&clip=<name>&path=<rel>`：`Scope` → `resolve_clip_dir` → `validate_media_path(<clip>/filmcraft, rel)` → `mime_guess` → `media::serve_file_from_headers`（唯一文件出口，自动 Range/304/gzip）。
- 允许根 = `<clip>/filmcraft`（doc 目录）；`../secret.txt` → **400**；缺失 → **404**；未登录 → **401**；正样本 200 正文一致。新增 HTTP test `media_endpoint_serves_only_within_document_dir`。
- `filmcraft_routes()` 加 `.route("/filmcraft/media", get(...))`；route_manifest 抽出 `GET /filmcraft/media`。
- 结果：filmcraft 过滤 **13 passed**；默认 check 0；module-map 0；boundaries 0（756）。
- 未做：真实 60s 1080p 的 Range 实测、host 端 importUrl 端到端接这个 URL。

## 23. Week 2 实现切片 8：导出基础件 filmcraft::export（2026-12-25 lead）

- 新增 `crates/yekitrim-server/src/filmcraft/export.rs`（feature 门控）：
  - `export_script(out_path)`：唯一白名单命令的 JSONL —— `{"id":"file.exportMedia","params":{"path":…,"format":"h264","wait":true}}`。
  - `find_cli()`：`YEKITRIM_FILMCRAFT_CLI` 优先，其次 `<data>/filmcraft/bin/filmcraft-cli[.exe]`。
  - `numbered_output(dir)`：`filmcraft.mp4` → `filmcraft_1.mp4` … 不覆盖。
  - `parse_export_log(log)`：从 `run --compact` 输出找 file.exportMedia 行；`ok:true` + `offlineMedia:[]` 才返回 `{frames, bytes, seconds, encoder}`；offlineMedia 非空 / ok:false / 无行 → Err。
- 4 个新单测；filmcraft 过滤 **17 passed**；module-map 0、boundaries 0。
- 下一步（还没做）：把 export 接进 JobManager（JobSpec HeavY / wait_start / 日志文件 / 取消杀树 / 超时）+ `POST /api/filmcraft/export` 端点。

## 24. Week 2 实现切片 9：导出接 JobManager + POST /api/filmcraft/export（2026-12-25 lead）

- `POST /api/filmcraft/export?project=<pid>&clip=<name>`：先 `resolve_clip_dir` + `DocumentStore::load` 确认 doc 存在（否则 404），`find_cli()` 缺 → 503（提示设 `YEKITRIM_FILMCRAFT_CLI` 或 `<data>/filmcraft/bin/`）。
- 建 `JobSpec("filmcraft_export", "FilmCraft 导出 · <clip>", ["filmcraft:<pid>:<clip>"], JobClass::Heavy)` → `jobs.create(owner_id, spec)` → `attach_project` → `spawn_job` + `wait_start`。
- 任务体：写 `.export-<job>.jsonl`（`file.exportMedia {path, format:h264, wait:true}`）→ `filmcraft-cli --project <doc> run <script> --compact`，stdout/stderr 追加到 `render_proc::log_file(job_id)`（**文件，不用管道**），`render_proc::register(pid)`；每 250 ms 查 `cancel_token` → `kill_tree`；600 s 超时 → `kill_tree`；退出非 0 → 报退出码+日志尾巴；`parse_export_log` 要求 `offlineMedia:[]`；`frames/bytes>0` 且产物 `metadata.len()==bytes`；成功后 `jobs.complete`（状态 `succeeded`），失败 `jobs.fail`；临时脚本删掉。
- 新增 ignored 的端到端测试 `export_end_to_end_with_real_cli`（env：`FC_E2E_DOC` + `YEKITRIM_FILMCRAFT_CLI`）：G1 的 21403 B doc + test.mp4 → `DocumentStore::create` → POST 200 拿 job id → 轮询到 **succeeded** → 产物 **1,850,296 B**（5 graphics 的 90 帧导出）。
- 结果：`cargo test -p yekitrim-server --features filmcraft-line filmcraft` → 17 passed（ignored 不算）；约定 `cargo test ... -- --ignored` 的 E2E 1 passed；默认 check 0；门禁 0（759）。
- 注意：Job 终态字符串是 **`succeeded`**（不是 completed）；`render_proc::log_file` 在测试 exe 的 `<exe>/data/logs` 下。取消/超时分支还没有专门测试。

## 25. Week 2 实现切片 10：跨租户 404（2026-12-25 lead）

- 新增 HTTP test `other_account_gets_404_on_filmcraft_document_media_and_export`：先以 admin `PUT document` 成功（rev1）；再 `t.auth.db().create_user("other_fc", …)` + `t.auth.login` 得第二账号会话；用 `req_as` 打同一 project=1 的 GET document / GET media / POST export → **全部 404**（`Scope` 的 owner 过滤）。
- 结果：`filmcraft::http_tests` → 5 passed + 1 ignored；`filmcraft` 过滤 17 passed（ignored 不算）。
- 仍余（w2-sec）：取消/超时分支的专门测试（含 kill_tree 后无残留进程）；命令白名单端到端（按构造只有固定 JSONL）。

## 26. Week 2 实现切片 11：导出取消 E2E（2026-12-25 lead）

- 新增 ignored `export_cancel_kills_child_and_reaches_cancelled`（env `FC_E2E_DOC60` + `YEKITRIM_FILMCRAFT_CLI`）：用 G2 的 60 s 1080p doc + sample60.mp4 → `DocumentStore::create` → POST export → 轮询到 `running` → 等 log 文件出现（见下）→ `POST /jobs/<id>/cancel` 200 → 轮询到 **cancelled** → `tasklist /FI IMAGENAME eq filmcraft-cli.exe` 无残留。
- 实测耗时 5.0 s（取消发生在 60 s 导出前段，未跑完）。
- 踩到的小坑：子进程 stdout 落文件后**有缓冲**，文件 spawn 时就存在但 `len==0` 直到退出；等待时只能判 `metadata().is_ok()`，不能要求 len>0。
- 仍未做：超时分支（600 s）未专门跑；命令白名单端到端只按构造（固定 JSONL）。

## 27. Week 2 gate 汇总与交接（2026-12-25 lead）

**结论：G1 通过；G2 的规格 / 性能 / 路径 / 越权 / 取消都有证据（带 caveat）。建议继续进入 Week 3 G3（能力原型）—— 这不是最终 go/no-go。**

### 27.1 Gate 对照

| Gate | 标准 | 证据 | 结论 |
|---|---|---|---|
| G1 | 5/5 往返、schema 19、刷新重开 | §12.6 | PASS |
| G2 规格 | 60 s 1080p30 ×3、probe、offlineMedia []、有音轨 | §14.2–14.3 | PASS（1800 帧、60.01 s、AAC 48k 2ch） |
| G2 性能 | ≤1.5× Dev 基线 | §14 | PASS 0.837×（Dev 为 debug 构建 caveat） |
| G2 路径 | 20 恶意 .fcproj 拒、符号链接逃逸 | §15/§16/§20 | PASS（原型 23/23、Rust 22 形状 + junction、HTTP 400） |
| G2 白名单 | 只白名单命令 | §24 | PASS-by-construction（唯一固定 JSONL；无通用 RPC） |
| G2 越权 | 他人项目 404 | §25 | PASS（第二账号 document/media/export 全 404） |
| G2 取消 | 取消后无残留进程 | §26 | PASS（cancelled，tasklist 无 filmcraft-cli.exe） |

### 27.2 已落地代码（feature `filmcraft-line`，默认关）

- server：`src/filmcraft/{paths,doc,export}.rs` + `src/api/filmcraft.rs`（capability / document GET+PUT / media / export）+ `routes.rs` 的 `filmcraft_routes()` + module-map/根索引。
- 测试：`cargo test -p yekitrim-server --features filmcraft-line filmcraft` → **18 passed + 2 ignored**（ignored = 真 CLI 的 export E2E 与 cancel E2E，需 `FC_E2E_DOC`/`FC_E2E_DOC60` + `YEKITRIM_FILMCRAFT_CLI`）。默认 `cargo check` 0；module-map/boundaries 0。
- 尚未实现：host 端前端桥（TEMP 里的自动 host 页只是 spike）、UI 入口、`filmcraft.toml` 运行时 enabled 开关、document↔meta 崩溃一致性、跨进程锁。

### 27.3 Caveats（不得略过）

- Dev 基线跑的是 `target/debug/yekitrim.exe`（debug，日志自己说逐帧慢得多）；对比对 FilmCraft 有利，最终 go/no-go 前应用 release 重测。
- 600 s 超时分支没专门跑；命令白名单仅按构造；`Range` 只测过 3 s doc（media HTTP 200/400/404），没做 60 s 1080p 的 Range 实测。
- G3 / G4 未开始（字幕 / 贴纸 / 弹幕 / 性能体验）。

### 27.4 下一步（Week 3 G3）

- 20 cue SRT → `captions.import` → caption track → 保存 → 出片。
- 2 张 PNG 贴纸 + 1 张图片 clip 进轨道并导出（含 alpha 实测）。
- 30 s / 200 条弹幕：可编辑/导出路径或 fork 成本估算；不接受「出片后另叠 ASS」的豁免（默认口径）。

## 28. Week 3 G3 字幕：20 cue SRT → caption track → 烧录出片（2026-12-25 lead）

- 样本：30 s 640×360@30 testsrc2 + sine → `sample30.mp4` 3,275,227 B；`g3.fcproj`（newProject → newSequence → import → place V1）。
- 20 cue SRT（`captions20.srt`，1133 B；0.5 s 起、每条隔 1.45 s、长 1.2 s）。`captions.import {path}` → **`{captions:20, format:"SubRip (SRT)", language:"en", sequence:7, track:12, warnings:[]}`**（自动建 caption track 12；language 缺省 en）。
- `captions.list` 看到 20 条（含 start/end/timecode/text：中文「字幕 N：G3 caption cue N」）；保存后 g3.fcproj 8673 B，`caption_tracks` 长度 1、captions 20。
- 烧录导出：`file.exportMedia {format:h264, burnCaptions:true, wait:true}` → **900 帧、30 s、19,182,214 B、offlineMedia []、seconds 3.096、render_fps 290.7、墙钟 3.5 s**。
- 对照：同工程 `burnCaptions:false` → 18,649,069 B；同 t=1.0 s 两帧 diff bbox **(215,308)-(426,331)**（底部字幕带），4747/230400 像素变 → 字幕真被烧进画面；肉眼可见「字幕 1：G3 caption cue 1」。
- **结论：G3 字幕项 PASS**（20 cue 导入 → caption track → 保存 → 烧录出片）。未做：`captions.setStyle` 样式、时间编辑、LLM 校正接入、导出 SRT 回环。

## 29. Week 3 G3 图形：2 PNG 贴纸 + 1 图片 clip → 出片（2026-12-25 lead）

- 素材（TEMP）：`sticker_a.png`（透明底橙圆 + 半透明白心，1378 B）、`sticker_b.png`（透明底蓝方 + 中心镂空，527 B）、`image_clip.png`（320×180 黄框图像，1589 B）。
- 从 g3 拷出 `g3h.fcproj`，三次 `graphics.newFromFile {path, time}`：sticker_a @0 s → clip 34 / item 33；sticker_b @2 s → clip 37 / item 36；image_clip @4 s → clip 40 / item 39。
- `sequence.inspect`：Video 2/3/4 各多一条 5 s 的图形 clip（sample30 仍在 Video 1）；`graphics.newFromFile` 会新开轨道、图片按默认居中摆放、默认 still 时长 5 s。
- 导出 `out-graphics2.mp4`：900 帧、30 s、18,033,847 B、offlineMedia []、seconds 3.345、墙钟 3.9 s（同工程）。
- 帧验证（同 t 与无图形基线对比）：t=1.0 diff bbox (240,100)-(401,261)，透明角 (230,85) **等于基线**、中心不同 → **alpha 生效**（透出 testsrc 背景；中心半透明混合可见）；t=2.5 diff 22008 px（蓝方）；t=5.0 diff bbox (160,90)-(479,269) = 320×180 → image clip 在画面里。肉眼：1.0s 橙圆、2.5s 蓝方（镂空可见背后）、5.0s IMAGE CLIP。
- **结论：G3 图形项 PASS**（2 张 PNG 贴纸 + 1 张图片 clip 进轨道并导出；透明/半透明可用）。未做：逐帧动效、变换/位置参数、`.fcgt` 模板。

## 30. Week 3 G3 弹幕：30s / 200 条——0.21.1 只能 fork（2026-12-25 lead）

**结论：没有 adapter-only 的可编辑弹幕路径（不豁免「出片后另叠 ASS」的违反同求值器原则），走 fork/上游；沿用 §7.2 的 15–25 人日估算。**

### 30.1 实测（g3d 工程，30 s 640×360，200 条弹幕）

- 做法：200 条 `graphics.newText {text, seconds:2, time: 0..29.85s}` 一条 JSONL：**200/200 ok，0.76 s**；`g3d.fcproj` 8.7K → **661,900 B**。
- 结果：**video tracks 201 条**（原 sample 轨 + 每条弹幕一条新轨；每条 1 clip、2 s）。`graphics.newText track:1` 直接报错 **`V2 is not free here`** —— 同一视频轨已有 clip 就不能再放，无法把 200 条压到一条轨。
- 导出 `out-danmaku200.mp4`：**955 帧**（最后一条 29.85 s + 2 s 把时间线拉到 31.85 s）、20,614,824 B、seconds 8.09、**墙钟 8.5 s**、offlineMedia []。t=1.0 s 帧是好几条巨大居中文字叠在一起（不滚动、不可读）→ 即使能出片也不是弹幕。
- caption track：`captions.md:19` 明确「Captions on a track never overlap」→ 承载不了 200 条重叠滚动弹幕（可作字幕，不是弹幕）。

### 30.2 Fork 改动面（估）

| 面 | 内容 | 人日（估） |
|---|---:|---|
| schema / 文档 | 新 danmaku track 类型 + `project-files` 序列化/反序列化/校验（自定 schema 版本，不冒充上游） | 3–5 |
| 求值/渲染 | 轨道上的滚动/底部固定、泳道分配、时间窗口/速度、字体回退（复用 caption text engine） | 5–8 |
| UI | 时间轴弹幕轨、选择/编辑、样式面板、搜索 | 4–7 |
| 测试/维护 | 回归、golden、pin/升级后重测 | 3–5 |
| **合计** | | **15–25** |

> 估算仍是 §7.2 的量级（估，不是承诺）；实测数字没改变量级。

## 31. Week 3 G3 gate 汇总与交接（2026-12-25 lead）

| G3 项 | 标准 | 证据 | 结论 |
|---|---|---|---|
| 字幕 | 20 cue SRT → caption track → 能保存、能出片 | §28 | **PASS**（burnCaptions 900 帧，帧差确认） |
| 图形 | 2 张 PNG 贴纸 + 1 张图片 clip → 出片 | §29 | **PASS**（alpha 生效） |
| 弹幕 | 30 s / 200 条的可编辑/导出路径，或 fork 估算在时间盒内 | §30 | **FAIL** —— 只有 fork，15–25 人日 > 时间盒 |

**结论：G3 总体不通过。** 按 §4 的硬规则「G3 的弹幕若只能 fork 且 > 时间盒 → 记录后 no-go/等预算」→ **FilmCraft 线建议 no-go**（除非用户愿意追加 fork 预算或显式豁免「出片后另叠 ASS」—— 默认不豁免，那违反同求值器原则）。

- Dev 线不受影响，继续独立推进。
- G4（Week 4 性能/体验矩阵）尚未做；建议补一个快照再出最终 memo，但 G3 已经是硬 gate。
- 本轮未改代码（Week 3 全部是 CLI / TEMP 实测）。

## 32. Week 4：G4 快照（部分，未做全）

G3 已判 no-go，故 G4 只记录已有数字、不投入完整矩阵：

- G2 导出：60 s 1080p 三次墙钟中位 **21.76 s（≈83 fps）**。
- G1 自动 5 轮：从导航到 DONE 约 9 s（含 5 次 iframe reload，本地同源、热缓存）。
- `filmcraft.info()`：backend `Gl`、compositor `cpu`、`startupMs 34.9`、`threads:false`、`crossOriginIsolated:false`、webcodecs `avc/vp9/av1`。
- **未测**：localhost 冷/热首次可交互、打开 60 s 1080p 工程、seek p95、tab 内存；G4 阈值仍只是建议值。**不宣称 G4 通过。**

## 33. FilmCraft 线 go/no-go 最终 memo（2026-12-25 lead）

**结论：NO-GO —— 在当前 3–4 周时间盒内不建议把 FilmCraft 线产品化。** 依据 §4 的硬规则：G3 弹幕只能 fork 且 15–25 人日 > 时间盒。Dev 线不受影响。

| Gate | 结果 | 证据 |
|---|---|---|
| G1 宿主桥 | PASS | §12.6 |
| G2 规格/性能/安全 | PASS（caveat） | §14, §15–§27 |
| G3 字幕 | PASS | §28 |
| G3 图形 | PASS | §29 |
| G3 弹幕 | **FAIL**（只能 fork 15–25 人日） | §30 |
| G4 | 未完成（no-go 已由 G3 判出；§32 只记已有数字） | §32 |

### 33.1 复决条件（需用户拍板）

1. 追加 fork 预算 ~15–25 人日做原生弹幕轨；或
2. 明确豁免「出片后另叠 ASS」—— 默认不豁免（违反同一求值器原则）。

### 33.2 保留物与交接

- 代码（feature `filmcraft-line`，默认关）：`crates/yekitrim-server/src/filmcraft/{paths,doc,export}.rs` + `src/api/filmcraft.rs` + `routes.rs` 的 `filmcraft_routes()`；capability / document GET+PUT / media / export 端点；路径校验 / doc store / revision / 并发锁 / 导出 Job。全部未提交（工作区）。
- 测试：`cargo test -p yekitrim-server --features filmcraft-line filmcraft` → 18 passed + 2 ignored；两条 ignored 真 CLI E2E 可用 `FC_E2E_DOC` / `FC_E2E_DOC60` + `YEKITRIM_FILMCRAFT_CLI` 重跑。
- 记录：本文 §12–§33；pin 资产只在 TEMP（未入仓）。
- 不再继续：Week 4 性能矩阵 / 前端 host 桥 / 产品化 UI —— 除非用户按下文复决。

## 附录 A：无头冒烟复现（关键命令）

```powershell
# 版本与命令面
& 'D:\Sinsa\app\ArtCraft\FilmCraft\filmcraft-cli.exe' --version
$all = & 'D:\Sinsa\app\ArtCraft\FilmCraft\filmcraft-cli.exe' commands --json | ConvertFrom-Json
$all.Count   # 748

# 3 秒 640×360 样本（系统临时目录）
ffmpeg -f lavfi -i testsrc2=size=640x360:rate=30 -f lavfi -i sine=frequency=440 -t 3 `
  -c:v libx264 -pix_fmt yuv420p -c:a aac test.mp4

# script1.jsonl（UTF-8 无 BOM）
# {"id":"file.newProject","params":{"name":"spike"}}
# {"id":"file.newSequence","params":{"name":"S","width":640,"height":360,"fps":30}}
# {"id":"file.import","params":{"paths":["<临时目录>/test.mp4"]}}
filmcraft-cli --save-as project.fcproj run script1.jsonl --compact

# script2.jsonl
# {"id":"timeline.place","params":{"item":8,"track":"V1","time":0}}
# {"id":"file.exportMedia","params":{"path":"<临时目录>/out.mp4","format":"h264","wait":true}}
filmcraft-cli --project project.fcproj --save run script2.jsonl --compact
filmcraft-cli probe out.mp4 --compact
```

## 附录 B：本文引用索引

- 总决策：`docs/plan/dual-track-editor-refactor-2026-12-25.md:8-16`（两线并行/不互转）、:18-24（非目标）。
- YekiTrim 核心：`crates/yekitrim-render-core/src/types.rs:93`、:1205、:1869；`crates/yekitrim-polish/src/project/config.rs:1144`、:1203；`crates/yekitrim-polish/src/render/dhampir.rs:1332`；`crates/yekitrim-polish/src/render/server.rs:536`。
- YekiTrim 外壳：`crates/yekitrim-service/src/db.rs:29,133`；`crates/yekitrim-service/src/projects.rs:266`；`crates/yekitrim-server/src/scope.rs:69,237`；`crates/yekitrim-server/src/api/config.rs:178`；`crates/yekitrim-server/src/jobs.rs:57-95`；`crates/yekitrim-polish/src/cover.rs:463-468,1122`。
- 外部文档：tag `v0.21.1` 的 `docs/web.md`、`docs/graphics.md`、`docs/captions.md`、`docs/project-files.md`、`packaging/web/README.md`、`README.md`（行号已在正文内链接）。
- 数字：本机 CLI 实测（§1.1）；`commands --json` 748；GitHub Release API 资产 50 条。
