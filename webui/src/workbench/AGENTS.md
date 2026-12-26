# webui/src/workbench — 阶段工作台外壳（最小容器 + 任务条 + 阶段页签）

> 范围：`webui/src/workbench/**` ｜ 上游：`webui/src/App.vue`、`webui/src/router.js` ｜ 验证：`npm --prefix webui run build`

## 职责

- `StageWorkbench.vue`：**只做外壳容器，不规定栏数**。props `{stage, pid}`，默认槽放页面主体，`#taskbar` 槽存在时渲染底部吸底任务条（36px）。
- `StageTabs.vue`：crumbs 里的三阶段页签；`StageTaskBar.vue`：本阶段任务条（读共享 `useJobs`）。
- **布局归各阶段页自己管**：`StageWorkbench` 不再有 rail / main / dock 三栏栅格、折叠 localStorage 键或窄屏抽屉 Teleport（2026-12 P1 拆除统一 `240/1fr/320` 壳）。

## 入口

- `StageWorkbench.vue`：渲染 `.stage-wb[data-stage][data-pid]` + `.stage-wb-body`（默认槽）+ `.stage-taskbar`（`#taskbar`）。
- `StageTabs.vue`：标签唯一来源 `utils.js::STEPS`；当前阶段由 `route.meta.stage` 传入。路由为 `/p/:pid/{prepare,slices,polish}`。
- `StageTaskBar.vue`：props `scopeKeys`（可选 `scopeKinds`）；取消走 `jobsApi.cancel`；「全部任务」调 `openJobs()`。

## 边界

- 外壳不取数、不 import `stages/*`、不拥有业务状态、不写折叠 localStorage。
- 各阶段页在默认槽里摆自己的主列 / 右栏 / 横条：预处理 = 主列 + 340px 右 dock（≤1240px 单列）；切片 = 整宽工具条 + 卡片墙（设置进弹窗）；精修 = 顶栏 + 横向片段条 + 编辑态 `1fr + 336px` 右栏（≤1200px 右栏纯 CSS 抽屉，DOM 位置固定不 Teleport，保证 `#polish-props-dock` 不搬动）。
- 不新建任务源（只走 `useJobs` + `api/jobs.js`）；任务条失败原因常驻显示，不许改 toast。
- 改动只允许落在本目录（跨目录先读对方卡并在提交说明里写理由）。

## 验证

```bash
npm --prefix webui run build
```
