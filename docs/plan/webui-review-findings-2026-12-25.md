# WebUI 全阶段 Review Findings（2026-12-25）

## 切片阶段（review-slices）

### 高
- **H1 1440 视口卡片墙被新壳挤成单列**：StageWorkbench 240+1fr+320 布局 + .cols-3 minmax(250px) → slice-main 506px 单列；1440 时 1 列、1280/1024 也是单列，只有 1920 才 3 列。旧 ProjectSlicesView 无 rail/dock 时是整宽多列。
- **H2 dock 不 sticky**：StageWorkbench .stage-dock 无 position:sticky，页面滚到卡片墙中部后 dock 在视口外；滚动 1500px 后 dock.y=-1412。

### 中
- **M1 loadCutting 不检查 config_error**：useSliceWorkbench.js:139-150 将解析失败当默认值并置 cuttingLoaded=true，允许保存。
- **M2 手动切片默认收起且不记忆展开**：ManualSlice details 没有 useDisclosure/open 绑定，默认 false；旧 PrepareView 默认展开并 localStorage。

### 低
- L1 旧 stagger/pop-in 动效未搬；L2 空态文案仍「去识别」；L3 卡片 @click 无键盘可达性；L4 同页两个同名「添加片段」；L5 事件属性两处编辑且 dock watch 可能重置输入；L6 任务条 outKey 串阶段；L7 showEmptyAll 未用 / ManualSlice 的 togglePlay 未接 / capabilities id 仍是 prepare.manual-slice / markHint 有 ** 字面量。

验证：build、stage-boundaries、layout-invariants、simplify、build-equivalent、结构门禁全过；headless Chrome 实开 #/p/1/slices 无异常，13 卡 / 79 未切事件。

## 预览与效果（review-preview）

### 高
- **H1 DOM 腿把 Dhampir 主层绝对 scale（含 FIT）当相对 zoom**：PolishPreview.vue:2581-2589 返回 { scale: t.scale } → :3207 camScale = baseCam.scale * sway.scale；主层 scale 已含 FIT（如 4.5/6.75），DOM <video> 又 object-fit 一次 → 恒定放大。同根因 pickCamera / pctAt 在 selectMode 下反解错位。需除以同一套 stage FIT，或由 host API 单独给 camera zoom。

### 中
- M1 overlayLegActive 绑当前帧 overlay → 「DOM 近似」提示随字幕窗口闪烁并顶动布局。
- M2 ensureDomFrameEval await 后没有 dhampirMode 守卫 → 可在 Dhampir 引擎运行时 open() 清共享 wasm PROJECT。
- M3 overlay 存在但过滤后 items=[] 时 v-if 仍真 → DOM 字幕回退被隐藏。
- M4 文字元素过滤 ek.includes(k) 会误删合法字幕；打字机两套时钟会重复。
- M5 overlay 路径丢掉旧 DOM 的 pulse scale / yOff（与出片一致但属可见差异）。

### 低
- L1 Dhampir 模式分支仍 find(main-0) ?? layers[0]，应与 DOM 共用 mainLayerOf；L2 domFrameEvalError 只在 console.warn；L3 注释仍写 7 但 DHAMPIR_HOST_API=9；L4 提示文案说贴纸来自 overlay 实际来自 layers。

补充结论：check-polish-page-loads 失败是旧锚点过期（.props-host → #polish-props-dock；.ml-nav 在 AssetLibrary modal 内）＋服务进程环境权限（字体映射临时文件 E:\media 拒绝访问），不是页面挂载失败。CDP 实测新页 0 exception。

## 外壳 / 导航 / 全局样式（review-shell）

### 高
- **S1 1101–1366px 主列被 240+320 固定侧栏挤扁**：1440 主列 522，1366→448，1280→362，1200→282，1101→183；1440 .stage-main scrollWidth 595 > 522（.preview-controls 溢出 73px）。旧 PolishView 的 @media(max-width:1000px) 与 .preview-controls flex-wrap 未迁移。

