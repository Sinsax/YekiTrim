---
name: yekitrim-ops
description: >-
  操作 YekiTrim（直播录像自动切片工具）的完整流程规程：建工程 → 转写 → 检测事件 → 剪切片段 →
  精修 → 出片/封面/投稿。覆盖 `yekitrim` CLI 与 HTTP API（`/api/*`）两条通道，含状态机、
  认证与作用域、任务轮询、以及会静默产出错误结果的坑。当用户要求"切片 / 检测事件 / 精修 /
  出片 / 生成封面 / 投稿"，或询问 `yekitrim` 命令与 `/api` 端点怎么用时，加载本 skill。
  不要用本 skill 处理"修改 YekiTrim 源码"——那是开发任务，走仓库的 `AGENTS.md` 纪律。
---

# YekiTrim 操作规程

YekiTrim 把一段直播录像变成按事件切好的片段，再精修成成片。本 skill 告诉你**怎么操作它**。

## 何时用哪条通道

| 情况 | 通道 |
|---|---|
| 有工程目录，要在本机直接跑 | **CLI**（默认） |
| 服务已在跑、远程操作、多用户环境 | **HTTP** |
| 要看任务队列与排队位次 | **HTTP** |
| 要机器可读的进度（JSON） | **HTTP**（`GET /api/project-data/status`） |

**默认选 CLI**：不需要会话、没有 CSRF、产物直接落在工程目录。

⚠️ **换通道不是重做**：两条通道落同一份 `<工程目录>/output/`、改同一个 `yekitrim.toml`。**别因为换了通道就重跑一遍。**

## 四阶段流程

按顺序推进，每个阶段做完再进下一个。**不要跳阶段**（状态机会拒）。

| 阶段 | 读 | 产出 |
|---|---|---|
| 一 · 准备 | `references/stage-prepare.md` | `yekitrim.toml` + 素材生效值 |
| 二 · 管线 | `references/stage-pipeline.md` | `output/events.json` + `output/clips/` |
| 三 · 精修 | `references/stage-polish.md` | `<片段>/polish.toml` + 后处理产物 |
| 四 · 出片 | `references/stage-render.md` | `<片段>/vtuber-clip*.mp4` + `cover*.jpg` |

**跨阶段共用的一份**：`references/channels.md` —— CLI/HTTP 速查、认证与 CSRF、作用域、任务轮询、阶段↔通道↔产物对照表。

## 开工前的三条必查

顺序别换，能省掉一整轮重跑。

1. **环境**：`yekitrim doctor`（账号 / 磁盘 / 锁 / 服务可达性）+ `yekitrim polish doctor`（ffmpeg / LLM 配置 / 底座就绪位）。⚠️ **`doctor` 不报 ffmpeg、模型、LLM 配置** —— 那是 `polish doctor` 与 `<data>/models/`、`<data>/users/<uid>/llm.toml` 的事。
2. **进度**：`yekitrim status`（人读文本）或 `GET /api/project-data/status?project=<id>`（JSON，含 `current_stage`）。
3. **要不要重跑**：看**目标那一级的产物在不在**，不看阶段号。已有产物 ⇒ 用**单级命令**重跑；没产物 ⇒ 跑 `process` 补齐。

## 状态机（硬约束）

`extract`(1) → `transcribe`(2) → `detect`(3) → `cut`(4)。

- 跑第 N 级要求 `current_stage >= N-1`；`stage > current + 1` ⇒ **拒绝**。
- `current_stage` **不持久化**，从输出文件存在性推导。
- `correct`（LLM 订正）**无状态机门槛**，可独立运行。

## 红线（每次都要看）

| # | 红线 | 后果 |
|---|---|---|
| 1 | **`process` 只补齐未完成的阶段** | 想重跑某一级必须用**单级命令**（`transcribe` / `detect` / `cut`）。用 `process` 重跑是**静默无效**的 |
| 2 | **`init --force` 会丢东西** | 整份重写把 `[project.materials]`、`transcript_file`、`[cutting] output_dir` 换回模板值；`output_dir` 一变，已有产物在工程视角里直接消失。**除非用户明确要求重建，不要自己加 `--force`** |
| 3 | **无 LLM key 时 `detect` 会降级** | 不报错，但产出**单个默认事件覆盖整段视频**。每次 detect 后检查 `events.json` 的**事件条数** |
| 4 | **`--renderer` 只有 `dhampir` 合法**（封面 `takumi`） | `chrome` 那条腿已整条删除，传它**明确报错**；不静默换路 |
| 5 | **`--strict` 遇 `DROP` 拒绝出片** | 不是质量检查，是"有丢失就不许出"。先看转译报告再决定 |
| 6 | **HTTP 任务 404 = 记录已失效** | 任务表在内存里，**服务重启会清空全部历史** ⇒ 停止重试并如实报告，别无限轮询 |
| 7 | **取消 ≠ 立刻停** | 取消只在**批次/窗口边界**生效；当前那个 ffmpeg / LLM 批次可能还在跑完。取消后别立刻重跑同一级 |
| 8 | **不删 `output/`**、**不手改 `polish.toml` 的 `[[segments]]`** | 后处理会整份覆写 `[[segments]]`；改用 `[[events]]` 或 patch 接口 |
| 9 | **不在有 `polish_*` 任务在跑时从另一侧改同一片段** | 长任务写 `polish.toml` 走锁内更新；手改文件绕过锁 |
| 10 | **账号命令只认 `YEKITRIM_DATA_DIR`** | `yekitrim user passwd` 没有 `--data-dir` 参数 ⇒ 改密与启动必须是同一份账本，否则"改密成功"但服务器仍用初始密码 |

## 失败处置顺序

1. **看状态**：`yekitrim status` / `GET /api/project-data/status` —— 这一步就说明了跑到哪、哪一级缺产物。
2. **看终态**：HTTP 查 `GET /api/jobs/<id>`（`succeeded` / `failed` / `cancelled` / 404）；CLI 看退出码（非 0 就是失败）。
3. **看日志**：CLI 用 `RUST_LOG=info`；Web 用 `GET /api/admin/logs`（**仅 admin**）。
4. **别盲目重试**：409 = 资源冲突或状态机拒绝（等或换方式）；429 = 限流（退避）；404 = 不存在（改路径，别重试）。

## 本 skill 的漂移风险

⚠️ **本 skill 没有机器门禁**（用户明确选择）。命令面或路由一变，它会**静默过期**。

每份 reference 顶部都写了它对应的权威源码路径。**改动以下任一文件后，回来核一遍**：

- `crates/yekitrim-cli/src/cli.rs`（命令面）
- `crates/yekitrim-server/src/api/routes.rs`（路由面）
- `crates/yekitrim-core/src/config/types.rs`（状态机推导）
- `crates/yekitrim-service/AGENTS.md` 与各模块卡（领域语义）

本 skill **只列实际会用到的端点**，不复制整张路由表 —— 少复制就是少漂移面。
