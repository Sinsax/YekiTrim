# 音效这批改动 —— 新开 Claude Code 会话的启动提示词（可直接粘）

> 用法：在 `F:\Sinsa\Code\YekiTrim` 里新开一个 Claude Code 会话，把下面**整个代码块**贴进去。
> 完整交接文档在 `docs/plan/sfx-lexicon-and-library-handoff.md`，提示词里的第一步就是读它。

```
仓库是 F:\Sinsa\Code\YekiTrim（Rust workspace + Vue3，无 CI，门禁是 scripts/ 下的一堆 check-*）。

背景：精修的音效有两条腿 —— LLM 在事件里写 sfx/name，以及 process 的关键词兜底 + 自动补位。
这两条腿的**词表整片是死的**：SFX_RULES 23 条规则里 22 条指向 catalog 中不存在的日文 tag
（tag:爆発 / tag:コメディ / tag:ドア …），而 catalog 的 84 个 tag 全是中文。后果是全链路零报错，
只是成片没有声音。同一批错误也写在 LLM 提示词的 few-shot 与契约测试里。
另外素材库原来只有 视频/贴纸/字体 三个页签，音效只有一个不可试听的下拉。

这一批改动已经**全部落在工作区里（未提交）**，主题是两件：
1) 修音效词表（全链路），并加一条"每条规则都能在 catalog 里解析"的常驻守卫；
2) 素材库新增第四个页签「音效」：内建预设只读库（1213 组，不可删不可传）+ 试听 + 屏蔽整组。

交接文档：docs/plan/sfx-lexicon-and-library-handoff.md —— **先读它**，再读 git diff。

请按顺序做，不要跳步、不要扩大范围：

1. 读交接文档 §2 的改动清单，再 `git diff` 逐个文件核对，确认工作区里的改动与文档描述一致。
   注意：git status 会有 100 多条，其中约 22 个文件是这一批，其余是之前「资产布局收敛 / v0.6.0」
   那批未提交的改动 —— 别混为一谈。不一致的地方先在回复里列出来，等我确认再动。

2. 跑编译与测试：
     cargo check --workspace --all-targets
     cargo test -p yekitrim-polish --lib sfx
     cargo test -p yekitrim-polish --lib assets::sfx_catalog
     cargo test -p yekitrim-polish --lib llm::contract
     cargo test -p yekitrim-server
   已知一条编译错误已经修过（process/mod.rs 的 sfx_rules_have_non_empty_keywords 里
   `for (keywords, tag) in all_rules()` 需要写成 `for &(keywords, tag) in ...`），如果还红，
   先修到绿。修的时候**不要改掉注释里 ⚠️ 段写明的判据意图** —— 那些是历史缺陷的记录。

3. 跑前端与 JS 门禁：
     npm --prefix webui run build     # dist 入库，必须重建；构建后会更新 webui/dist/.built-from
     node scripts/check-api-contract.mjs
     node webui/scripts/check-layout-invariants.mjs
     node scripts/check-preview-audio.mjs
     node scripts/check-sfx-fade-parity.mjs
     node scripts/check-clippy-budget.mjs    # 只降不升的预算，新增代码可能带进告警
   有同级 Dhampir 仓时再跑 node scripts/check-dhampir-wiring.mjs。

4. 帮我做交接文档 §4 的「手工冒烟」第 1~3 条：起服务 → 首页素材库 → 音效页签（应列出 1213 组、
   筛选能收窄）→ 点一组 → 试听（第一次会有几百毫秒"抓取中…"，之后出声）→ 屏蔽/解除屏蔽 → 刷新确认。
   把实际结果贴给我。第 4 条（编辑器下拉里刚屏蔽的组应该消失）和第 5 条（断网时试听要给明确提示）
   如果不好做就跳过，说明原因即可。

5. 全部绿了之后给我：git diff --stat 的清单 + 一条建议的提交信息（中文，风格照仓库既有 commit：
   type(scope): 一句话 + 正文写清"为什么"）。

不要做的事：
- 不要 revert crates/yekitrim-core/src/owner.rs（那 116 行是你之前布局迁移的，不是这批的）；
- 不要动 .workbuddy/（在 gitignore 里，而且它引用的 gates.mjs 本来就不存在）；
- 不要为了过 clippy 预算去改无关文件；
- 不要给音效页加"上传/删除"（这一版刻意只做预设，用户口径）；
- 不要把 taira-komori.net 的地址直接写进 <audio>（站方要求不转载音效 URL，必须走
  /api/polish/sfx-preview 由服务端抓取缓存）。
```

## 贴之前可以删掉的两段

如果只是想快点儿确认能编译，第 4、5 步可以先删，只跑 1~3。第 4 步（手工冒烟）是界面侧唯一能真验的东西，删了就等于这批 UI 改动只过了静态检查。

如果 `cargo test -p yekitrim-server` 太慢（你上次是 1 分 03 秒），可以换成 `cargo test -p yekitrim-server api::polish::` —— 但那会漏掉 `api::routes` 与 `scope` 那几条跟新路由最相关的。
