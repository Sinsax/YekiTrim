# 阶段工作台 WebUI 重构设计（2026-12-25）

> 状态：设计稿（Phase 0，未实施）｜ 负责人：workbench-designer（task-2）
> 上游决策：`docs/plan/dual-track-editor-refactor-2026-12-25.md` §一.3–7
> 范围：只做 WebUI 信息架构 / 路由 / 组件与状态归属设计；**不改代码、不写后端实现**。
> 与旧文关系：`docs/plan/webui-workbench-redesign.md` 是 2026-10-03 的 v3 实施规格（最近提交 `720972af`）。它的「现有 WebUI 功能零回退」（第 4 行）、旧路径 redirect 表（第 218–225 行）、设置页五块与总决策冲突。本文取代它的信息架构部分，旧文只留作历史资料；实施时不要把两份一起当依据。

## 0. 结论摘要

1. **三个独立工作台**：`prepare`（转写 + 字幕 + 事件检测）、`slices`（事件 → 片段）、`polish`（编辑 + 封面 + 导出）。统一外壳 `StageWorkbench` = 顶栏（复用 App 的 `.crumbs`）+ 左 rail + 中 main + 右 dock + 底部任务条。
2. **新路由** `stage-*` 一张表；**删光旧 redirect**（`router.js:66-76` 那 7 条兼容入口不再保留）；不做旧数据迁移。
3. **精修聚合**：左 = 片段 + 素材库；中 = 编辑 / 封面 / 导出与产物三模式；右 = 属性 / 阶段设置 / LLM 预设；底 = 任务条。全局设置只剩程序级（账号、模型、接入、系统）。
4. **数据三分**：共享服务（账号 / 项目 / 素材 / 任务 / LLM 接入）· 每阶段 manifest（自己的唯一事实源）· 页面局部状态（不共享、不持久）。阶段间不 import 对方视图，不读对方 UI 数据。
5. **拆巨石的顺序**：先立外壳与 `EditorHost` → 垂直切片（预处理整条先通）→ 再精修 → 最后拆 `TimelineEditor` 等大件；不先动最难的。

## 1. 现状证据

### 1.1 体量（read 的 totalLines）

| 文件 | 行数 | 备注 |
|---|---:|---|
| `webui/src/components/PolishPreview.vue` | 4351 | |
| `webui/src/components/TimelineEditor.vue` | 3924 | |
| `webui/src/views/PolishView.vue` | 3908 | template 1–871 / script 873–3490 / style 3492–3908；77 个 ref、71 个 computed、16 个 watch、282 个顶层定义 |
| `webui/src/components/CoverDesigner.vue` | 2412 | |
| `webui/src/components/MediaLibrary.vue` | 2032 | |
| `webui/src/views/SettingsView.vue` | 1903 | |
| `webui/src/components/ProjectClipsSection.vue` | 1855 | |
| `webui/src/views/WorkbenchView.vue` | 1759 | |
| `webui/src/views/PrepareView.vue` | 1553 | |
| `webui/src/views/ProjectSlicesView.vue` | 227 | |
| `webui/src/views/ProjectSettingsView.vue` | 159 | |

计数：9 个 `views/*.vue`、49 个 `components/**/*.vue`、17 个 `webui/scripts/check-*.mjs`；`docs/webui-capabilities.json` 共 36 条能力（home 8 / prepare 8 / slices 4 / polish 8 / settings 8）。

### 1.2 路由与导航

- `webui/src/router.js:42-77` 是路由表：14 个 `name:`、12 个 `redirect:`（含 `/` 与设置子页），其中 `66-76` 是 v5 之前的旧路径兼容（`/projects`、`/project/:cfg*`、`/polish`、`/jobs`、`/models`、兜底 `/:pathMatch`）；`62-63` 还有旧设置子页 redirect。
- 项目路由只有 6 个 child（`router.js:51-56`）：`prepare`、`slices`、`polish`、`polish/:clip`、`settings`、`project-root`。
- `router.js:10-25` 的 `projectEntryGuard` 用 `projectData.status().current_stage >= STAGE_EVENTS_READY(3)` 决定落 `slices` 还是 `prepare`；读失败退回 `prepare`。
- `App.vue:245-252` 用 `route.name` 字符串把 `project-polish(-clip)` / `project-slices` / `project-settings` 映回 `step`；`App.vue:92` 的 `<router-view :key="route.params.pid || route.name">` 是「换项目必须重挂、换片段不能重挂」的现役机制（注释 87–91）。
- 阶段术语在 `utils.js:271-275`：`STEPS` 的 `name` 现在是「识别 / 挑片段 / 出片」（key 仍是 prepare/slices/polish）。`utils.js:311-338` `stageInfo()` 由 `stage` 数字 + detail 拼徽标；`utils.js:349-352` `projectEntryPath()`。
- 侧栏 `components/side/SideNav.vue:209-215` 用 `route.name` 拆 `viewingStep`，`317-322` 读 `stageInfo().progress`。
- 懒加载 chunk 失效自愈在 `router.js:115-141`（`router.onError` + sessionStorage 闸门），重构路由后必须保留。

### 1.3 三个阶段页各自装了什么

**预处理 `PrepareView.vue`（1553 行）**
- 播放器 + 字幕叠层 `40-67`；`SubtitleTrack` `71-87`；`MaterialList` ×2 `141-151`。
- 「处理选项」折叠块 `94` 起：ASR 模式 `103-114`（`data-cap="prepare.asr-mode"`）、只跑 ASR、分步跑、重新检测、分步阶段选择 `183-209`（`prepare.stage-select`）、主按钮（`209` 附近 `prepare.run-all`）。
- **手动切片 `226-341`**：入点/出点、多段、片段标题、切片；「添加片段」弹窗 `341-369`；picker `297-339`。
- 状态：`job` reactive `546`、`scopeBusy` `583-584`、`canRunAsr` `727`、`assets` `707`、`asrMode` `715`；`saveAsrMode` `1101`、`onPrimary` `1148`。

