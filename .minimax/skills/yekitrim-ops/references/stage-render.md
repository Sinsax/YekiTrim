# 阶段四 · 出片：成片、封面、产物核对

> 本文对应权威源：`crates/yekitrim-cli/src/cli.rs`（`PolishAction::Render/Cover`）、`crates/yekitrim-polish/src/render/AGENTS.md` 与 `crates/yekitrim-server/src/api/polish/AGENTS.md`。
> **命令面或路由变更后必须回来核本文**（本 skill 未配机器门禁，见 SKILL.md 的「本 skill 的漂移风险」一节）。

本阶段产出：**`<片段>/vtuber-clip*.mp4`**（成片）与 **`<片段>/cover*.jpg`**（封面）。

---

## 一、出片前的三道检查

### 1. 底座就绪位（先看，别等跑一半才失败）

```http
POST /api/polish/dhampir-status
{ "project": <id>, "dir": "<片段目录绝对路径>" }
```

回 `{"ready": bool, "binary": ..., "preview": ..., "translator": ..., "font": ..., "contract_version": ..., "problems": [...]}`。

⚠️ **就绪位只在渲染弹窗里查过一次**（避免每次渲染都探文件），CLI 侧看 `yekitrim polish doctor` 的 `[dhampir]` 块。
`GET /api/health` 的 `dhampir_ready` 是它的**布尔投影**（health 免认证 ⇒ 只回布尔、不回路径）。

**`ready:false` 就别起渲染任务** —— 缺什么 `problems[]` 会说清（缺二进制 / 缺转译器 / 缺字体 / 版本契约不符）。

### 2. 转译报告（想知道会丢什么）

```http
POST /api/polish/dhampir-project
{ "project": <id>, "dir": "<片段目录绝对路径>" }
```

回包里的 `translate_report` 有 `drop_count` / `drops[]` / `clamp_count` / `clamps[]`。

- **DROP** = 参照里有、底座根本表达不了 ⇒ 成片里这些效果**就是没有**。
- **CLAMP** = 有对应概念但表达力不够 ⇒ 与原意略有差异。
- **NOTE** = 行为一致。

⚠️ **零 DROP 也要看一眼**：静默的零与"根本没跑报告"长得一模一样。`drop_count == 0` 是**可核对的好消息**。

⚠️ **CLI 侧不用另跑命令**：`yekitrim polish render` 会把报告播报进日志 —— 一条 warn 报 DROP 条数、一条 info 报"0 条 DROP"、一条报 CLAMP 条数，**逐条明细在 `debug` 级**（`RUST_LOG=debug` 才看得到）。想在出片前先知道会丢什么，CLI 侧用 HTTP 的 `dhampir-project` 或 `RUST_LOG=debug`。

### 3. `polish doctor`（CLI）

```bash
yekitrim polish doctor [<dir>]
```

查 ffmpeg、底座（Dhampir）、LLM 配置。

---

## 二、成片

```bash
yekitrim polish render [<dir>] [--renderer dhampir] [--strict]
```

HTTP：`POST /api/polish/render` body `{"project": <id>, "dir": "<绝对路径>", "output_file": ""}`

- `output_file` 是**项目内相对路径**，默认空串 = 用工程 `[project] output`，缺省 `vtuber-clip.mp4`。
- **同名不覆盖** —— 已存在时自动加 `_1` / `_2`。
- `render` / `preview` 会**自动先跑一次 `process`**。

⚠️⚠️ **出片只剩底座这一条腿。** `--renderer` **只有 `dhampir` 一个合法值**：
- 老写法 `wgpu` / `native` **视作 dhampir**（兼容）。
- `chrome` 那条 headless 兜底腿**已整条删除**（2026-10-01）—— 传它会**明确报错**，不会静默换路。
- 认不出的值由 `pipeline.rs` 一处报错（校验不在 CLI 里再抄一份）。

⚠️ **`--strict` 的含义**：转译报告里出现 `DROP`（参照有、底座表达不了）就**拒绝出片**。不是"严格模式质量检查"，是"有丢失就不许出"。

⚠️ **Web 侧的 `renderer` 字段**：不给就不带 `--renderer`（走默认通道）。传了只认 `dhampir`，别的回 **400**（不静默当默认）。

