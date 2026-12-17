# 阶段一 · 准备：建工程、选素材、前置检查

> 本文对应权威源：`crates/yekitrim-cli/src/cli.rs`（`init` 分支）与 `crates/yekitrim-server/src/api/projects.rs`、`api/project_data/assets.rs`。
> **命令面或路由变更后必须回来核本文**（本 skill 未配机器门禁，见 SKILL.md 的「本 skill 的漂移风险」一节）。

本阶段产出：**一个可用的工程**（`yekitrim.toml`）+ **正确的素材生效值** + **确认过的环境**。

---

## 一、开工前的三条必查（顺序别换）

先查状态再动手，能省掉一整轮重跑。

### 1. 环境体检（**两处命令，各管一半**）

```bash
yekitrim doctor            # 账号 / 磁盘 / 锁 / 服务可达性
yekitrim polish doctor     # ffmpeg / LLM 配置 / 底座就绪位
```

⚠️ **`yekitrim doctor` 不报 ffmpeg、ASR 模型、LLM 配置** —— 它只报：数据目录可写性与剩余磁盘、账号账本与初始密码状态、会话数、单实例锁、运行日志目录、对本机 `/api/health` 的可达性。

各检查项的真实落点：

| 要查的东西 | 去哪查 |
|---|---|
| 磁盘余量、数据目录可写性、账号、初始密码、单实例锁、服务可达性 | `yekitrim doctor` |
| ffmpeg 在不在 | `yekitrim polish doctor` |
| LLM 配了没（api_key） | `yekitrim polish doctor` 的 `LLM:` 那行 |
| 底座（Dhampir）能不能用 | `yekitrim polish doctor` 的 `[dhampir]` 块 |
| ASR 模型在不在 | 看 `<data>/models/` 目录；缺就 `yekitrim download`（约 1.1 GB） |
| 磁盘余量够不够跑这一级 | `[cutting] min_free_gb`（默认 2 GB），**阶段开工前预检**，不够整个阶段停下 |

Web 等价：`GET /api/health`（免认证）+ `GET /api/doctor`（**有模型状态**）+ `POST /api/polish/dhampir-status`（底座六项就绪位）。⚠️ `health` **不回任何路径**、不回账号数、不回"是否仍用初始密码" —— 要那些走 `doctor` 或 `GET /api/me`。

### 2. 当前进度

```bash
yekitrim status
```

人读文本，标记口径见 `references/channels.md`。⚠️ **工程配置不存在时会报错并非零退出** —— 那是"这个目录不是工程"，不是"全新工程"。

Web 等价：`GET /api/project-data/status?project=<id>` → JSON，含 `current_stage`（数字）。

**`current_stage` 的推导表**（不持久化，从输出文件存在性反推）：

| 文件存在 | 推导阶段 |
|---|---|
| `output/video.wav` 或 `audio_file` 非空 | Stage 1 |
| `output/transcript.json` 或 `video.srt` 或 `transcript_file` 非空 | Stage 2 |
| `output/events.json` 或 `events_file` 非空 | Stage 3 |
| `output/clips/clips_order.txt` 存在 | Stage 4 |

### 3. 决定跑哪一级

`current_stage` 告诉你**已经做到哪**，但你还要知道**要不要重跑**。判断依据是**目标那一级的产物在不在**，不是阶段号：

- 目标级已有产物 ⇒ 用**单级命令**重跑（见阶段二），别用 `process`。
- 目标级没产物 ⇒ 跑 `process` 补齐，或跑单级命令。

⚠️ **`process` 的语义是「补齐未完成的阶段」**，不是「从头重跑」。已有产物的阶段一律跳过。改完 prompt / 模型想重跑，**必须用单级命令**。

---

## 二、建工程

### CLI

```bash
yekitrim init <video> [--danmaku <file>] [-o, --output <dir>]
```

- `<video>` **必填**，扩展名只收 `mp4` / `mkv` / `mov` / `avi` / `flv` / `webm` / `mts` / `m2ts`。**传目录直接报错**。⚠️ **白名单不含 `ts`** —— 录播的分片常是 `.ts`，要么先转封装成 `.mp4`，要么走录播姬入库通道（那边会把多分片合并成 `source.mp4`）。
- `--danmaku` 是 ASS 格式的弹幕文件。不传则自动找视频同名的 `.ass`，存在就写进配置。
- ⚠️ **自动发现只认同名 `.ass`，不认 `.xml`**。录播姬写的 `.xml` 必须**显式给 `--danmaku`** —— 否则弹幕静默缺失：热度退化成纯字幕密度、`clip.dm.srt` 不生成、**且不报错**。（解析器本身认 `.xml` / ASS / SRT 三种，只是发现环节不认 `.xml`。）
- `-o/--output` 默认 `./output`。
- `--config` 是 `yekitrim.toml` 的**写出路径**，缺省 = 输入视频同级目录。