**切片 `ProjectSlicesView.vue`（227 行）+ `ProjectClipsSection.vue`（1855 行）**
- 顶操作条 `ProjectSlicesView.vue:28-43`：一键全切（`slices.cut-all`）、重新检测（`slices.redetect`）、添加片段（`slices.add-clip`）、NextStepBar（`slices.go-polish`）。
- 卡片墙、未切事件面板、排序/筛选、静音/渲染/精修入口都在 `ProjectClipsSection.vue`（props `373-378`，emit `changed` `447`）。

**精修 `PolishView.vue`（3908 行）的区块与行号**

| 区块 | 行 |
|---|---|
| 片段条 `FragmentList` + 切换器 | 136–174 |
| 预览卡 `PolishPreview` | 177–207（`#tl-props-host` 空容器 198；`PolishPreview` 202） |
| 右栏 `right-col`（一块卡、三页签） | 229–659（`side-tabs` 238–242；项目设置 244–564；片头片尾 571–618；画面尺寸 620–659） |
| 时间轴 `TimelineEditor` + `#status` 任务槽 | 664–704（665 组件；673–701 任务条） |
| 封面 `CoverDesigner` | 707 |
| 产物（标题/主播名/文件列表/预览） | 711–820 |
| 右侧浮动锚点 | 825–832 |
| 导出弹窗 | 837–869 |

- 关键状态：`load` 1887、`doLoad` 1903、`onEditSaved` 2184、`onEditDone` 2215、`runProcessFor` 2237、`startJob` 2402、`job` reactive 1114、`scopeBusy` 1133、`openLane` 3159、`sideTab` 3165。
- 导入的组件：`PolishPreview` 884、`TimelineEditor` 885、`FragmentList` 886、`CoverDesigner` 887（`PolishView.vue:883-899`）。

### 1.4 设置现在住在哪

- **全局**：`utils.js:290-297` 的 `SETTINGS_SECTIONS` = `config`（处理：转写 / 检测 / 剪切）、`llm`、`integrations`、`system`（`adminOnly` 标记也在）。`SettingsView.vue:74-176` 的「处理」页装着 ASR 模式、分块/并行/VAD 等一整套、`detection.*`、`cutting.output_dir/overwrite`。`SettingsView.vue:192-378` 是 LLM 的模型/链路/提示词。
- **项目**：`ProjectSettingsView.vue:1-56` = 项目信息 + 「删除源录播 / 移除项目」危险操作 + `yekitrim.toml` 原文编辑（`45-55`）；`27-29` 还有去三阶段的三颗跳转链接。
- **精修**：`PolishView` 右栏三页签 + 字幕样式 + 弹幕偏移 + 贴纸来源 + 区域框选等全部读写同一份 `polish.toml`（`sideTab` 3165）。`PolishView` 的 8 个 `data-cap`：`polish.track-settings`、`polish.canvas`、`polish.intro`、`polish.llm`、`polish.export`、`polish.timeline`、`polish.cover`、`polish.artifact`（239/240/241/544/552/664/707/711）。

### 1.5 素材库现状

- `MediaLibrary.vue` 只在首页挂：`WorkbenchView.vue:436` `<MediaLibrary :is-admin="isAdmin" />`，import 在 `449`。
- 组件 props 只有一个 `isAdmin`（`MediaLibrary.vue:551`）；`TABS` 4 类：视频 / 贴纸 / 音效 / 字体（`556-565`）。
- **emoji 不是独立 tab**：它是贴纸页末尾固定的内建 `emoji` 包（`MediaLibrary.vue:1066-1080`、`861-881`），数据来自 `/api/polish/emoji-catalog`（`1120`）。
- 组件 2032 行，含自己的加载、上传、构建、试听与包管理（`1293-1389` 附近）。

### 1.6 任务 UI 现状

- 全局 `JobDrawer` 挂在 `App.vue:103`；`useJobs` 在 `composables/useJobs.js`。
- 精修页的任务条是 `TimelineEditor` 的 `#status` 槽（`PolishView.vue:673-701`），状态来自页面局部 `job` reactive（`1114`）+ `scopeBusy`（`1133`）。
- 预处理页有自己的一份 `job` reactive（`PrepareView.vue:546`）和 `scopeBusy`（`583-584`）。
- 全局失效矩阵在 `App.vue:254-269`（`onJobDone` → `invalidate(pid, …)` → `loadProjectData`）。
- 跨阶段聚合缓存：`stores/workbench.js:43` 的 `wb.cache[pid]`，`151-193` 的 `loadProjectData()` 一次并行拉 `status/events/clips/polishMap` 四份（`171-175`），供所有阶段共用。

### 1.7 判据与门禁

- `webui/scripts/check-layout-invariants.mjs`：257 个 `check(`，其中 ⑰ 等直接以 `.right-col`、`.side-tabs`、`#tl-props-host` 空容器、`sideTab === 'project'/'canvas'/'intro'` 为锚点（`440-602`、`629-676`）。
- `docs/webui-capabilities.json` 36 条 + `data-cap` 锚点；`check-simplify.mjs` 双向校验。
- `webui/scripts/check-polish-page-loads.mjs`：headless Chrome 真挂载（抓 `ReferenceError`）。
- 其它：`check-build-equivalent.mjs`、`check-overlay.mjs`、`check-preview-ab.mjs`、`check-heat-curve.mjs`、`check-grid-parity.mjs`、`check-cover-stage.mjs` 等，共 17 个 `check-*.mjs`。
- 构建门禁：`npm --prefix webui run build`。

## 2. 问题

