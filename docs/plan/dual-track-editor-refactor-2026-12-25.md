# 双轨编辑器重构：Dhampir Dev 线 + FilmCraft 并行线

> 日期：2026-12-25 ｜ 状态：方向已定，进入并行审计与契约设计 ｜ 负责人：lead
> 本文是这一轮的总决策记录。四份子文档在并行工作流完成后补充链接。

## 一、已定方向

1. **两条线并行，不在同一条渲染/文档链上互相转译。**
   - **Dev 线**：重构 Dhampir 为独立、通用、低耦合的时间线/编辑引擎；保留当前 Vue 编辑器，优先解决结构、边界和扩展性。
   - **FilmCraft 线**：以 FilmCraft Web + `filmcraft-cli` 为目标后端做并行验证；使用 `.fcproj`，不接 Dhampir 文档。
2. **不兼容旧版。** 不保留旧路由、旧 `polish.toml` 迁移、双格式双写、旧 redirect。旧实现可以删除或冻结，不为存量数据增加兼容层。
3. **阶段工作台。** 预处理、切片、精修各自成为独立工作台；精修的编辑器、素材库、阶段设置、LLM 预设、封面、导出全部收进精修页面；全局设置只留账号、模型、接入、系统等程序级设置。
4. **共享服务，不共享状态。** 阶段之间共享账号、项目、素材服务、任务和 LLM 配置；不共享页面状态、不互相 import 视图、不互相读对方的 UI 数据。
5. **引擎边界。** Dhampir 不认识 YekiTrim 的切片、LLM、贴纸语义等业务概念；YekiTrim 用 adapter 把阶段预设编译为编辑器文档。预览和出片必须来自同一份文档和同一个求值器。
6. **扩展契约。** 特效、元素等以注册表 + 参数 schema + 实现 + 宿主协议暴露；属性面板从 schema 生成。新增特效不再同时修改转译器、模板、DOM 预览和 UI 表单。
7. **工程独立化。** 每个阶段有独立 manifest/目录；精修文档独立于切片目录；`polish.toml` 不再充当渲染事实源。

## 二、非目标 / 禁止事项

- 本轮不直接实现完整 UI 重写或全部 NLE 交互，先出审计和契约。
- 不做旧版兼容、迁移器和双格式双写。
- 不让两条线共享时间线文档格式或做文档互转。
- 不把 FilmCraft 补丁混进 Dev 线核心；不把 YekiTrim 业务类型塞进 Dhampir。
- 不在无测量的情况下改像素语义；以现有 golden/schema 守卫作为回归基线。

## 三、并行工作流

| 工作流 | 唯一写入文件 | 负责 | 共享任务 |
|---|---|---|---|
| Dhampir 边界审计 | `docs/plan/dhampir-standalone-refactor.md` | dhampir-auditor | task-1 |
| 阶段工作台 WebUI | `docs/plan/stage-workbench-redesign-2026-12-25.md` | workbench-designer | task-2 |
| FilmCraft 并行线 | `docs/plan/filmcraft-parallel-line.md` | filmcraft-scout | task-3 |
| NLE 交互与扩展契约 | `docs/plan/editor-extension-contract.md` | nle-contract-2 | task-4 |
| 汇总、审核、交接 | 本文件 | lead | — |

所有 agent 只写自己表格里的文件；其他文件只读。发现需要改代码的点写入文档，不在本轮改代码。

## 四、阶段与检查点

- **Phase 0（本轮）**：本决策记录 + 四份审计/设计文档 + team task 完成并交接。
- **Phase 1**：lead 汇总四份文档，确定 Dev 线第一阶段实现切片，以及 FilmCraft 线时间盒。
- **Phase 2**：Dev 线实现 Dhampir 边界重构；FilmCraft 线并行 spike。
- **Phase 3**：按验证数据决定 FilmCraft 线是否继续投入；Dev 线继续独立推进。

## 五、交接与验收

- 每份文档必须包含：现状证据（路径/行号/计数）、问题、目标边界、分阶段方案、风险、验证办法。
- 交接必须包含：已完成、未完成、下一步、阻塞、关键决策。
- 代码阶段按改动面运行：`cargo check --workspace --all-targets`、相关 `cargo test`、`python3 scripts/check_module_map.py`、`python3 scripts/check_module_boundaries.py`、`npm --prefix webui run build`。
- 交接后由 lead 统一审核，不把未验证的 agent 结果当完成。

## 六、Phase 0 产出与交接（2026-12-25）

四份子文档已完成，四个共享任务均 completed：

- [Dhampir 独立化边界审计](dhampir-standalone-refactor.md)：五 crate 依赖方向干净，但 `dhampir-timeline` 混装 schema / 文档壳 / edit-history / host DTO / 文字弹幕；host API 缺 TS 类型；效果注册表不是结构性单源；当前默认预览仍走 DOM。建议 S1–S5 重构切片。
- [阶段工作台 WebUI 设计](stage-workbench-redesign-2026-12-25.md)：`StageWorkbench` + 预处理/切片/精修三个独立工作台；精修页聚合素材库、阶段设置、LLM 预设、封面、导出；新路由表，不做旧 redirect。
- [FilmCraft 并行线](filmcraft-parallel-line.md)：`filmcraft-cli 0.21.1` 无头链路已实测；它写 schema 19，而 GitHub main 文档写 v22，必须 pin `v0.21.1`；3–4 周时间盒与 go/no-go。
- [NLE 交互与扩展契约](editor-extension-contract.md)：`CommandSpec` + 单一 dispatch、文档态/视图态分离、N0–N4 交互分期、`EffectSpec` 参数表、host_api 8。

### 待用户拍板 / 下一步

1. Dev 线首批实现切片：建议 S1（host 协议 + TS 类型）与 N0（CommandSpec + Batch + 移除 `ProjectDoc.view`）并行。
2. 批准 FilmCraft 3–4 周时间盒；从 pin `v0.21.1` 和媒体通路验证开始。
3. 工作台未决项建议：SideNav 保留阶段节点作为导航；手动切片迁入切片工作台；素材库入口移出首页、收进精修工作台；全局设置只留程序级。
4. 当前 5 份文档是未跟踪文件，待 lead 审核后提交。
