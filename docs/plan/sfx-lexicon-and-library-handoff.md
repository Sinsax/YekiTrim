# 音效词表修复 + 素材库「音效」页 —— 移交 Claude Code 的提示词与验收单

> 这份文档是给**新开的 Claude Code 会话**的交接。它在 `F:\Sinsa\Code\YekiTrim` 里直接读得到
> 代码与 `git diff`，所以**不必重贴源码**；这里只写：改了什么、为什么、还剩什么没验、
> 以及哪些地方最容易踩。
>
> 一句话背景：精修的音效有两条腿 —— ①LLM 在事件里写 `sfx`/`name`；②`process` 的
> `SFX_RULES` 关键词兜底 + 自动补位。**这两条腿的词表整片是死的**（23 条规则 22 条无效，
> LLM 示例也不对）。本次修复词表，并给素材库加了第四个页签「音效」（只读预设库 + 试听 + 屏蔽）。

---

## 0. 先跑这三条（确认基线，30 秒）

```bash
git status --short          # ⚠️ 会有 100 多条 —— 其中约 22 个文件是这一批（见 §2），
                            #    其余是你之前「资产布局收敛 / v0.6.0」那批未提交的改动，别混为一谈
cargo test -p yekitrim-polish --lib sfx
cargo test -p yekitrim-polish --lib assets::sfx_catalog
```

⚠️ **已知的一条编译错误已经修了**（上一轮你在本机跑出来的 `E0277`）：
`process/mod.rs::sfx_rules_have_non_empty_keywords` 里的
`for (keywords, tag) in super::sfx::all_rules()` 要写成 `for &(keywords, tag) in …` ——
`all_rules()` 返回 `&[(&[&str], &str)]`，不加 `&` 拿到的是 `&&[&str]`，对它 `for k in keywords`
不是迭代器。**如果这两条还有红，先修到绿再往下走。**

---

## 1. 这批改动要解决的三个真问题

### 1.1 词表漂移（最主要，用户报的「没声音」根因）

`crates/yekitrim-polish/src/process/sfx.rs` 的 `SFX_RULES` 原来整片指向**日文 tag**
（`tag:爆発` / `tag:コメディ` / `tag:ドア` / `tag:雨` / `tag:歩く` …），而
`crates/yekitrim-polish/assets/sfx_catalog.json`（1213 组 / 2118 变体 / **84 个 tag**）
的 tag 词表**全是中文策展词**。后果是**全链路零报错**：

- `resolve_sfx_tag` 返回 `None` ⇒ **自动补位一条音效都加不上**；
- LLM 照抄提示词里的 `tag:爆発` ⇒ 落地时被「宁缺毋滥」清空；
- 日志只有一行 `⚠ sfx 「…」: 无法匹配到音效，已移除`，成片**只是没声音**。

实测只有 `魔法` 这一条碰巧对得上。**23 条规则 22 条失效。**

### 1.2 变体名带子目录（同族的第二个静默失败）

catalog 里 **46 组的 56 个变体**名字自带子目录（全部在 `french01` 页：
`Crowds/xxx.mp3` / `City_french/xxx.mp3`）。原来照原名写盘 ⇒ 落到 `sfx/Crowds/` 下，
而出片侧按 `sfx/<name>.mp3` 找 ⇒ `pipeline.rs` 只 warn 一句「音效文件缺失」，成片少一声。

### 1.3 素材库没有音效入口

素材库原来只有 视频/贴纸/字体。音效在界面上只有一个**不可试听**的下拉（编辑器
`SfxPicker`，60 条上限）。用户要求：加一个页签，小森平那套作为**预设不可删除**
（用户口径「毕竟是网络规则不占用内存」—— 实际是运行时按需下载，库本体不在仓库里）。

---

## 2. 改动清单（按 crate 分组，全部已在工作区）

### `crates/yekitrim-polish`