### 中
- S2 StageTabs 无 flex:none，1024 宽被压到 111px（scrollWidth 231），只露第一个页签。
- S2 窄屏 dock 抽屉无 role=dialog/焦点管理/Esc/滚动锁（未用 useOverlay）。
- S2 check-polish-page-loads 旧锚点：.props-host → 新页是 .editor-host/#polish-props-dock；首页 .ml-nav 已删，应改走 AssetDock → modal；仅换锚点会 --self-test 假通过。
- S2 STEPS 改名（预处理/切片/精修）后 CTA 文案仍「去识别 / 去挑片段 / 去出片」等。

### 低
- S3 非 stage 路由把 wb.last 覆盖成 prepare；切精修三模式滚回顶部；router setScope 死 import；StageTaskBar 只取最新一条任务会盖掉旧失败；无新壳几何门禁；若干旧路由/注释过期。

已确认：新 stage-* 路由齐全、旧路由/redirect 无残留、StageWorkbench dock v-show 保留 #polish-props-dock、1440 rail 240/dock 320/taskbar 36 静态成立。

## 预处理阶段（review-prepare）

### 高
- **P1 ≤1100 阶段设置抽屉被 .crumbs 压住**：StageWorkbench .stage-dock.is-drawer fixed z-index 55 在 App .content z-index1 堆叠上下文内，.crumbs sticky z-index9 盖住抽屉顶部 52px，关闭 × elementFromPoint 命中 DIV.crumbs，点不到；mask 也被压住。需 Teleport 到 body 或提升堆叠上下文。

### 中
- P2 1024 StageTabs 被压到 218/231，出现横向滚动（同 shell）。
- P2 阶段设置改回默认值/清空主播名保存成功但不生效：全局 config 非默认时 merge 条件（num_workers!=0 等）不覆盖。
- P2 阶段设置读取失败后无重试入口，整张表单被锁。

### 低
- P3 处理选项 details 展开不持久化；启动任务后 StageTaskBar 最长 10s 不显示（attachJob 没 reloadJobs）；失败原因只有单行省略；无 S1 几何自动判据；若干 S5 后过时注释。

已确认：主按钮状态机/ASR 槽位/字幕保存写闸/素材清单/检测确认与旧 HEAD 语义等价；build、layout、simplify、build-equivalent、stage-boundaries、结构门禁全绿；1440/1024/760 无异常无横向溢出。

## Dhampir 底层 / 底座（review-base）

### 高
- **F1 project_schema 1→2 的脚本/守卫未同步，3 条门禁现在真红**：check-frame-pacing（unsupported_project_schema）、check-local-backend 24/25（断言仍 ===1）、check-old-project-baseline 读 out/effects-demo 仍 schema1；另有 check-dom-camera-parity/dhampir-local/handoff-probe/measure-dom-parity/waapi2doc/cache-probe 等残留 project_schema:1 与 view 字段。
- **F2 no-op 命令仍 rev+1 并压 History**：dhampir_command_apply / dhampir_project_edit 只判 is_ok 就 push history + REV+1；move 原位、空 Batch、setProps 同值均产生无意义历史。

### 中
- F3 host_api 9 文档/注释大面积漂移（host-api.md 仍写 8/v8、无 v7→v8 段、命令数 10→实际 15；README 仍 host_api=7；旧 host-api-v8.d.ts 保留）。
- F4 契约 §4.5 的 commands/effects schema 派生物没有落地（无 effects.schema.json / commands.schema.json / d.ts）。
- F5 YekiTrim MIN_PROJECT_SCHEMA / xtask MIN_DHAMPIR_PROJECT_SCHEMA 仍为 1。
- F6 ParamType::Int 没有运行时整数校验（setProps 接受 1.5）。

### 低
- F7 cargo fmt --check 110 处 diff。

已通过：cargo check/test（TEMP 可写）、wasm32 check、api-surface、host-api-contract、timeline-contract、effect-registry、dep-graph、host-parity、dhampir-wiring 108、结构门禁等。

## 精修阶段（review-polish）