⚠️ **没装 Node / 底座不可用 ⇒ 明确报错，没有第二条路可退**。别指望自动降级。

---

## 三、封面

```bash
yekitrim polish cover [<dir>] [--template <t>] [--renderer takumi]
```

HTTP：`POST /api/polish/cover` body `{"project": <id>, "dir": "<绝对路径>"}`（可带 `"renderer": "takumi"`）

- `--template` 可选：`left-text` / `center-text` / `right-text` / `minimal`。
- ⚠️ **封面的 `--renderer` 只有 `takumi`**（静态光栅化）。老写法 `chrome` 同样**明确报错**。
- 不传时走默认链：显式参数 > `VTEDIT_COVER_RENDERER` > `takumi`（**默认值只有那一处**）。

⚠️ **封面与视频的出片通道互相独立**：视频走底座，封面走 Takumi（静态光栅化），**是不同引擎**。别把它们绑一起判成败。

⚠️ **封面与渲染不互斥**（封面走独立资源键 `dir:…#cover`）—— 导出成片期间也能生成封面。

---

## 四、产物核对

### Web

`GET /api/polish/project?project=<id>&dir=<绝对路径>` 回包里有：

| 字段 | 含义 |
|---|---|
| `rendered_file` | **最新**那一份成片的文件名（含 `_1` / `_2`） |
| `cover_file` | **最新**那一份封面 |
| `artifacts[]` | **全部**版本（成片每个 + 封面每个），按产出先后（旧 → 新） |
| `rendered` / `cover` | 布尔：有没有出片 |

⚠️ **`rendered_file` / `cover_file` 是"最新那一份"，`artifacts` 才是全部历史。** 两者并存，别拿 `artifacts` 替换它们（切片卡片的"已导出"判定与任务日志走的是那两个）。

⚠️ **成片的 stem 跟着工程配置走**（用户可改 `[project] output`），不能写死 `vtuber-clip`。服务端两段查询：先按配置名找，找不到再按默认名找（保住"先用默认名出过片、之后才改配置"的存量产物）。

### CLI

在片段目录里看 `vtuber-clip*.mp4` 与 `cover*.jpg`。**同名不覆盖**，所以会有 `vtuber-clip_1.mp4`、`vtuber-clip_2.mp4`。

---

## 五、收尾日志

⚠️ **渲染 / 封面的收尾日志只报状态、不带路径**：

```
成片已写出
封面已写出
```

这是**刻意**的（verbatim 长路径会撑满任务框那一行）。**别以为日志里没路径就是没产出** —— 实际文件名看产物区 / 片段目录。

---

## 六、投稿（可选）

```http
POST /api/publish/bililive-tools?project=<id>
{ "clips": [], "preset_id": "..." }
```

- `clips` 传 rank 或目录名；**空数组 = 全部**。
- **只建后台任务**，返回 `{id, queued, pending}`。
- B 站登录 / 分区 / 标签 / 封面 / 重试全在 **biliLive-tools** 那边，YekiTrim 只负责把成片放到它看得见的暂存目录。
- ⚠️ **CLI 没有投稿入口** —— 只能走 HTTP。

---

## 七、常见坑

| 症状 | 原因 | 处置 |
|---|---|---|
| 传 `--renderer chrome` 报错 | 那条腿已整条删除 | 用 `dhampir`（视频）/ `takumi`（封面） |
| 出片被拒 | `--strict` 撞上 `DROP` | 先看 `dhampir-project` 的 `translate_report`；接受丢失就去掉 `--strict`，或让底座补齐该效果 |
| 渲染跑到一半失败 | 底座 / Node / 字体缺失 | 出片前查 `dhampir-status` 的 `problems[]` |
| 日志里没有文件名 | 收尾日志刻意不带路径 | 看 `artifacts` / `rendered_file` 或片段目录 |
| 找不到上一版的成片 | 同名不覆盖，旧版在 `_1` | 看 `artifacts[]`（全部版本） |
| `cover` 成功但 `rendered` 是 false | 封面与视频是独立通道 | 分别核对 `cover_file` / `rendered_file` |