1. **阶段所有权错位。** `PrepareView` 里有手动切片（`226-341`）与「添加片段」弹窗（`341-369`），它们是切片阶段的行为；`SettingsView` 的「处理」页（`74-176`）装着三个阶段的参数；`PolishView` 同时是精修编辑器、阶段设置、封面设计器、导出页。跨阶段写路径让「阶段 = 独立工作台」无法成立。
2. **单文件巨石。** 5 个 2000–4400 行的组件（§1.1）；`PolishView` 3908 行、282 个顶层定义；`TimelineEditor` 3924 行。旧文档 §8 第 6 步「TimelineEditor 拆分」标注 ⏳ 未做（`webui-workbench-redesign.md:336`）。
3. **页面状态聚合。** `loadProjectData` 一次拿四阶段数据（`workbench.js:171-175`），`App.vue:254-269` 一个全局 `onJobDone` 失效所有阶段缓存；`PolishView` 的 77 ref / 71 computed 都挂在同一个实例上（`load` 1887）。
4. **路由与阶段不同构。** 12 个 redirect 里有 7 条旧兼容（`router.js:66-76`）；`project-polish` 与 `project-polish-clip` 两个 name 同一个页面；`App.vue:245-252` 用字符串拼 `routeStep`；入口用 `current_stage` 猜落点（`router.js:11-25`）。
5. **素材库不可复用。** 只在首页（`WorkbenchView.vue:436`），只收 `isAdmin`（`MediaLibrary.vue:551`），没有 `pid`/scope；精修侧只有 `StickerPicker` / `SfxPicker` 两套局部选择器。
6. **任务 UI 三份。** 全局 `JobDrawer` + 精修 `#status`（`PolishView.vue:673-701`）+ 预处理自己的 `job`（`PrepareView.vue:546`）；没有「本阶段任务条」这一层。
7. **判据钉死旧 DOM。** 257 个 check 里大量锚点（`.right-col` 只能一块、`.side-tabs` 三颗、`#tl-props-host` 空容器）与新外壳冲突；不改会红，删了则失去保护。
8. **旧设计文档已过时。** `webui-workbench-redesign.md` 第 4 行的「零回退」、`218-225` 的旧路径表、设置页五块与总决策（不兼容旧版、全局只留程序级）冲突。
9. **阶段状态语义不统一。** `stageInfo()`（`utils.js:311-338`）的 `done` 由 `current_stage` 数字推；侧栏只有「预处理」的完成勾可信（`webui/src/AGENTS.md`）；`projectEntryGuard` 用同一个数字判入口。新的阶段 manifest 应有自己的状态字段。
10. **设置真源混乱。** 精修的阶段参数与渲染事实源都在 `polish.toml`；总决策要求 `polish.toml` 不再是渲染事实源、每阶段独立 manifest。前端不能再用一个 `cfg` 大对象兜所有设置。

## 3. 目标与边界

### 3.1 目标

- G1 三个独立工作台 + 一个统一外壳；外壳不拥有业务状态。
- G2 路由按阶段命名，没有旧路径 redirect；`route.meta.stage` 是面包屑 / 页签 / 侧栏的唯一来源。
- G3 精修聚合：片段选择、编辑器、素材库、阶段设置、LLM 预设、封面、导出、任务都在精修工作台里。
- G4 设置三分：程序级 / 项目级 / 阶段级，每条设置只有一个所有者。
- G5 数据三分：共享服务 / 阶段 manifest / 页面局部状态。
- G6 新文件树 + 组件契约 + 可执行的分阶段顺序 + 可测的验收。

### 3.2 非目标（本轮不做）

- 不写后端实现：manifest 的文件名、字段、序列化、接口都不在本文；只规定「谁拥有、前端怎么用」。
- 不实现 Dhampir 编辑器核心，也不实现 FilmCraft 嵌入协议（另见 task-1 / task-3 / task-4）；这里只定义 `EditorHost` 适配层的位置与接口。
- 不迁移旧数据、不兼容旧路由、不双写旧格式（总决策 §一.2）。
- 不重做时间线数学 / 预览求值器；不顺手改像素语义（总决策 §二）。
- 不在本轮改代码、跑构建或提交。

### 3.3 关键边界（可检查的规则）

- B1 阶段之间只经路由跳转 + 共享服务通信；**不许 import 另一个阶段的 view / composable / store 模块**。
- B2 页面状态（选中项、dock 页签、草稿、滚动位置）不写进共享 store，不持久化到跨阶段缓存。
- B3 共享层 = `api/*`、`composables/useJobs.js`、`stores/{auth,health,ui,toast,dialog,workbench(项目登记)}.js`；共享层不放任何阶段数据（当前 `wb.cache` 的 `events/clips/polishMap` 要拆掉，见 §5）。
- B4 `route.params.clip` 继续用目录名 `c.name`，不用绝对路径（`webui/src/AGENTS.md` 的现役约束）。
- B5 换项目由 App 的 `router-view :key="pid"` 重挂；换片段**不重挂**（canvas 只 attach 一次：`PolishView.vue:928-931`）。
- B6 属性面板由 schema 生成（task-4 的扩展契约），新特效不再写死 UI 表单。

## 4. 信息架构：统一外壳 + 三个工作台

### 4.1 统一外壳 `StageWorkbench`

~~~text
AppShell（App.vue）
├─ SideNav（全局：首页 / 项目树 / 设置）
├─ .crumbs 吸顶顶栏（App.vue:28-75）
│    └─ 阶段路由下：项目名后插 <StageTabs>（预处理 · 切片 · 精修）
└─ .content
     └─ StageWorkbench            ← 本次新增，只做布局与折叠
          ├─ StageRail   240px   （左：素材/工具；可折叠）
          ├─ StageMain   flex    （中：主区；每阶段插槽）
          ├─ StageDock   320px   （右：属性/设置；可折叠）
          └─ StageTaskBar 36px   （底：本阶段任务）
~~~

组件契约（建议）：

~~~js
// workbench/StageWorkbench.vue
props: { stage: 'prepare' | 'slices' | 'polish', pid: string }
slots: #rail #main #dock #taskbar
owns:  折叠状态（localStorage，UI-only）、断点、焦点顺序
NOT:   取数、任务过滤、选中态
~~~