| 文件 | 改了什么 |
|---|---|
| `src/process/sfx.rs` | `SFX_RULES` 23 条全部换真实中文 tag；新增 `#[cfg(test)] all_rules()` 只读视图 |
| `src/process/mod.rs` | `sfx_rules_match_keywords` 的期望值换真实 tag；**新增** `sfx_rules_all_resolve_against_catalog`（走 `resolve_sfx_tag` 的常驻守卫）与 `sfx_rules_have_non_empty_keywords`；`sfx_auto_fill…` 的期望值同步 |
| `src/assets/sfx_catalog.rs` | **新增** `variant_stem()`（唯一扁平化规则：去 `.mp3`、`/` 与 `\` 换成 `-`）与 `variant_source()`（键 → 原变体名 + 源 URL）；`lookup_variant` 改走 `variant_stem`；新增 2 条测试（扁平化 + **2118 变体全量往返**） |
| `src/assets/downloader.rs` | `download_one_sfx` 的写盘名走 `variant_stem`、源 URL 仍用原变体名；**新增** `fetch_sfx_bytes()`（试听用的单条抓取，含 `sound_os2/` 备用目录规则） |
| `src/llm/segment.rs` | few-shot 里 `"sfx":"tag:爆発"` → `tag:打击格斗`；一条单测里的同款 |
| `src/llm/contract_tests.rs` | 钉死的 `tag:爆発` 契约用例 → `tag:打击格斗` / `tag:爆笑搞笑` |

### `crates/yekitrim-core`

| 文件 | 改了什么 |
|---|---|
| `src/path.rs` | **新增** `cache_dir()` / `cache_dir_in()`（`<data>/cache/`，可丢弃缓存）；`data_root_is_flat…` 那条测试补了一行断言 |
| `src/owner.rs` | ⚠️ **doc 注释里我误删的一个换行已恢复**，这份文件相对 HEAD 的 116 行增删是**你那批布局迁移**的，不是我的 —— 别以为是我改的，也别 revert 它 |

### `crates/yekitrim-server`

| 文件 | 改了什么 |
|---|---|
| `src/api/polish/assets.rs` | `polish_sfx_catalog` 改成按 **owner** 读黑名单（原来读进程默认 owner）+ `include_blacklisted=1` + 条目带 `variants`/`blacklisted` + 顶层带 `blacklist`/`tags`；**新增** `polish_sfx_preview`（抓源站 → `<data>/cache/sfx/` → Range 供出）与 `polish_sfx_blacklist_put`（整份覆盖 `[sfx] blacklist`） |
| `src/api/polish/mod.rs` | 显式再导出三个新 handler |
| `src/api/routes.rs` | `/polish/sfx-preview`、`/polish/sfx-blacklist` **挂在 `assets` 路由组（不挂 `enforce_scope`）** —— 音效库不属于任何工程 |

### `webui`

| 文件 | 改了什么 |
|---|---|
| `src/api/polish.js` | `fetchSfxCatalog` 加 `{includeBlacklisted}`；**新增** `sfxPreviewUrl()` / `putSfxBlacklist()` |
| `src/components/MediaLibrary.vue` | 新增「音效」页签：`TABS`(≈377) / 筛选框 + `sfxShown`(≈696) / 右栏变体列表 + `playVariant`(≈943) / 屏蔽开关 `toggleBlacklist`(≈975) / `stopSfx`(≈927) / 隐藏 `<audio ref="sfxAudio">` / `onBeforeUnmount(stopSfx)`。行号是 2026-11-27 的，**以 `git diff` 为准**（别按行号改） |
| `scripts/check-polish-page-loads.mjs` | 三个页签 → **四个**（新页签最容易带进「setup 里用了没 import 的标识符」这类错） |

### docs / 模块卡

`docs/polish-events-reference.md`（真实 tag + 一段「词表只有中文这一份」的警告）、
`docs/server-api.md`（三个端点与两条安全性质）、`docs/file-layout.md`（`cache/`）、
`docs/webui-components.md`（四类素材 + 音效页规则）、
以及五张卡：`polish/src/assets`、`polish/src/process`、`server/src/api/polish`、`webui/src/api`、`webui/src/components`。
**卡片预算已核过（`check_module_map.py` 绿）**，往后加规则前先看最坏链余量。

---

## 3. 已跑过的门禁（在我这边，Linux 沙盒、无 cargo）

绿：`scripts/check_module_map.py`（38 模块 7 项）、`scripts/check_module_boundaries.py`（740 文件 0 违规）、
`scripts/check-api-contract.mjs`（100 条前端字面量全命中路由）、`webui/scripts/check-layout-invariants.mjs`、
`scripts/check-preview-audio.mjs`（34 项）、`scripts/check-preview-engine.mjs`、`scripts/check-sfx-fade-parity.mjs`、
`scripts/check-sticker-picker-flow.mjs`、`scripts/check-llm-models.mjs`、`scripts/check-effect-registry.mjs`，
外加一个**一次性的词表对账脚本**（结果：规则 0 条指向不存在的 tag、提示词/契约 0 处）。`MediaLibrary.vue` 用
`@vue/compiler-sfc` 单独编译过。

跳过（沙盒环境所限，**需要你在本机跑**）：`check-dhampir-wiring.mjs`（缺同级 `../Dhampir` 仓）、
`check-polish-page-loads.mjs` / `check-sticker-picker-layout.mjs`（要 Chrome + 起着的服务）、
`npm run build`（`node_modules` 是 Windows 装的，缺 `@rollup/rollup-linux-x64-gnu`）。

⚠️ **`.workbuddy/gates.mjs` 不存在**（`docs/plan/architecture-optimization-2026-10-15.md:130` 自己写了这件事），
所以没有一个"统一门禁"在等着补跑。

---

## 4. 验收单（按顺序，全绿才算完）

```bash
# ① 编译 + 单元测试（重点：词表守卫、2118 变体往返、自动补位）
cargo check --workspace --all-targets
cargo test -p yekitrim-polish --lib sfx
cargo test -p yekitrim-polish --lib assets::sfx_catalog
cargo test -p yekitrim-polish --lib llm::contract
cargo test -p yekitrim-server            # 316 条，改动前是 313 passed / 3 ignored

