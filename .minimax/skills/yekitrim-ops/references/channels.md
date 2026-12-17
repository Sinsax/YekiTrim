# 通道细节：CLI 与 HTTP API 速查

> 本文对应权威源：`crates/yekitrim-cli/src/cli.rs`（命令面）与 `crates/yekitrim-server/src/api/routes.rs`（路由面）。
> **命令面或路由变更后必须回来核本文**（本 skill 未配机器门禁，见 SKILL.md 的「本 skill 的漂移风险」一节）。

本文件是**跨阶段的横切关注点**：认证、CSRF、作用域、任务轮询。这四件事在每个阶段都要用，所以集中在这里，阶段文件只写"本阶段跑什么"。

---

## 一、阶段 ↔ 通道 ↔ 产物 对照表

这张表是本文件的核心：**一个阶段，CLI 怎么跑、Web 怎么跑、产物落在哪**。

| 阶段 | CLI | HTTP | 产物 |
|---|---|---|---|
| **准备**：建工程 | `yekitrim init <video> [--danmaku <f>]` | `POST /api/projects`（仅 admin，`kind=local`） | `<工程目录>/yekitrim.toml` |
| **准备**：选素材 | 改 `yekitrim.toml` 的 `danmaku_file` / `transcript_file` | `POST /api/project-data/assets` | `yekitrim.toml` 的生效值 + `[project.materials]` 清单 |
| **准备**：查进度 | `yekitrim status`（人读文本） | `GET /api/project-data/status`（JSON，含 `current_stage`） | — |
| **准备**：体检 | `yekitrim doctor [--url <base>]` | `GET /api/health`（免认证） | — |
| **管线 1**：抽音频 | `yekitrim extract` | `POST /api/project-data/pipeline` `{"stage":"extract"}` | `output/video.wav` |
| **管线 2**：转写 | `yekitrim transcribe` | 同上 `{"stage":"transcribe"}` | `output/video.srt` + `output/transcript.json` |
| **管线 2.5**：LLM 订正 | `yekitrim correct [-t <file>]` | `POST /api/project-data/correct` | `output/video_llm.srt` |
| **管线 3**：检测事件 | `yekitrim detect [-t <file>]` | 同上 `{"stage":"detect"}` | `output/events.json` |
| **管线 4**：剪切 | `yekitrim cut` | 同上 `{"stage":"cut"}` | `output/clips/clip-NN/*` + `clips_order.txt` + `publish_config.json` |
| **精修**：建工程 | `yekitrim polish init [<dir>]` | `POST /api/polish/init` | `<片段>/polish.toml` + `data/` + `sfx/` |
| **精修**：LLM 方案 | `yekitrim polish llm [<dir>]` | `POST /api/polish/llm` | `polish.toml` 的 `[[segments]]` |
| **精修**：后处理 | `yekitrim polish process [<dir>]` | `POST /api/polish/process` | `data/subtitles.json`、位置与资源 |
| **精修**：去静音 | `yekitrim silence [files...]` | `POST /api/polish/silence` | `polish.toml` 的 `mute_ranges`（**不改视频**） |
| **出片**：成片 | `yekitrim polish render [<dir>]` | `POST /api/polish/render` | `<片段>/vtuber-clip*.mp4` |
| **出片**：封面 | `yekitrim polish cover [<dir>]` | `POST /api/polish/cover` | `<片段>/cover*.jpg` |
| **投稿** | 无 CLI 入口 | `POST /api/publish/bililive-tools` | 任务 + biliLive-tools 侧 |

⚠️ **"准备"阶段的 HTTP 通道只有 admin 能用**：`POST /api/projects` 与 `POST /api/fs/list` 都是 admin-only（普通用户回 403）。普通用户走录播姬入库或 B 站链接通道建项目。

⚠️ **CLI 与 HTTP 的产物是同一份**：两边都落 `<工程目录>/output/`，都改同一个 `yekitrim.toml`。**换通道不是重做**。

---

## 二、CLI 速查

### 全局

- 二进制名 `yekitrim`。全局选项只有 `-c/--config <path>`（默认 `./yekitrim.toml`）。
- ⚠️ **`init` 的 `--config` 是写出路径**（缺省 = 输入视频同级目录的 `yekitrim.toml`），**不读**全局 `cli.config`；但它和全局 `-c` 在 clap 里是**同一个 id**，所以 `yekitrim -c A.toml init v.mp4` 会写到 `A.toml`。`init` **之后**再写 `-c` 会被 clap 直接拒（那个位置只有 `--config`）。
- 其余所有分支一律把全局 `cli.config` 当**读**的配置路径。

### 状态标记口径（`yekitrim status` 的输出）

```
视频工程: input.mp4
当前进度: Stage #2

  [✓] AudioExtractor
  [✓] Transcriber
  [→] EventDetector
  [·] Cutter
```

`current_stage` = **最后跑完的** stage（不是"正在跑的那一级"）。标记：`num <= current` → `✓`；`num == current + 1` → `→`；其余 `·`。

⚠️ **`status` 没有机器可读输出**（全仓无 `--json`）。要 JSON 就走 `GET /api/project-data/status`。
⚠️ **工程配置不存在时 `status` 报错并非零退出**（不伪装成"全新工程"）—— 脚本里 `status && 下一步` 因此是对的。

### 输出目录与配置