- **顶栏不新造第二条**：沿用 App 的 `.crumbs`（`App.vue:28-75`），在 `route.meta.stage` 时渲染 `StageTabs`；`STEPS`（`utils.js:271-275`）作为唯一来源。页面不再自己画大标题（现在 `PolishView.vue:7-8` 的 `UiPageHeader` 只在无片段时出现）。
- 阶段主行动放 `StageMain` 的 header 槽（「一页一个主行动」）。
- `StageTaskBar` **常驻**：本阶段任务摘要（kind 中文名、状态 chip、进度条）+ 取消 + 「全部任务」→ 打开现有 `JobDrawer`。失败原因常驻显示（现规则：「唯一例外：失败原因必须显示」）。数据来自共享 `useJobs`，过滤用 `api/jobs.js` 现成的 scope key（`outKey/clipKey/...`），不新建任务源。
- 折叠 / 断点：<1100px 时 `StageDock` 变抽屉；几何断言用 `getBoundingClientRect()` 宽高 > 0。z-index 沿用 App 现有层级，不新造。
- 外壳不 import 阶段组件；阶段页面只向槽位填内容。

### 4.2 路由（新表，无旧 redirect）

| name | path | 说明 |
|---|---|---|
| `stage-prepare` | `/p/:pid/prepare` | 预处理工作台 |
| `stage-slices` | `/p/:pid/slices` | 切片工作台 |
| `stage-polish` | `/p/:pid/polish` | 精修：未选片段 → 片段选择空态 |
| `stage-polish-edit` | `/p/:pid/polish/:clip` | 精修 · 编辑模式 |
| `stage-polish-cover` | `/p/:pid/polish/:clip/cover` | 精修 · 封面模式（中区切 `CoverDesigner`） |
| `stage-polish-export` | `/p/:pid/polish/:clip/export` | 精修 · 导出与产物模式 |
| `project-settings` | `/p/:pid/settings` | 项目级（非阶段）：信息 / 危险操作 / 原文 |
| `settings-<section>` | `/settings/:section` | 程序级设置 |

- `route.meta = { stage, label }`；`StageTabs`、面包屑、侧栏 `viewingStep` 都从它读，不再用 `route.name` 字符串拼（删 `App.vue:245-252` 那段映射）。
- **删掉** `router.js:66-76` 的 7 条旧路径 redirect，以及 `62-63` 的 `/settings/account`、`/settings/monitor` —— 总决策「不兼容旧版」。未知路径 → `/workbench`。
- `/p/:pid` 不再用 `current_stage` 猜落点（`router.js:11-25`）：改为「上次访问的 stage（localStorage）→ 否则 prepare」。阶段不设 `beforeEnter` 门槛，**每个阶段自己渲染空态**（「还没转写」等）。
- `:clip` 仍是目录名；跳转用 named route，不拼字符串（现规则）。
- 全局设置子页建议：`models`（模型与链路，含现 `llm`）、`integrations`、`system`（账号 / 系统 / 用量 / 日志）；现 `config`（处理）整页拆走。命名待 lead 确认（§9）。
- 懒加载 chunk 失效自愈（`router.js:115-141`）原样保留。

### 4.3 预处理工作台

| 区 | 内容 | 现状来源 |
|---|---|---|
| 顶 | `StageTabs` | 新 |
| main header | 主行动（「开始转写 / 重新检测」状态机）+ 步骤 chips（转写 / 事件检测） | `PrepareView.vue:617-658` 的 `primaryDisabled/primaryLabel` |
| 左 rail | 步骤（转写 → 检测）；素材（源视频、字幕候选、弹幕候选）；「分步处理」高级入口 | `MaterialList` 141–151；`stage-select` 183–209 |
| 中 main | 视频 + 字幕轨道（`SubtitleTrack`）+ 字幕属性条 | `71-87` |
| 右 dock | 阶段设置：转写（ASR 模式 + 参数）、检测（主播名、弹幕窗口等）、高级参数 | 现在在 `SettingsView.vue:74-176` 的全局「处理」页 |
| 底 | 转写 / 检测任务 | `PrepareView.vue:546` 的 job |

**搬出**：手动切片（`226-341`）、添加片段（`341-369`）→ 切片工作台。「重新检测」留在预处理（它是事件检测的重跑）。**预处理不再写切片数据。**

### 4.4 切片工作台

- **左 rail**：未切事件池（可筛选 / 排序）+「待切 N」计数。
- **中 main**：片段卡墙（`ProjectClipsSection` 的卡片部分）+ 顶操作条（排序 / 一键全切 / 添加片段）。「重新检测」改为**跳预处理**的链接（所有权不在本阶段）。
- **右 dock**：选中事件 / 片段的属性（标题 / 类型 / 详情 / 起止）；阶段设置（`cutting.output_dir`、`overwrite`，现 `SettingsView.vue:108-111`）。
- **底**：`cut_one` / `cut_all` 任务。
- 手动切片（原 `PrepareView.vue:226-341`）与「添加片段」`341-369` 都迁到这里；未切事件面板 / 排序 / 筛选 / 静音 / 渲染 / 精修入口保留（`ProjectClipsSection.vue` 现有行为）。

### 4.5 精修工作台

~~~text
┌ StageRail 240 ───────────┬ StageMain ──────────────────────────────┬ StageDock 320 ──────┐
│ 片段（ClipRail）         │ [编辑] [封面] [导出与产物]  ← 模式页签   │ [属性][阶段设置]    │
│  ├ clip-01  已导出       │                                          │      [LLM 预设]     │
│  └ clip-02  精修中       │ EditorHost（编辑模式）                   │ #polish-props-dock  │
│ 素材库（AssetDock）      │  ├ PolishPreview（预览）                 │ （空容器，Teleport）│
│  [贴纸][音效][字体][视频]│  └ TimelineEditor（时间轴）              │                     │
├──────────────────────────┴──────────────────────────────────────────┴─────────────────────┤
│ StageTaskBar：当前任务 + 进度 + 取消 + 全部任务（→ JobDrawer）                          │
└──────────────────────────────────────────────────────────────────────────────────────────┘
~~~