⚠️ **目标 `yekitrim.toml` 已存在时默认拒绝覆盖。** `init` 是整份重写，会把 `[project.materials]`（素材清单 / ASR 槽位）、`transcript_file`、`[cutting] output_dir` 一起换回模板值 —— **`output_dir` 一变，已有产物在工程视角里直接消失**。

要重建必须显式加 `--force`（会先备份成 `yekitrim.toml.bak-<yyyymmdd-hhmmss>`）。⚠️ **除非用户明确要求重建，不要自己加 `--force`** —— 那会静默丢掉素材清单与已有产物。

### HTTP（仅 admin）

```http
POST /api/projects
{ "source": { "kind": "local", "dir": "<服务器上的目录绝对路径>", "input": "<目录里的视频名>", "danmaku": "<可选>" } }
```

- ⚠️ **只有 admin 能用**（普通用户 403）。服务端**不接受上传**，只登记服务器上**已有**的文件。
- `input` 留空 = 自动挑目录里第一个视频（按文件名排序，认 `mp4`/`flv`/`mkv`/`ts`）。
- ⚠️⚠️ **这个"自动挑第一个"是静默的**：录播目录常是多个分片，静默取第一个 = **悄悄丢掉大半场**。**显式给 `input`。**
- `kind` 只支持 `local`；`bilibili` / `recorder` 会被**明确拒绝**并指路到各自的入库入口。
- ⚠️ **`local` 来源不自动发现同名 `.ass`**（那是 CLI `init` 的语义），弹幕要显式给 `danmaku`。
- 目标目录里**已有 `yekitrim.toml` 时只登记、不覆盖**（除非显式给 `overwrite: true`）—— 保护手改过的工程设置。

---

## 三、选素材（弹幕 / 字幕）

素材分两层：**生效值**（当前用哪一份）+ **清单**（`[project.materials]`，能一键切回来）。

- 生效值：`yekitrim.toml` 顶层的 `danmaku_file` / `transcript_file`。
- 清单：`[project.materials]` 的 `transcript` / `danmaku` 数组。

### CLI

直接改 `yekitrim.toml` 的顶层键。⚠️ **工程级配置只允许带「按工程变化」的段**（`[asr]` / `[detection]` / `[cutting]` / `[sfx]`）—— 别把 `[llm]` / `[auth]` / `[ingest]` 抄进工程文件，那些含密钥或平台配置。

### HTTP

```http
POST /api/project-data/assets?project=<id>
{ "kind": "danmaku", "path": "dm.xml" }              # 清单里的一条 / 项目内相对路径
{ "kind": "danmaku", "dir": "<服务器目录>", "name": "<文件名>" }   # 服务器目录里选的（目录与名分开发）
{ "kind": "danmaku", "path": "" }                    # 只清生效值，清单不动（候选还在）
{ "kind": "danmaku", "action": "remove", "path": "dm.xml" }     # 从清单摘掉
```

- ⚠️ **`{path:""}` 只清生效值、不动清单** —— 候选还在，随时能切回来。
- ⚠️ **`action:"remove"` 只是从清单移除，不删磁盘文件**。它正好是生效值时连带清掉 `*_file`；**ASR 产物（文件还在）服务端一律拒绝 400**。
- 读：`GET /api/project-data/assets?project=<id>` → 生效值 + 状态 + 候选 + `slots`（各 ASR 模式的产物是否已出过，**服务端算**，别自己从 items 推）。

---

## 四、素材来源的默认行为

| 来源 | 弹幕预载 |
|---|---|
| `recorder`（录播姬入库） | ✅ 预载（入库时已搬进工程并写进 `yekitrim.toml`） |
| `local`（CLI init / 服务器文件） | ❌ **不预载**，只列候选让你点 |
| `bilibili`（B 站下载） | ✅ 预载（价值就在弹幕，`popularity` 排序靠它） |

⚠️ CLI `init` 与 Web `kind=local` **不同**：CLI 会自动发现同名 `.ass` 并写进配置，Web 不会。走 Web 时弹幕要显式指定。

---

## 五、常见坑

| 症状 | 原因 | 处置 |
|---|---|---|
| `init` 报"已存在" | 目标 `yekitrim.toml` 在 | 确认是不是要重建；要重建才加 `--force` |
| 重建后产物"消失" | `output_dir` 被换回模板值 | 别重建；改配置请改 `[cutting] output_dir` |
| `detect` 跑完只有 1 个事件 | **没有 LLM key** ⇒ 降级成"单个默认事件覆盖整段视频" | 检查 `<data>/users/<uid>/llm.toml` 有没有 api_key；配好后**用单级 `detect` 重跑** |
| Web 建工程 403 | 普通用户 | 走录播姬入库或 B 站通道；或用 admin |
| Web 建工程 404 | 目录没登记 | 先 `POST /api/projects` 登记 |
| `status` 说找不到工程 | 目录不对 / 该目录不是工程 | 换目录或用 `-c` 指到正确的 `yekitrim.toml` |