- 数据根 = `YEKITRIM_DATA_DIR` ?? `<exe同级>/data/`。账本 `<data>/ledger/yekitrim.db`、日志 `<data>/logs/`、模型 `<data>/models/`、账号配置 `<data>/users/<uid>/{config,llm}.toml`。
- ⚠️ **`yekitrim download` 的 `--help` 文案说模型下到 `.yekitrim/`，那是过期注释** —— 实际落点是 `<data>/models/`（`path::models_dir`）。
- **程序配置只有一个位置** = `<data>/users/<uid>/config.toml`；LLM 配置 = `<data>/users/<uid>/llm.toml`（**含明文 api_key**）。
- ⚠️ **`yekitrim user passwd` 等账号命令只认 `YEKITRIM_DATA_DIR` 环境变量**（没有 `--data-dir` 参数）⇒ 改密与启动必须是同一份账本，否则"改密成功"但服务器仍用初始密码。

---

## 三、HTTP 速查

### 认证

1. `POST /api/auth/login` body `{"username":"...","password":"..."}` → 200 + `Set-Cookie`：
   - `yekitrim_sid`（HttpOnly，会话 id）
   - `yekitrim_csrf`（双提交令牌，**可读**）
   回包体：`{ok, user, must_change_password}`。
2. **写请求必须带 `X-CSRF-Token: <yekitrim_csrf 的值>`**（双提交）。`GET` 不需要。
3. 会话 7 天滑动续期。

⚠️ **免登录白名单只有 6 条**：`GET /health`、`POST /auth/login`、`POST /auth/register`、`POST /ingest/bililive/:token`、`POST /ingest/webhook/:token`、`POST /shutdown`。**其余全部要会话**，未登录一律 401。

⚠️ **初始密码**：首次启动生成管理员并**只打印一次**，同时写 `<data>/initial-admin-password.txt`（首次登录成功后自动删）。**仍在用初始密码时**，服务端只放行改密 / 登出 / 自查，其余接口一律 **403**；对外监听（`--allow-remote`）会**拒绝启动**。

⚠️ **本地免登录模式**（`yekitrim-tray` 起的 `--local-no-auth`）不在上面这条路径里：它跳过会话与 CSRF，**但只允许 loopback**，且同机任何进程都能调这套 API。非本机场景别指望它。

### 作用域

1. `GET /api/projects` → 数组，每条带**数字 `id`**（只用这个，不要自己编）。
2. 之后所有 `/api/project-data/*` 与 `/api/polish/*` 都带 `?project=<id>`。
3. `/api/polish/*` 的**写请求体**还要带 `dir` = **片段目录的绝对路径**（不是项目内相对路径；传相对路径必然 404，且"查不到目录"与"路径写错"长得一样）。

⚠️ **不再接受任意路径**：未登记进账本 `projects` 表的路径一律 404。服务端按 `?project=` **现场解析**归属。

### 任务生命周期

```
POST /api/project-data/pipeline?project=3  {"stage":"detect"}
  → {ok:true, id:"...", queued:false}      # queued=true = 进队列，不是失败
GET /api/jobs/<id>                          # 轮询（建议 2s 间隔）
  → {status:"running"|"queued"|"succeeded"|"failed"|"cancelled", ...}
POST /api/jobs/<id>/cancel                  # 取消
```

- 终态：`succeeded` / `failed` / `cancelled`。看到这三个就停。
- ⚠️ **404 = 任务记录已失效**（任务表在内存里，**服务重启会清空全部历史**）⇒ 停止重试，报"记录已失效"，别无限轮询。
- SSE 通道 `GET /api/jobs/<id>/events`（事件流）也可，但**脚本用轮询更简单**。

### 队列语义（"为什么在等"）

`GET /api/jobs` 每条带：`class`（`light`/`medium`/`heavy`）、`class_cap`、`queue_position`、`priority`、`resources`。

- 三档按**本地资源占用**分，不按时长：`light` 不占闸门、`medium` 上限 3、`heavy` 上限 2。
- **两个正交轴**：档位名额 **且** 资源键不相交才立刻开跑。冲突**不再 409，是排队**。
- `queue_position` 是**同档里的名次**（1 起），不是"还要等几个人"。
- 只有**同步接口**（去静音 / 删片段 / 改屏蔽轨道 / 封面配置）冲突时才回 **409**。

### 错误码速查

| 码 | 含义 | 该做什么 |
|---|---|---|
| 401 | 未登录 / 会话过期 | 重新登录拿 cookie |
| 403 | 权限不足（admin-only / 仍在用初始密码 / 资源被禁） | 看文案决定：换 admin 账号还是先改密 |
| 404 | 路由不存在 / 项目未登记 / 任务记录已失效 | 未登记的路径要先 `POST /api/projects`；任务 404 = 停 |
| 409 | 资源冲突（同步接口）/ 状态机拒绝 / 转写已完成 | 看文案；409 是"等一下或换方式"，不是重试 |
| 429 | 限流（按 IP） | 退避后重试 |
| 400 | 请求体不对 / 白名单外 | 按文案改参数 |

⚠️ **未注册的 `/api/*` 返回 404 + JSON**，不会回退成 SPA HTML。别把 404 当成"服务没起来"。

---

## 四、两条通道的取舍

| 维度 | CLI | HTTP |
|---|---|---|
| 会话 | 不需要 | 需要登录 + CSRF |
| 作用域 | 直接用目录路径 | 必须先拿数字项目 id |
| 进度可读性 | 人读文本（`status`） | JSON（`project-data/status`） |
| 长任务 | 阻塞到结束，退出码即结果 | 异步任务，需轮询 |
| 远程 / 多人 | 不行 | 可以 |
| 排队可见性 | 没有 | 有（`class` / `queue_position`） |
| 产物落点 | 同一个 `<工程目录>/output/` | 同左 |

**默认选 CLI**（不需要会话、无 CSRF、产物直接落盘）。**选 HTTP** 的理由只有三个：服务在跑且你要远程操作；多用户环境；需要看任务队列与进度。