- **片段选择** = 左 rail `ClipRail`（现 `FragmentList` 改列表行；状态 chip：未初始化 / 精修中 / 已导出；点击 `router.push` 到 `stage-polish-edit`；换片段不重挂 `EditorHost`）。
- **编辑器** = 中区编辑模式的 `EditorHost`（§6.3）。
- **素材库** = 左 rail `AssetDock`：贴纸（含 emoji 包）/ 音效 / 字体 / 视频 —— 从 `MediaLibrary.vue` 拆出来，去掉首页的 `<details>` 壳（`MediaLibrary.vue:4-30`），加 `pid` 作用域。原首页那块（`WorkbenchView.vue:436`）撤掉，避免两份入口两份状态。
- **阶段设置** = 右 dock 页签：字幕 / 弹幕（字体、样式、偏移）、贴纸来源、区域（人物 / 弹幕框选）、画面尺寸（方向、缩放、主画面位置）、片头片尾。现在这些在 `PolishView` 的右栏三页签（`229-659`）。
- **LLM 预设** = 右 dock 页签：精修阶段用的 LLM 预设（用哪条链路 / 提示词 / 参数；智能剪辑 / 只重做本段）。**模型与密钥留在全局「模型」**（`SettingsView.vue:192-378`），这里不放 base_url / api_key。
- **封面** = 中区 `stage-polish-cover` 模式（整块 `CoverDesigner`，`707`），不是 320px 的 dock。
- **导出与产物** = 中区 `stage-polish-export` 模式：渲染入口（现 `837-869` 弹窗的字段与底座状态）、产物文件列表 + 预览、发布标题 / 主播名 / 同步（现 `711-820`）。
- **任务** = 底部 `StageTaskBar`（原 `#status` 槽 `673-701` 的 job-wrap 内容整体迁入，时间轴不再带任务条）。

**属性 dock**：选中时间轴块时的属性（现由 `TimelineEditor` Teleport 到 `#tl-props-host`，`PolishView.vue:198`）。新目标改为 dock 内的空容器 `#polish-props-dock`，`TimelineEditor` 的 `propsTarget` 改为该选择器（默认值 `TimelineEditor.vue:831`）。**必须保持空容器、必须等挂载后才设 Teleport 目标**（现机制 `TimelineEditor.vue:851-869`，只换选择器不改逻辑）。

**可折叠**：rail 折叠到 48px；dock 可关闭（编辑时最大化主区）。

### 4.6 设置归属表（全局 / 项目 / 阶段）

| 设置 | 归属 | 依据 |
|---|---|---|
| 账号、密码、邀请、配额 | 全局设置 → 系统 | `SettingsView.vue:397` 起 |
| LLM 接口、模型、密钥、链路表 | 全局设置 → 模型 | `SettingsView.vue:192-378` |
| 接入（录播姬 / B站 / 下载 / 存储） | 全局设置 → 接入 | `utils.js:293` |
| 日志 / 用量 / 诊断 | 全局设置 → 系统 | `SettingsView.vue:427` 起 |
| 项目信息、占用、来源 | 项目设置 | `ProjectSettingsView.vue:4-43` |
| 删除源录播 / 移除项目 | 项目设置（危险区） | `110-145` |
| `yekitrim.toml` 原文 | 项目设置（高级） | `45-55`（是否保留见 §9） |
| ASR 模式 / 转写参数 / 检测参数 | 预处理 → 阶段设置 | 现在 `SettingsView.vue:74-176` 全局 |
| 剪切 `output_dir` / `overwrite` | 切片 → 阶段设置 | `SettingsView.vue:108-111` |
| 字幕 / 弹幕样式、贴纸来源、区域、画布、片头片尾 | 精修 → 阶段设置 | `PolishView.vue:244-659` |
| 精修 LLM 预设 | 精修 → LLM 预设 | 新（与全局 LLM 接入分开） |

**规则**：程序级 = 跨项目 / 跨阶段；项目级 = 项目身份与危险操作；其余参数一律跟阶段走，**同一条设置只有一处入口**。设置不再写进 `polish.toml` 那份「渲染事实源」（总决策 §一.7）。

### 4.7 每阶段的状态

- `prepare` → `usePrepareWorkbench`：`{ hasTranscript, slots, detection, … }`
- `slices` → `useSliceWorkbench`：`{ events, clips, uncut, … }`
- `polish` → `usePolishWorkbench`：`{ clips, doc, selection, saveState, … }`

每个 manifest 是**该阶段唯一事实源**；上游产物只以「引用」被下游只读，下游不写上游。页面状态（selection、dock 页签、草稿）只在该页面实例里，不写进 manifest 也不进共享 store。`stageInfo()` 的 `current_stage` 数字推算（`utils.js:311-338`）不再作为状态来源；每阶段 manifest 自带状态（是否有产物、是否在跑、失败原因）。`projectEntryGuard`（`router.js:11-25`）随之删除。

## 5. 状态与数据归属（细则）

### 5.1 所有权表

| 数据 | 唯一事实源 | 谁读 | 谁写 |
|---|---|---|---|
| 账号 / 健康 / 主题 | 服务端 + app store | AppShell | 登录 / 设置 |
| 项目登记、列表 | 服务端项目服务 | AppShell / StageTabs | 建项目 / 移除 |
| 任务 | jobs 服务 + useJobs | 所有阶段 | 服务端 |
| 预处理 manifest | 预处理阶段 | usePrepareWorkbench（自己） | 预处理页面 |
| 切片 manifest | 切片阶段 | useSliceWorkbench（自己） | 切片页面 |
| 精修 manifest | 精修阶段 | usePolishWorkbench（自己） | 精修页面 |
| 素材库 | 共享素材服务（全局库） | AssetDock | AssetDock 上传 |
| LLM 接入 | 程序级配置 | 全局设置 | 全局设置 |
| 精修 LLM 预设 | 精修 manifest | usePolishWorkbench | 精修 dock |

### 5.2 前端模块边界

- `webui/src/stages/prepare/…`、`stages/slices/…`、`stages/polish/…` 三个目录互不 import。
- 共享层：`api/*`、`composables/useJobs.js`、`stores/{auth,health,ui,toast,dialog}.js`、`stores/workbench.js`（仅项目列表）、`workbench/*`（外壳）。
- 可加的静态门禁（未来）：`check-stage-boundaries.mjs` —— 扫 import，禁止跨阶段；禁止 stage 内 import 共享层以外的 view。
- `wb.cache[pid]`（`workbench.js:43`）里的四阶段聚合拆掉：`loadProjectData`（`151-193`）只留项目列表所需的最小摘要；各阶段 composable 自己读自己的 manifest。

