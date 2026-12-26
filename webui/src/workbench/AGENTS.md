# webui/src/workbench — 阶段工作台统一外壳（S1）

> 范围：`webui/src/workbench/**` ｜ 上游：`webui/src/App.vue`、`webui/src/router.js` ｜ 验证：`npm --prefix webui run build`

## 职责

统一外壳：`StageWorkbench`（rail / main / dock / taskbar 槽位 + 折叠）· `StageTabs`（crumbs 里的三阶段页签）· `StageTaskBar`（本阶段任务条，读共享 `useJobs`）。
外壳只做布局、折叠（localStorage，UI-only）与断点；**不取数、不拥有业务状态、不 import 任何 stage 页面**。

## 入口

- `StageWorkbench.vue`：props `{stage, pid}`；slots `#rail #main #dock #taskbar`；折叠键 `yekitrim.v2.stageWorkbench.<stage>`（`{railCollapsed, dockCollapsed}`）；≤1320px 时 dock 变抽屉，≤1000px 时 rail 自动收到 48px（用户点开可 pin 住）。
   窄屏抽屉用 `Teleport to="body" :disabled="!isNarrow"` 出 `.content` 的 z-index:1 堆叠上下文（否则被 `.crumbs` 盖住）+ `useOverlay`（焦点圈定 / Esc / 还焦点 / 滚动锁）。
- `StageTabs.vue`：标签唯一来源 `utils.js::STEPS`；当前阶段由 `route.meta.stage` 传入。
   路由是 `/p/:pid/{prepare,slices,polish}`（`stage-*`，polish 另有 `:clip` / `cover` / `export` 子路由）。
- `StageTaskBar.vue`：props `scopeKeys`（`api/jobs.js::outKey/clipKey/idxKey` 的返回值）；`useJobs` 过滤；取消走 `jobsApi.cancel`；「全部任务」调 `openJobs()`。

## 边界

- 外壳不 import `stages/*`；阶段页面只向槽位填内容。
- 不新建任务源：任务只来自 `composables/useJobs.js`，过滤键只来自 `api/jobs.js`。
- 折叠是 UI-only，不写 store、不持久化业务状态；新键一律 `yekitrim.v2.*`。
- 任务条失败原因必须常驻显示（唯一例外，不许改成 toast）；无活动任务时先显示最近一条 failed。
- 改动只允许落在本目录（跨目录先读对方卡并在提交说明里写理由）。

## 验证

```bash
npm --prefix webui run build
```