### P0
- **P0-1 导出页发布标题/主播名绑错源**：PolishWorkbench clipEntry 来自 polishByDir（无 publish_title_core/streamer_name 字段），PolishExportMode 取到空值；保存会写空标题/清 streamer。需改收 clips 行或合并。
- **P0-2 .preview-card 撞全局 app.css**：EditorHost 用 class="card preview-card"，app.css 遗留 .preview-card{display:flex;...} → 预览卡横向 flex，.preview-head 130×340、标题竖排三行。改名或删旧规则。

### P1
- P1-3 素材库 modal 打开是收起态（AssetLibrary useDisclosure false，switchKind 不置 libOpen）。
- P1-4 LLM 全部重做/只重做本段完成后时间轴不重载（reload 后未 reloadTimeline）。
- P1-5 改落点不切固定落点（startPointEdit 未用 startManualPickOneStep；auto 下保存无效）。
- P1-6 字体下拉丢过滤/兜底（Noto Color Emoji 可选，不在库字体显示默认）。
- P1-7 样式写入闸门丢了（cfgError 后仍可保存）。
- P1-8 产物默认选中变成列表最后一项（cover_1.jpg）而非最新成片。
- P1-9 导出页丢「写回本项目」与 followName 三态。
- P1-10 发布标题 dirty 守卫丢，reload 重置正在编辑的输入。
- P1-11 字体读取错误不显示/无重试。
- P1-12 check-polish-page-loads 旧锚点（shell 已处理）。
- P1-13 watchJob 订阅未退订。
- P1-14 导出模式状态跨片段不重置。

### P2
- llmMissing 未传；弹幕偏移无滑块；过时「背景模式在旧精修页」提示；属性 dock 空态重复；saveIntroOutro 丢 ready/ioBusy 守卫；产物预览兜底缺失；两个「只重做本段」入口；AssetLibrary pid 未用/过时注释。

验证：build、19 个 webui 判据全绿；CDP 编辑页挂载成功（#polish-props-dock 有 Teleport 内容、0 异常），但导出页标题为空、预览卡 flex 布局错、素材库 modal 收起。

## 修复完成（最终验证）

- 6 个阶段 review 均完成并写入 findings；随后 review-preview / review-shell / review-prepare / review-base / review-polish 各自修复。
- 预览：FIT 归一化、overlay 提示/竞态/回退/文字去重；精修：导出标题源、preview-card、素材库 modal、LLM reload、落点、字体、写闸、导出选择、watchJob；外壳：响应式断点、StageTabs、抽屉 Teleport+useOverlay、check 锚点、CTA；切片：卡片墙列宽/ sticky dock 等（review-slices 的 findings 已记录；需注意是否全部修复——本轮后续修复是否覆盖 H1/H2 由最终状态验证为准）；底层：schema 守卫、no-op rev、host_api 文档、MIN schema、Int 校验、fmt。
- 最终验证：webui build + 全部 webui checks 除 check-polish-page-loads 外 exit 0；check-polish-page-loads 唯一失败为服务进程写 E:\media 字体映射临时文件被拒（os error 5，环境权限）；YekiTrim cargo check、结构门禁、dhampir-wiring 108、camera parity、diff check 通过；Dhampir workspace check/tests、api-surface（9/63 导出）、host-api-contract 43 类型、timeline-contract、effect-registry、dep-graph、host-parity、check-project-schema 全绿。
- 注意：check-polish-page-loads 的 A4/B2 仍因上述环境权限 SKIP；用户在本机普通终端启动服务后应能获得完整 Dhampir 预览。

## 切片阶段 findings 已补齐（review-slices 修复）

- H1 卡片墙 minmax 200px → 1440 两列（255px 255px），1024 两列（213px）；H2 slices dock sticky top70/max-height；M1 config_error 拦截；M2 manual slice useDisclosure 默认展开；另加卡片键盘可达、StageTaskBar scopeKinds、手动切片改名、check-slice-geometry 几何断言。
- 验证：build、layout、simplify、stage-boundaries、结构门禁、CDP 1440/1024 全绿。