### 5.3 状态规则（从现有教训继承）

- 读失败不许伪装空态、`loadError` 在时不写盘；404 是空态（现规则，`webui/src/views/AGENTS.md`）。
- 任务完成刷新必须 `silent`（不卸载编辑器、不丢播放位置 / 滚动）。现 `load({silent:true})`。
- `preview` / `saved` / `done` 三个信号含义不同，不可互相替代（`TimelineEditor.vue:842-849`）。
- `#dhampir-canvas` 一被换掉就整块黑：任务完成与切片段都不许重挂（`PolishView.vue:928-931`）。
- 换项目重挂（`App.vue:92`），换片段不重挂。
- 保存链：本地镜像 → 预览 → 防抖落盘 → 防抖后处理（`PolishView.vue:2177-2240` 的现有链路原样保留）。
- `useJobs` 订阅要在 onUnmounted 退订（现有规则）。
- localStorage：新前缀 `yekitrim.v2.*`（折叠、上次片段等 UI-only）；不做旧 key 迁移（总决策不兼容旧版）。

## 6. 组件拆分与文件树

### 6.1 目标文件树（建议）

~~~text
webui/src/
├─ router.js                       # 新路由表（无旧 redirect）；route.meta.stage
├─ App.vue                         # AppShell；StageTabs 挂进 .crumbs
├─ workbench/                      # 统一外壳（不依赖任何 stage）
│  ├─ StageWorkbench.vue           # rail/main/dock/taskbar 槽位 + 折叠
│  ├─ StageTabs.vue                # 三段页签（STEPS 唯一来源）
│  ├─ StageRail.vue / StageDock.vue
│  ├─ StageTaskBar.vue             # useJobs 过滤 + 进度 + 取消 + 全部任务
│  ├─ useStageLayout.js
│  └─ ui/SchemaField.vue           # task-4 的 schema → 表单（属性面板）
├─ stages/
│  ├─ prepare/
│  │  ├─ PrepareWorkbench.vue
│  │  ├─ PrepareRail.vue
│  │  ├─ PrepareMain.vue
│  │  ├─ PrepareDock.vue           # 转写 / 检测 阶段设置
│  │  └─ usePrepareWorkbench.js
│  ├─ slices/
│  │  ├─ SliceWorkbench.vue
│  │  ├─ SliceRail.vue             # 未切事件池
│  │  ├─ SliceMain.vue             # 片段墙
│  │  ├─ SliceDock.vue             # 事件属性 + 阶段设置
│  │  └─ useSliceWorkbench.js
│  └─ polish/
│     ├─ PolishWorkbench.vue
│     ├─ PolishRail.vue            # ClipRail + AssetDock
│     ├─ PolishDock.vue            # 属性 / 阶段设置 / LLM 预设
│     ├─ PolishStageSettings.vue
│     ├─ PolishLlmPreset.vue
│     ├─ PolishCoverMode.vue
│     ├─ PolishExportMode.vue
│     ├─ EditorHost.vue            # 见 6.3
│     ├─ editorHost/dhampirVue.js
│     ├─ editorHost/filmcraftEmbed.js
│     └─ usePolishWorkbench.js
├─ components/
│  ├─ assets/AssetDock.vue         # 由 MediaLibrary 拆：五类素材
│  ├─ assets/{AssetSticker,AssetSfx,AssetFont,AssetVideo}.vue
│  ├─ polish/{PolishPreview,TimelineEditor,CoverDesigner}.vue  # 先原样搬，再拆
│  └─ polish/FragmentList.vue 等
└─ …
~~~

**命名约定**：`stages/` 是新目录 —— 按仓规要补 `AGENTS.md`、登记 `docs/module-map.json`、加根 `AGENTS.md` 索引，否则 `check_module_map.py` 报「无主文件」。这是实施第一步（本轮只读，不改）。

### 6.2 从 `PolishView` 拆出去的部件

| 现在（`PolishView` 行） | 新家 | 说明 |
|---|---|---|
| 136–174 片段条 | PolishRail / ClipRail | `FragmentList` 改列表行 |
| 177–207 预览 | EditorHost → PolishPreview | 原样搬 |
| 229–659 右栏设置 | PolishStageSettings / PolishDock | 按三页签拆组件 |
| 664–704 时间轴 + 任务槽 | EditorHost → TimelineEditor | 任务槽搬到 StageTaskBar |
| 707 封面 | PolishCoverMode | 原样 CoverDesigner |
| 711–820 产物 | PolishExportMode | 发布标题 / 文件列表 / 预览 |
| 825–832 浮动锚点 | 删除（新布局不需要） | 新 dock 直接可达 |
| 837–869 导出弹窗 | PolishExportMode | 或保留弹窗 |
| 1887–2025 load / doLoad | usePolishWorkbench | 状态与加载 |
| 2184–2340 保存链 | usePolishWorkbench | preview → saved → done → process |
| 2363–2560 任务驱动 | usePolishWorkbench + StageTaskBar | |
| 2595–3050 字幕 / 字体样式 | PolishStageSettings | |
| 3064–3480 画面 / 片头片尾 / 贴纸落点 | PolishStageSettings | |
| 1114–1160 job / scope | usePolishWorkbench | |

**拆的顺序**（详见 §7）：1) 壳 + 精修只读垂直切片（壳 + PolishRail + EditorHost 包住现有 PolishPreview/TimelineEditor，不先动组件内部）；2) 右栏 / 产物 / 封面 / 弹窗整块搬出（搬运，不改逻辑）；3) 最后拆 `TimelineEditor`（按泳道）与 `PolishPreview`（按层）。

### 6.3 EditorHost（Dev 线 Dhampir/Vue；FilmCraft 线嵌入）

~~~js
// stages/polish/EditorHost.vue
props:  { engine: 'dhampir-vue' | 'filmcraft', doc, clipId, selection, time }
emits:  { ready, error, select, time, document-change, save-state }
expose: { seek(sec), play(), pause(), select(id), reload(doc) }
~~~