# ② 前端（dist 入库，所以必须重建 —— 你的 .built-from 已经变成 c0a1e13de7b2eb64）
npm --prefix webui run build

# ③ 纯 JS 门禁（在不在这台机器上都能跑的那几条重点）
node scripts/check-api-contract.mjs
node webui/scripts/check-layout-invariants.mjs
node scripts/check-preview-audio.mjs
node scripts/check-sfx-fade-parity.mjs

# ④ 有同级 Dhampir 仓时
node scripts/check-dhampir-wiring.mjs

# ⑤ 起了服务 + 有 Chrome 时（会点四个页签，专门抓 setup 未 import）
node webui/scripts/check-polish-page-loads.mjs

# ⑥ 只降不升的预算（新增代码可能带进 clippy 告警）
node scripts/check-clippy-budget.mjs
```

### 手工冒烟（30 秒，界面侧唯一能验的）

1. 起服务 → 首页素材库 → 点**音效**页签：应列出 1213 组（计数在头部），筛选框输入「爆炸」「恐怖」能收窄。
2. 点「爆炸3」→ 右栏列变体 → 点「试听」：**第一次**会有几百毫秒「抓取中…」（服务端在抓源站），
   之后立刻出声；按钮变「停止」；点另一条会切过去。
3. 点「屏蔽这一组」→ toast；刷新页面后该条带「已屏蔽」徽标；再点「解除屏蔽」能恢复。
4. 打开精修编辑器 → 时间轴音效泳道 → 属性面板的下拉里，**刚屏蔽的那组应该看不到**（同一份 owner 黑名单）。
5. 断网后点一条**没缓存过**的试听：应给一句「这一条试听不可用（…）」而不是静默。

### 出片侧（这条是真正的价值验证）

跑一段**命中规则**的素材（台词里含「笑/炸/敲门/下雨」之一），然后看 `process` 日志：

```bash
# 以前：这条日志根本不出现（补位 0 个时不打）或只打 ⚠ 无法匹配到音效
# 现在：  ➕ 自动补位 N 个 sfx 事件 (预算余量 …)        ← process/mod.rs:1078
```

再确认成片 `sfx/` 目录里真落了文件，且**没有**出现 `sfx/Crowds/` 这种子目录（那是 1.2 没修好）。

---

## 5. 最容易踩的四处（改之前先读）

1. **别在别处再写一份扁平化规则。** 键的唯一来源是 `sfx_catalog::variant_stem`；
   反查原始变体名/URL 的唯一来源是 `variant_source`。两处各写一遍就是这次 1.2 那种漂移的成因。
2. **试听不许让浏览器直连 `taira-komori.net`。** 站方声明免费可商用但要求**不转载音效 URL**
   （`THIRD-PARTY-NOTICES.md` 有原文）。所有 `<audio>` 的 `src` 必须走 `/api/polish/sfx-preview`。
3. **`variant` 是用户输入。** 试听 handler 里先 `variant_source(id, stem)`（必须真属于这一组）
   再拼缓存路径，外加 `is_safe_component` 兜一道 —— 这是安全性质，别为了"少一行"删掉。
4. **黑名单按 owner 读写，且写是整份覆盖。** 读侧 `load_config_for(owner)`、写侧
   `patch_config_file`（保留用户 config.toml 的注释）。前端写之前必须先用目录接口回的
   `blacklist` 当基线 —— 别在没读到的情况下盲写（会把别人的屏蔽全冲掉）。

---

## 6. 已知的取舍（不是 bug，别"顺手修"）

- **音效页只读**：不可上传、不可删除（用户口径：先只做预设，自定义音效包是下一步）。
  真要加，得先定包协议（一个 zip 一组？id 命名规则？）与落点（`<data>/shared/sfx/` 还是账号库）。
- **网格最多 120 格**：1213 组全渲染会把页面卡住，而找音效的人一定会输关键词。这条在
  `sfxShown` 里写着，**别改成无限渲染**。
- **`<data>/cache/sfx/` 可整目录删**：它是可丢弃缓存（`path::cache_dir()`），删了只会重新抓。
  **别把用户资产往 `cache/` 放**。
- **`sfx-catalog` 的黑名单口径变了**（进程默认 owner → 当前 owner）。多用户下这是修 bug，
  但如果你有依赖旧行为的测试，那是测试该改。

---

## 7. 给新会话的开场提示词（直接粘）

```
仓库 F:\Sinsa\Code\YekiTrim 里有一批未提交的改动，主题是「精修音效词表修复 + 素材库加音效页」。
交接文档在 <这份文档的路径>，先读它，再读 git diff。

