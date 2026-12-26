# webui/src/polish — 精修共享模块：预览求值器 / 画布参数 / SFX 播放 / 字体

> 范围：`webui/src/polish`/** ｜ 上游：`views/PolishView.vue`、`components/PolishPreview.vue`、`TimelineEditor.vue`、`CoverDesigner.vue` ｜ 验证：`node webui/scripts/check-overlay.mjs`

## 职责

> **定位（决策 D-1，整改 T15）**：`engine.js` 是**近似预览腿**（无 WebGPU 时的降级），**不是出片路径**；
> 真值方向 = 转译器（`tools/polish-to-dhampir.mjs`）+ Dhampir 求值；旧 `render-core/timeline.rs` 已删（2026-12-25 S3）。
> 它**允许**视觉细节差（噪点图案 / 部分特效强度 / 合成细节），但**时刻·时长·落点·描边宽度·档位倍率**
> 这类语义仍逐值对拍（13 条 parity 判据 11 条保留、2 条降级 —— 归类见 `crates/yekitrim-polish/AGENTS.md`）。
> 想验像素就走底座那条（`scripts/check-render-visible.mjs` / `.workbuddy` 探针），别在这里加像素判据。
本目录**已有一份 `README.md`**（`api.js` / `engine.js` / `audio.js` 的三行说明 + 那条移植纪律）
—— **动手前先读它**。与 Rust 侧的对应关系：`engine.js` 是出片模板
`crates/yekitrim-polish/templates/index.html` 的 Canvas 渲染器**移植**（纯函数特效状态机 + 各 `*At(idx, t)`
预览求值器）。⚠️ **真实出片路径**由**底座 Dhampir** 走（`tools/polish-to-dhampir.mjs` 把 `polish.toml`
转译成底座工程）；`templates/index.html` 是**参照实现**（它当年是 canvas 那条腿的模板，那条腿已删除），
转译器是它的平行重写 —— 两边仍然必须同口径，但"改模板 = 改出片"这句话**不再成立**。
⚠️ 曾经还有第三条 `yekitrim-render-core/src/timeline.rs`（wgpu 路径）—— 那条链连同 `yekitrim-wasm` 已整体删除，
旧 CPU 参考 `timeline.rs` 也在 2026-12-25 S3 删除（GPU 那侧交给独立的 Dhampir 底座）。覆盖层契约见 `docs/plan/overlay-stops-contract.md`。
`canvas.js` 是画布参数 SSOT，
`audio.js` 是 SFX 播放器与全应用共用的音量读写，`fonts.js` 按需加载项目字体。

## 入口

- `engine.js`：`buildIndex({config, subtitles, danmaku, duration, stickerSrc})` 建索引 + 全部求值器
  （`cameraAt` / `videoFxAt` / `getFlash` / `overlayStops` / `overlayFadeStop` / `gradientCss` /
  `getOverlayState` / `subsAt` / `capMeasure` / `wrapCaptionParts` / `danmakuAt` / `stickersAt` /
  `handheldSway` / `camFactor` / `evDuration` / `gridOrigin` / `freeRect` / `regionRect` / `regionOrigin`）、
  `GRID_RECTS` / `TRANSIENT_CAP` / `STICKER_BASE` / `STICKER_MARGIN_BASE`。
- `canvas.js`：`BASE_W` / `BASE_H` / `canvasOf(cfg)` / `stickerScale` / `stickerSize` / `stickerMargin` /
  `stickerFloatUp`（**画布参数 SSOT**，别在组件里另算一份）。
- `audio.js`：`readMasterVolume` / `readMuted` / `saveMasterVolume` / `saveMuted` /
  `createSfxPlayer({resolveUrl, onError})`（localStorage `yekitrim_master_vol` / `yekitrim_muted`；
  ⚠️ 音效**加载失败**经 `onError` 每个 name 只上报一次 —— 以前是纯静默，"预览没有音效"无从查起；
  组件侧记 debug 不刷 warn）。
- `fonts.js`：`ensureFontFace(pid, dir, id, {onDebug})`；`api.js`：polish 端点 + `watchJob`。
- `heat.js`：**热度曲线**（时间轴标尺带）的唯一口径 —— `heatSeries` / `heatBucketAt` / `heatCharCount`
  + `heatDisplay`（画线与读数**共用**的显示对比拉伸）+ 常量（桶宽 0.5s / 权重 0.6·0.4 / 拉伸指数 2）。
  ⚠️ 与 `process/punch.rs` 是「**继承四条 + 两处有意不同**」（窗口更细、权重反过来 —— 理由在模块头，
  别把"不一样"当漂移去改齐）；漂移判据 `node webui/scripts/check-heat-curve.mjs`。
- 漂移对拍脚本：`webui/scripts/check-overlay.mjs`（覆盖层色档）、`check-caption-wrap.mjs`（折行）、
  `check-sticker-anchor.mjs`（贴纸锚点/尺寸）、`check-handheld.mjs`（手持摇摆）、
  `check-stage-backdrop.mjs`（画面构成/衬底）。它们**从源码文本里扒函数**、零依赖、不 import 本模块。

## 边界

- ⚠ **改特效表现先改 `crates/yekitrim-polish/templates/index.html`，再同步移植到这里**：预览与出片
  必须一致（漂移的表现就是"面板里设了、预览/成片里没有"或"预览与成片断行/落点不一致"）。
- **覆盖层（overlay）的契约 = 一条规则，现役两处 JS 实现**（全文见 `docs/plan/overlay-stops-contract.md`）：
  `overlay_type == "gradient"` 的有效色档是 —— `colors` 滤掉空串后 ≥2 档就用它 / 恰好 1 档则用它 +
  同色零透明凑两档 / 没有 `colors` 但有 `color` 则 `[color, 同色零透明]` / 都没有就不渲染；
  `"color"` 以 `color` 为准、缺失时退回 `colors[0]`。**单色一律「该色 → 透明」**（用户定的语义）。
  **`fade_in` / `fade_out`**（黑场淡入/淡出，2026-09）走另一条口：整窗就是过渡（`fade_in` 起点全遮 →
  末端全透 = `opacity × (1 − dt/dur)`，`fade_out` 镜像），**不叠 0.4s 包络**（分支排在包络之前判），
  `color` 缺省 `#000000`、`opacity` = 遮罩最大不透明度。内建片头黑场 `intro-black` 已整条退役，
  片头那份是 `process` **只在初次后处理**补的 `fade_in` 事件（可拖可删、删掉后不再补，见
  `process/AGENTS.md` Step 3c）。
  ⚠ 求值器**必须保证返回 ≥2 档且无空串**（出片路径 `n == 1` 是 `0/0 = NaN` 抛 `IndexSizeError`，
  空串色档抛 `SyntaxError`，两者都会**打断整个 chunk 的渲染**）；⚠ 兜底出来的第二档必须是
  **同色零透明**（`overlayFadeStop`），**不能用 CSS 的 `transparent`** —— canvas 渐变在非预乘空间
  插值会插出暗红，而 CSS 那边两者等价，写 `transparent` 恰好让**浏览器预览与出片观感不一致**。
  现役实现：`templates/index.html`（**出片权威路径**）、
  `engine.js`、`PolishPreview.vue`（经 engine 的 `gradientCss`）。漂移检查跑
  `node webui/scripts/check-overlay.mjs`。
- ⚠ 两处 DOM/GSAP 预览的渐变 CSS **结尾那个 `)` 不能省** —— 少了它整条 `background` 非法被浏览器
  丢弃，表现正是"面板里设了色档、预览里什么都没有"（`engine.js::gradientCss` 一份，模板里
  `overlayGradientCss` 一份）。径向语义 = **中心该色、边缘淡出**。
- ⚠ 不透明度一律用**数值判定**（`typeof ev.opacity === 'number'`），**别写 `ev.opacity || 1`**：
  0 是合法值，falsy 判定会把它变成全不透明。
- **字幕限宽折行（A5）同样是两份实现**：出片权威 `templates/index.html::wrapCaptionParts` 与
  `engine.js::wrapCaptionParts`（经 `PolishPreview.vue` 的 `capRowsWrapped`）必须**逐字一致**。
  上限 3 行（`MAX_LINES`）、超 3 行按 `MIN_RATIO=0.7` 缩字号；安全宽 = 画布宽 × 0.875（竖屏 945px）。
  ⚠ 曾经 `append` 先读 `cur.length` 再判溢出，而溢出分支的 `pushLine()` 会把 `cur` 置空 →
  **任何一次折行都抛 `TypeError: can't access property "length", cur is null`**（竖屏安全宽只有
  945px，普通长字幕必折行）。改一边就同时改另一边，并用 `node webui/scripts/check-caption-wrap.mjs`
  对拍（21 项 + 4 处变异自证）。
- ⚠ **手持摇摆 `handheld` 一份参数表 + 两个 JS 副本**（模板 `handheldSway` / `engine.js handheldSway`）：
  Rust↔JS 由 `types.rs::handheld_sway_matches_js_reference` 的采样点钉住，两个 JS 由
  `node webui/scripts/check-handheld.mjs` 对拍（**改常数三处必须同步**；脚本自带扰动自证）。
  波形是**纯 `t` 的函数**（无累积状态）；⚠ **竖屏（`vertical = true`）跟运镜一起屏蔽**：
  `engine.js cameraAt` 的竖屏分支返回 `handheld: 0`（四条求值路径全部归零，DOM 预览层共用
  `window.__CAM_STATE` 自动跟随）。transform 组装顺序三处一致：`translate(sway)` → `rotate(sway)` →
  `scale(zoom × sway.scale)`。
- ⚠ **Dhampir 预览的画面由引擎自己那份工程画 —— 改 `props.config` 不会自动生效**：
  `dhampirEngine.open()` 只在 `startDhampir()` 里调**一次**，而工程 JSON 是**从磁盘 `polish.toml`
  转译**来的（`POST /polish/dhampir-project`）—— DOM 那条腿会 `buildIndex` 重算，引擎那条
  **收不到任何通知**。所以"改一个效果 / 把一个事件挪个时间"必须**重新拉工程 + `open()`**
  （`PolishPreview.vue::reloadDhampirProject`）；**触发点是"改动已落盘"，认的是
  `props.persistedConfig`**（= 磁盘上那份），⚠ **不是 `props.config`**。
  `config` 是页面手里的**镜像**：编辑器拖动时会 60ms 节流地把它换成内存中间态
  （`onTimelinePreview`，**不落盘**）。挂在它上面 = 每次拖拽都去磁盘要一份**还没写下去**的改动，
  拿回旧工程盖掉画面 —— 症状是"拖完松手，画面先闪回改动前的样子，等后处理跑完才追上"。
  两个信号**各有语义、触发两次**：① 落盘完成 ⇒ 反映你**手改的值**（快，松手就变）；
  ② 任务跑完 `load()` 之后再更新它 ⇒ 反映**后处理的校准结果**（慢，但与出片一致）。
  ⚠ `TimelineEditor` 的 `done` 同样挂在"落盘成功"上（`onceSaved`）—— 它原先**抢在 PUT 之前**
  发，以前侥幸没出事只是因为 `process` 前压着 1.5s > 700ms 落盘；有不等那 1.5s 的消费者就立刻穿帮。
  ⚠ **换字体也要走这条路**：`ensureProjectFonts(project)` 必须在 `open()` **之前**跑
  （首启 `startDhampir` 与热重载**两条路都要**）—— 这段原先只写死在 `startDhampir` 里，
  于是"换字体不热重载"；canvas 只用页面里已有的字体，没装就**静默回退**，而字号/位置/颜色全对。
- **贴纸尺寸与落点口径（四条路径同源）**：尺寸基准 = **画布短边** `stickerScale(cv)` =
  `min(W,H)/1080`（`canvas.js`，`stickerSize/Margin/FloatUp` 都乘它）——**竖屏也是 280px**，
  ⚠ 别改成 `W/1920`（那会按宽缩小、竖屏贴纸变小）；字幕/弹幕字号仍**不随画布缩放**，别顺手"统一"。
  ⚠ **两个锚点基准禁止"统一"**：事件 `ev.x/ev.y`（auto/placement 产出）是**盒子左上角**百分比；
  `[sticker] position`（manual = 用户点选的固定落点）是**盒子中心**百分比。契约测试
  `node webui/scripts/check-sticker-anchor.mjs`（64 项 + 4 处变异自证）。
- **画面构成（`[canvas] orientation` + `[stage] position / bg_mode / scale / padding`）与"衬底"**：
  摆放与背景由 `ProjectFile::resolve_stage(src)` **唯一推导**，本模块只读注入的 `_canvas.stage`。
  ⚠ 竖屏出片的模糊衬底有两道闸缺一不可：① `resolve_stage` 的背景门控是**画布方向**、不是 `axis`
  （`axis=="fill" && !portrait` 才 `none`）；② **出片是 canvas `renderFrame` 逐帧绘制，DOM 的
  `#bg-video-wrap` 完全不参与导出** —— 只把 `stage.bg` 消费在 DOM 上，表现就是「预览里有模糊底、
  成片被 shake / 画中画 / 手持摇摆挪开露纯黑」（不报错、不崩溃，只有逐帧像素能发现）。
  钉子：`node webui/scripts/check-stage-backdrop.mjs`（34 项 + 5 处变异自证）。模糊半径/倍率一律取
  契约里的值，**别写死 28px**。
  ⚠️ **2026-10-05**：主画面位置读契约的 `position_x_pct` / `position_y_pct`（0–100，界面两轴各五档
  吸附；`free_x`/`free_y` = 该轴可平移余量，**只读它决定置灰**），**不要再读 `position` / `position_pct`**
  那个过渡枚举（25/75 被压成 center）；`stage-*` 只有三档，所以 `.fit-box` 上那**实测余量 ×
  (pct/100 − class 基线)** 的修正是 DOM 版，与模板 canvas 的 `bx+(bwid-w)*pct` 是同一条插值的两处实现
  （都由上面那条门禁钉）。竖屏画布的整类门 = `engine.js::PORTRAIT_SWITCH`（与转译器 / 模板**同集合**）。
- ⚠ **区域读取优先级（`engine.js regionRect/regionOrigin`，须与 Rust 一致）**：`free_rect()` →
  `region_rects()`/`region_origin()` 一律**自由选框 > grid > `origin_grid`/`origin`**；
  `GRID_RECTS` 表须与 Rust `grid_rect` 对齐。
- ⚠ **音量 0 是合法值**：读回音量用 `isFinite` + clamp，**不能写 `parseFloat(...) || 1`**（falsy
  判定会把它变成 1）；音量/静音走**全应用共用**的 `yekitrim_master_vol` / `yekitrim_muted`，读写只走
  `audio.js` 导出的 `readMasterVolume/readMuted/saveMasterVolume/saveMuted`（别各写一份），
  且必须同时落到 `<video>` 元素（只调 SFX 播放器就是 bug）。
- ⚠ **出片逐帧路径里任何 `ReferenceError` 都是"整块 chunk 失败 → 整个 render job 失败"**：
  改了 `renderFrame` 附近（模板与 engine 同构）后至少跑一次带字幕的出片 —— 症状是**所有带字幕的
  片段都导不出来、无字幕的正常**。`check-stage-backdrop.mjs` 的 ③b 段钉住这类裸变量（判据走
  **去注释后的源码**，注释里出现同样字样会把判据自己顶翻）。

- ⚠️ **事故（2026-10-01）：删效果类型时"同一个手法"在三处留下连带损伤，预览整块消失**
  （用户报"视频和控件一起消失"，而服务端日志全是 200 —— 因为 Vue 遇到 render/setup 抛错会**卸载整块子树**）：
  ① `buildIndex` 的**桶清单**丢了 `vignette`/`sfx`（模板那份是全的）—— 桶是**按需创建**的，
  工程里恰好没有该类型事件时它就是 `undefined` ⇒ `for (const v of idx.vignette)` 抛
  `Symbol.iterator ... undefined`（实测那个工程有**五个**类型没有事件 ⇒ 会连炸五处）；
  ② `videoFxAt` 的**返回对象**被削成 `{shake, blur}` ⇒ 预览读 `f.camera.handheld` 抛
  `can't access property "handheld", i.camera is undefined`；
  ③ 词汇表 `overlay.ui` 写成**对象** `{}` ⇒ 编辑器 `(e.ui ?? []).includes()` 抛
  `includes is not a function`。
  **防它**：桶清单只许有一份（`INDEXED_TYPES`，初始化与排序共用；必须与 `templates/index.html` 同集合）、
  删字段前先 grep 消费者、`ui` 只许是数组 —— 三条都由 **`node scripts/check-preview-engine.mjs`**
  真跑一遍钉住（它 import 本模块、用**空工程**建索引跑那一族求值器；`--self-test` 证明删桶会抛）。
  **静态读源码抓不住这一类**，所以它在门禁链里（`.workbuddy/gates.mjs`）。

> 改动只允许落在本目录；跨模块改动先读对方卡，并跑两条门禁。

## 验证

```bash
node webui/scripts/check-overlay.mjs
node webui/scripts/check-caption-wrap.mjs
node webui/scripts/check-sticker-anchor.mjs
node webui/scripts/check-handheld.mjs
node webui/scripts/check-stage-backdrop.mjs
node scripts/check-dhampir-wiring.mjs --self-test   # Dhampir 接线（含热重载判据自证）
npm --prefix webui run build
```

前五条是漂移门禁（各打印对拍项数与变异自证，退出码非 0 即漂移）；**动 `engine.js` 就要跑全**——
它们把本模块与出片模板的每一份同口径算法钉在一起。最后一条重建 `webui/dist`（改了前端必须一起提交）。