- **受控**：文档在 `usePolishWorkbench` 里，`EditorHost` 不持有事实源。`doc` 变化 → 适配器加载；编辑器发出 change → emit 回页面。
- **两个适配器**：
  - `editorHost/dhampirVue.js`：Dev 线 —— 就是现有的 `PolishPreview` + `TimelineEditor`。先「包一层」，不改组件内部；拆分留到 §7 之后。
  - `editorHost/filmcraftEmbed.js`：FilmCraft 线 —— 嵌入（iframe / 官方 embed）。**协议未定（task-3）**，先只定义接口占位，不写实现细节。
- **必须保留的约束**（不改）：`#dhampir-canvas` 不许重挂；`#polish-props-dock` 空容器 + Teleport 目标；`preview/saved/done` 三个信号；`propsTarget`。
- `engine` 的选择由阶段 manifest / 项目配置决定，`EditorHost` 内切换，不散落在页面里。
- 扩展契约（task-4）：属性面板字段来自 schema，`SchemaField` 渲染，`EditorHost` 只发 selection id。

### 6.4 如何拆掉 3000 行巨石（方法）

1. **先搬不改**：整块 template 原样搬到子组件，props / emit 最小化；不顺手改逻辑 / 样式。
2. **先抽 composable**：把 `load` / 保存链 / job / 设置 patch 从 setup 里拿出来，页面只留「组合」。
3. **按信号边界拆**：`preview`、`saved`、`done` 三条信号必须保持先后；拆组件不改信号。
4. **每步都能 build + 现有判据绿**：不能「先删旧再补」。
5. **量化停止线**：新 SFC 单文件建议 ≤ 500 行（硬上限 800）；`PolishView` 目标：拆分后消失，只剩 `PolishWorkbench` ≤ 300 行。
6. **不改算法**：`engine.js` / `polish/*.js` / 模板与 Rust 的对拍不动（`check-*` 门禁）。

## 7. 分阶段实施顺序（先垂直切片）

**S0 基线冻结与清单（0.5 天）**
- 盘点 36 条 `data-cap` 与 8 条 polish 能力、17 个 check 脚本的锚点 → 「能力 → 新家」映射表；确定 `check-layout-invariants` 要改写的条目。
- 不改代码；产出：迁移清单 + 路由对照表。退出：每一条 `data-cap` 有唯一新家。

**S1 壳 + 预处理垂直切片**
- 新路由表（先注册 prepare）、`StageWorkbench`、`StageTabs`、`StageTaskBar`、`usePrepareWorkbench`、`PrepareWorkbench`（把 PrepareView 搬进新壳；先不搬手动切片）。
- 验收：预处理可完整走通（转写 → 检测 → 字幕编辑），主按钮状态机不变，任务条可用，刷新 / 深链直达。退出：`stage-prepare` 可用；旧页临时保留（S5 删）。

**S2 切片垂直切片**
- `SliceWorkbench` + `useSliceWorkbench`；把手动切片 / 添加片段从 Prepare 搬来；卡片墙挂进 SliceMain；`SliceDock` 事件属性；阶段设置（cutting）。
- 验收：切片墙、排序、筛选、单切 / 全切、静音、精修入口；未切事件池。退出：三阶段里两个已在新壳。

**S3 精修垂直切片（编辑模式）**
- `PolishWorkbench` + `PolishRail`（ClipRail）+ `EditorHost` + `usePolishWorkbench`；现有 PolishPreview / TimelineEditor 原样包进去；右侧属性 dock（Teleport 换目标）。
- 验收：选片段 → 编辑 → 保存 → 预览 → 时间轴；换片段不重挂 canvas；任务完成静默刷新；读失败不写盘。退出：精修编辑主链通。

**S4 精修聚合：素材 / 设置 / LLM / 封面 / 导出 / 任务**
- `AssetDock`（从 MediaLibrary 拆）；`PolishStageSettings`（三页签拆）；`PolishLlmPreset`；`PolishCoverMode`；`PolishExportMode`；`StageTaskBar` 接精修任务；删时间轴任务槽。
- 验收：§8 的清单。退出：精修页内全聚合。

**S5 设置归位 + 删旧**
- 全局「处理」页拆到三阶段设置；全局设置只留程序级；`ProjectSettingsView` 去三链接；删旧 `PolishView` / `PrepareView` / `ProjectSlicesView` 与旧 redirect / 旧 name；`STEPS` 文案统一；`App.vue` 的 `routeStep` 删；`wb.cache` 拆。
- 验收：grep 旧路由无残留；旧组件无 import。

**S6 拆巨石（可并行、可后置）**
- `TimelineEditor` 泳道拆分、`PolishPreview` 层拆分、`CoverDesigner`、`MediaLibrary`。
- 验收：拆前后行为清单 + 现有对拍门禁全绿。

**为什么这个顺序**：先垂直切片 = 每条切片都能单独 build、单独手测、单独回退；先做最小、依赖最少的预处理，最后碰最大的精修；拆分大件放在功能搬迁之后，保证「搬家」与「拆房」不是同一个 diff。

## 8. 验收判据（验证办法）

### 8.1 功能验收（按阶段）

- **预处理**：主按钮状态机（`PrepareView.vue:617-658`）语义不变；字幕轨道编辑 / 保存 / 读失败提示；ASR 模式 / 槽位；素材清单；重新检测。
- **切片**：卡片墙、排序、筛选、单切 / 全切、静音、精修入口、未切事件池、手动切片。
- **精修**：片段切换不重挂、预览 / 时间轴 / 属性、保存链、任务完成静默刷新、封面、导出、产物、发布标题、LLM 剪辑、去静音。
- **设置**：全局只有程序级；三阶段设置各自在自己的 dock；一条设置一处入口。
- **导航**：三段页签、深链、刷新保持、401 跳登录、admin 门控。

### 8.2 结构与门禁验收