目标：把这批改动验证到绿，并且只修真正的缺陷 —— 不要重做、不要扩大范围。

请按顺序做：
1. 读交接文档 §2 的改动清单，再 `git diff` 逐个文件核对，确认工作区里的改动与文档描述一致；
   不一致的地方先在回复里列出来，等我确认再动。
2. 跑文档 §4 的 ①（cargo check + 五条 cargo test）。红的按编译错误修，修的时候不要改掉
   注释里写明的判据意图（那些 ⚠️ 段是历史缺陷的记录）。
3. 跑 §4 的 ②③⑥。前端 dist 是入库的，构建后确认 webui/dist/.built-from 被更新。
4. 帮我做 §4 的「手工冒烟」第 1~3 条（起服务、点音效页、试听、屏蔽），把实际结果贴给我。
   第 4 条（编辑器下拉）和第 5 条（断网）如果不好做就跳过，说明原因即可。
5. 全部绿了之后，给我一份 git diff --stat 的清单 + 一条建议的提交信息（中文，
   风格照仓库既有 commit：type(scope): 一句话 + 正文写清"为什么"）。

不要做的事：不要 revert crates/yekitrim-core/src/owner.rs 的改动（那是之前布局迁移的，
不是这批的）；不要动 .workbuddy/（gitignore 里且 gates.mjs 本就不存在）；不要为了过
clippy 预算去改无关文件。
```

---

## 附：这场排查里最值得记住的一条

`sfx_rules_match_keywords` 这条测试**一直是绿的**，而它守的表 22/23 是死的 ——
因为它只断言「关键词 → 规则里那个字面量」，**规则和字面量一起错时它照样绿**。
新增的 `sfx_rules_all_resolve_against_catalog` 把判据钉在**解析路径**上
（`resolve_sfx_tag` 必须返回 `Some`），这才是"LLM 与兜底真能选中这个音效"的实际条件。

同一条思路在 `variant_stem` 的测试里也用了：不是断言"函数返回了什么字符串"，
而是把 **2118 个真实变体全过一遍** —— 必须过 `is_safe_component`、必须能反查回自己那一组。
