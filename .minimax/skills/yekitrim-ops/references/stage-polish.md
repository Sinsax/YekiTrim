# 阶段三 · 精修：建工程、LLM 方案、后处理、去静音

> 本文对应权威源：`crates/yekitrim-cli/src/cli.rs`（`PolishAction`）、`crates/yekitrim-polish/src/project/AGENTS.md` 与 `crates/yekitrim-server/src/api/polish/AGENTS.md`。
> **命令面或路由变更后必须回来核本文**（本 skill 未配机器门禁，见 SKILL.md 的「本 skill 的漂移风险」一节）。

本阶段产出：**`<片段>/polish.toml`**（精修工程配置）+ 后处理产物 + 屏蔽轨道。

---

## 一、顺序

```
init  →  llm  →  process  →  （可选 silence）  →  render / cover
```

- `init`：建工程（`polish.toml` + `data/` + `sfx/`），解析字幕与弹幕。
- `llm`：LLM 分析生成 `[[segments]]` 与关键词。
- `process`：后处理 —— 解析 emoji / irasu keyword、下载资源、计算位置。**每次改动后都要重跑。**
- `silence`：把长静音并入屏蔽轨道（**可选，不改视频**）。
- `render` / `cover`：出片（阶段四）。

⚠️ **`cut` 的收尾已经包含精修 init**（`init_polish_for_events`），所以切完通常**已经有** `polish.toml`，不必再单独 `polish init`。重复 init 是幂等的，但没必要。

---

## 二、逐命令

### `init` —— 建精修工程

```bash
yekitrim polish init [<dir>]
```

- `<dir>` = 片段目录（默认当前目录）。
- 创建 `config.toml` + `llm.toml` + `data/` + `sfx/`，自动解析素材。

HTTP：`POST /api/polish/init` body `{"project": <id>, "dir": "<片段目录绝对路径>"}`

⚠️ `dir` 必须是**存在的目录**，且要**落在该工程内**（服务端按归属校验）。传项目内相对路径（如 `output/clips/clip-01`）必然 404。

### `llm` —— LLM 生成剪辑方案

```bash
yekitrim polish llm [<dir>]
```

- 生成 `polish.toml` 的 `[[segments]]` 与关键词。
- 需要 `<data>/users/<uid>/llm.toml` 配了 API key。

HTTP：`POST /api/polish/llm` body `{"project": <id>, "dir": "<绝对路径>"}`

⚠️⚠️ **两条通道的语义不同**：
- **CLI 走断点续传**（`cmd_llm(input, false)`）—— 长片重跑很贵，已完成的段不重做。
- **Web 默认 `full: true`** = 全部重做（清断点缓存、重新分段 + 重新生成全部事件）。想省调用就传 `{"full": false}`；只想重做某一段用 `POST /api/polish/llm-segment` body `{"index": N}`（别的段、筛选词、高亮词一律不动，失败时保留该段原有事件）。

**给 LLM 的操作提示**：长片优先走 CLI（断点续传）或 Web 传 `full:false`，否则一次全量重做可能烧掉大量 token。

### `process` —— 后处理

```bash
yekitrim polish process [<dir>]
```

- 解析 emoji / irasu keyword、下载资源、计算位置。
- 产出 `data/subtitles.json` 等。

HTTP：`POST /api/polish/process` body `{"project": <id>, "dir": "<绝对路径>"}`

⚠️ **Web 侧的 `polish_process` 是编辑器每次改动后自动重跑的**（1.5 s 防抖），是交互循环的一部分 —— 它被并发闸门挡住就等于编辑卡住。它属 `light` 档，不占闸门。

⚠️ **`render` / `preview` 会自动先跑一次 `process`** —— 不用手动先跑。

### `silence` —— 去静音

```bash
yekitrim silence [files...] [--duration 3.5] [--threshold -30]
```

- 不传文件则扫 `<cwd>/output/clips/*/`。
- **只写 `polish.toml` 的 `mute_ranges`，不改视频文件**；原始 `clip.mp4` / `clip.srt` 保持不变；导出时由 process / render 剪掉。
- 阈值默认 3.5 s（**3.5 s 以内的字幕间隔一律不动** —— 那是正常语气停顿，剪了反而把对话切碎）。
- 每段静音两侧各留 **0.8 s 气口**（字幕时间戳有误差，贴边剪会削掉首尾音节）。
- 检测策略：有同名 `.srt` 就优先分析字幕间隔，否则用 ffmpeg `silencedetect`。
- 自动加进去的部分记在 `silence_ranges`，可精确相减回退；手动添加的屏蔽区间不受影响。

HTTP：`POST /api/polish/silence` body `{"project": <id>, "dir": "<绝对路径>"}`
（单片段：`POST /api/project-data/clips/:rank/silence?project=<id>`）

⚠️ **Web 侧去静音是同步接口，不进队列**：资源冲突时回 **409**（不是排队）。`silence` 要对整个视频跑 ffmpeg silencedetect，可能很慢。

---

## 三、并发与写入纪律

⚠️ **长任务写 `polish.toml` 一律走锁内更新**（`project::update_polish_toml`：锁内重新 load + 只覆盖自己负责的字段）。**不许"开头 load、结尾整份写回"** —— 那样 LLM 跑两分钟期间用户存的选框 / 封面 / 屏蔽会被结尾那次覆写静默吞掉。

因此：**不要在有 `polish_*` 任务在跑时，从另一侧（CLI 或 Web）改同一个片段。** 资源键会让它们串行，但手改文件绕过了锁。

⚠️ **手改 `polish.toml` 的 `[[segments]]` 会被后处理整份覆写。** 要改就改 `[[events]]`（效果事件）或用 Web 的 `PUT /api/polish/project` 做 patch（`{segments?, layout?, mute_ranges?, stickers?, ...}` 局部更新）。

---

## 四、常见坑

| 症状 | 原因 | 处置 |
|---|---|---|
| `/api/polish/*` 404 | `dir` 传了相对路径 | 传**片段目录绝对路径** |
| `polish.toml not found` | 工程还没 init | 先 `polish init`（或确认 `cut` 的收尾已建） |
| 手改的 `[[segments]]` 没了 | 后处理整份覆写 | 改 `[[events]]`，或用 patch 接口 |
| Web `polish llm` 花了双倍 token | 默认 `full:true` 全量重做 | 传 `{"full":false}` 或用 `llm-segment` |
| 去静音回 409 | 同步接口撞上在跑的任务 | 等一会儿再试 |
| 去静音把对话剪碎了 | 阈值太小 | 调大 `--duration`（默认 3.5 s） |