- `npm --prefix webui run build` 通过。
- 17 个 `check-*.mjs`：改写的判据必须带变异自证（`check-layout-invariants.mjs` 现例）。
- `python3 scripts/check_module_map.py`、`python3 scripts/check_module_boundaries.py`（按仓规）。
- 新静态门禁（建议）：`check-stage-boundaries.mjs`（跨阶段 import 为 0）；grep `project-polish|project-prepare|project-slices` 为 0；旧 redirect 为 0。
- 几何断言：`getBoundingClientRect()` 宽高 > 0（rail 240 / dock 320 / taskbar 36；1440×900 与 1024×768 两档）；时间轴 / 预览同屏（现要求）。
- `data-cap` 36 条逐条有唯一新家，`check-simplify.mjs` 绿。

### 8.3 状态与回归验收

- 换项目重挂（`App.vue:92` 机制保留）、换片段不重挂（`PolishView.vue:928-931`）。
- 读失败不写盘、404 = 空态、silent refresh、onUnmounted 退订、`watchJob` 的 close。
- 任务完成只刷新本阶段（不再 `App.vue:254-269` 全量 invalidate）。
- 预览 / 成片对拍（`check-overlay`、`check-grid-parity`、`check-handheld`、`check-text-tilt` 等）不改。

### 8.4 量化停止线

- 新 SFC ≤ 500 行（建议），`PolishWorkbench.vue` ≤ 300 行；`PolishView.vue` 删除。
- 阶段间 import = 0；`data-cap` 覆盖率 100%。

## 9. 风险与需要防的回归

| 风险 | 触发 | 防护 |
|---|---|---|
| 拆组件丢功能 | 77 ref / 71 computed 的隐含耦合 | 先 S0 清单 + 逐条 data-cap 对照；每步 build + headless |
| 判据锚点腐烂 | `.right-col` / `.side-tabs` / `#tl-props-host` | 改写判据时保留变异自证；不要删检查凑绿 |
| canvas 重挂 | 换片段 / 刷新时 key 变化 | EditorHost 不 keyed by clip；`#dhampir-canvas` 不换；见 `PolishView.vue:928-931` |
| Teleport 面板消失 | `#polish-props-dock` 不在文档 / 不是空容器 | 挂载后再设 `teleportTo`（`TimelineEditor.vue:851-869`）；空容器 |
| 读失败当空态 → 写盘抹数据 | 新 composable 简化 load | 保留 `loadError` 闸门；404 单独判 |
| 静默刷新变非静默 | 新 stage 用 loading 卸子树 | `silent:true` 保留；不 key 变化 |
| 任务 UI 重复 | StageTaskBar + 旧 `#status` 同时存在 | S4 迁完删旧槽；一个任务源 |
| 状态跨阶段泄漏 | 共享 store 放选中 / 草稿 | §5 边界；静态门禁 |
| 旧路由深链失效 | 总决策明确不兼容 | 接受（不做 redirect）；发布说明写明 |
| 设置搬家丢入口 | 全局「处理」页拆走 | §4.6 表逐条映射；`data-cap` 校验 |
| FilmCraft 嵌入未定 | task-3 | EditorHost 适配层先留接口；不写死协议 |
| schema 表单未定 | task-4 | 属性 dock 先接现有 Teleport；后续换 SchemaField |
| 多用户 / admin | `adminOnly` 设置、`localNoAuth`、`multiUser` | 保留现有判据；设置搬家不改门控 |
| 构建产物 dist | 改 src 必须 build | 实施时 `npm run build` 并提交 dist |
| 首屏预算 | rail/dock 占宽 | 重测 `webui-capabilities.json` 的 first_screen_budget / floor |
| 文案长度 | 新 dock 里长文案 | 沿用 ≤20 / 硬上限 40 字的预算；解释进 title |

## 10. 未决问题

1. 全局 `SideNav` 的项目树要不要保留阶段子节点？建议：保留项目树，删三个 stage 子节点（阶段切换交给 StageTabs），避免两处导航。等 lead 拍板。
2. 手动切片是否整体迁入切片工作台？（本文建议迁；`PrepareView.vue:226-341` 是现役功能，需确认无使用场景冲突。）
3. 「重新检测」留在预处理还是切片也能触发？（建议只留在预处理，切片只给链接。）
4. 素材库首页入口是否删除？（建议精修唯一入口；若首页保留需明确是同一服务、无本地状态。）
5. 全局设置子页命名：`models` 取代 `llm`？`config`（处理）拆走后账号是否独立？
6. `/p/:pid/settings` 的 `yekitrim.toml` 原文编辑是否保留（manifest 化之后它是什么）？
7. 「LLM 预设」的定义与范围：只放精修链路选择 / 提示词 / 参数？谁定 schema？与全局「模型」如何边界？
8. 阶段 manifest 的字段 / 文件名 / 接口由后端契约（task-1 / task-4）定；本设计只给所有权与前端 view model 形状。
9. FilmCraft 嵌入协议（iframe？host bridge？）—— 等 task-3；`EditorHost` 只留接口。
10. `useJobs` 的 stage 过滤键：复用现有 `outKey/clipKey/…` 还是新增 stage 级 key？需与 scope_key 对口径（当前前端 `api/jobs.js`）。
11. 新壳的 rail / dock 是否影响 `docs/webui-capabilities.json` 的 `first_screen_budget` / `floor`；需要重新量。
12. 是否保留 `/p/:pid` 入口 + 上次 stage 的 localStorage；旧 key 不迁移。

## 11. 交接

- **已完成**：现状证据、问题、目标边界、IA / 路由 / 外壳、状态归属、组件拆分与文件树、分阶段顺序、验收判据、风险、未决问题（本文）。
- **未完成**：实现（本轮只设计）；manifest 契约（其它 task）；FilmCraft 嵌入协议；`data-cap` 逐条迁移清单（S0 的产出）。
- **下一步**：lead 审阅并确认 §10 的 1–4 与 7；确认后按 §7 的 S1 开工（壳 + 预处理垂直切片）。
- **阻塞**：无（设计可交付）；`EditorHost` 的 FilmCraft 适配等 task-3。
- **关键决策**：新路由无旧 redirect；三阶段各自 manifest；共享服务不共享页面状态；精修三模式 + 三 dock 页签；`polish.toml` 不再是渲染事实源。
