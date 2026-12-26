# S5 spike — 无 WebGPU 时 wasm 求值器能否单独跑

> 日期：2026-12-25 ｜ 任务：Dev 线 S5（DOM 预览腿改吃 Dhampir 求值器）｜ 状态：**可行**；第一段（运镜）、第二段（字幕/弹幕 overlay）、第三段（贴纸 layers）已落地；特效仍为 DOM 自算
> 计划：`docs/plan/dhampir-standalone-refactor.md` §S5 / §2.7

## 结论（先看这句）

**可行。** `dhampir_project_open` + `dhampir_project_set_subtitles` + `dhampir_project_frame` 是纯 CPU 求值，
不依赖 WebGPU。在 Node v25.5.0、`navigator.gpu === undefined` 的环境里，用 wasm-bindgen 的 web-target glue
（`www/pkg/dhampir_wasm.js`）`initSync` 成功，host API = 8，工程 open 成功并逐帧返回 `FrameResult`。
GPU 只在 `dhampir_project_attach` / `dhampir_project_draw` 那条路才用到。

## 实测证据

| 项 | 值 |
|---|---|
| wasm 包 | `F:/Sinsa/Code/dhampir/crates/dhampir-wasm/www/pkg`（2026-12-25 03:52，8,814,659 B） |
| glue | `dhampir_wasm.js`，web target；`initSync({module: wasmBytes})` 直接实例化（不 fetch） |
| `navigator.gpu` | `undefined`（Node v25.5.0） |
| `dhampir_host_api_version()` | **8** |
| `dhampir_project_open`（`fixtures/sample-project.doc.json`） | `{"parsed":true,"ok":true,"issues":[],"warnings":[]}`，11.1 ms |
| `dhampir_project_frame` 同工程 | frames 0/1/15/30/60/90 全部返回 `frame,layers`；首帧 3.66 ms，后续 0.10–0.42 ms（Node） |
| `fixtures/effects-demo.json` | 860 帧，frame 0–90 均 2 层（`blend-base-darken` / `blend-top-darken`） |
| 真实转译工程（`.workbuddy/io-fixture` 重新转译，project_schema 2） | open ok；`first_frame=0`、`end_frame=105`；frame 0/15/30/45/60/90 均 3 层 |

真实工程逐帧（3 层 = 背景 `bg-video-*` / `bg-adjust` / 主画面 `main-*`）：

```
F0   main-0 scale=4.5   rot=0  overlay=none
F15  main-1 scale=4.5   rot=0  overlay=2/0
F30  main-1 scale=6.75  rot=0  overlay=1/0
F45  main-1 scale=6.75  rot=0  overlay=none
F90  main-2 scale=6.75  rot=0  overlay=none
F105 layers=0 (end_frame 是开区间)
```

### overlay 必须 `set_subtitles` 之后才有

`dhampir_project_frame` 的 `overlay` 来自单独登记的文本（字幕/文字元素的 ASS/SRT 旁写文件）。
**不调 `dhampir_project_set_subtitles(assetId, text, format)` 时 `overlay` 键根本不出现**（不是空数组）。
服务端 `POST /api/polish/dhampir-project` 已经返回 `{project, subtitles}`（按文件名）；DOM 求值器按
`project.assets[kind=subtitle].uri` 的 basename 去 `subtitles` 里取文本，再逐条 set_subtitles。

实测（真实转译工程，喂 `dhampir-subtitle.srt` + `text_hook_top.ass` 两份）：`set_subtitles` 都 `ok:true`；
F15 overlay items=2，F30 items=1，item 形状 = `{text, rect:{x,y,width,height}, opacity, dy_px, color}`。

### 代码路径（为什么说不碰 GPU）

- `dhampir_project_open`（`timeline_host.rs`）：`load_doc` → `validate_project_doc` → 写 thread_local `PROJECT`；
  只清 HISTORY / 帧缓存 / 动图缓存，不调 `gpu`。
- `dhampir_project_frame`（`timeline_host.rs`）：只读 `PROJECT` → `compose::evaluate_v2_with_assets` +
  `frame_overlay` → `FrameResult`。无 `attach`/`draw`/`request_context`。
- GPU 入口是 `dhampir_project_attach`（拿 canvas）与 `dhampir_project_draw`；`startDhampir` 的
  `if (!navigator.gpu) throw` 只是它自己的门，不在求值这三条导出里。

## 落地的最小可验证改动

1. 新模块 `webui/src/polish/dhampir-frame-eval.js`：`subtitleEntriesOf` / `mainLayerOf` /
   `createDhampirFrameEval(pkgNs)`（open / set_subtitles / frame，带逐帧缓存）。
2. `webui/src/components/PolishPreview.vue`：
   - 新增 DOM 求值器状态（`domFrameEval` / `domFrameEvalReady` / `domFrameResult`）。
   - 入口三条：**Dhampir 起不来（退回 DOM）**、**用户点按钮退出 Dhampir**、**DOM 腿落盘热重载**。
     没有 WebGPU 时 onMounted 直接 `ensureDomFrameEval()`。
   - `dhampirBaseCamera` 在 DOM 模式下优先吃 `FrameResult.layers[].transform`（`mainLayerOf`：按
     `main-` 前缀，修掉原先把 `clip_id === 'main-0'` 当唯一主层的旧假设——多段工程是 main-1/main-2）。
   - 不在 Dhampir 模式时绝不 `open()`：wasm 的 `PROJECT` 是模块级单例，`open` 会清 HISTORY/帧缓存/动图缓存。
3. 构建：`npm --prefix webui run build` 通过（dist 指纹 49da3e1626f4460e）。

## 不能一步到位的地方（全量语义替换的缺口）

1. **overlay 没有逐字/倾斜/压扁/逐字动效字段**：`TextItemView` 只有 text/rect/opacity/dy_px/color。
   DOM 现有 `subsAt` / `getElements` 供 39 档样式动效与 19 档逐字变换（`perCharSpans` / `textTiltTransform`），
   FrameResult 不暴露这些 → 直接换会让这些预览效果消失。
2. **overlay 的 style 是整条一份**：`subtitle_style` 一套（color/outline/stroke_px/stroke_color/shadow…），
   没有 font-family/font-weight/font-size/逐轨样式；文字元素与字幕共用一份，无法按轨还原当前 DOM 的两套样式。
   `rect.height` 只是归一化行盒。
3. **layers 不含贴纸语义**：没有 sticker 的 `sticker_map` / emoji 兜底 / 贴纸状态机（popIn/floatUp/fadeOut）；
   `source` 是 asset_id，要自己映射回 uri。
4. **全局特效不是一层同名语义**：`flash` / `noise` / `vignette` / `overlay` 被转译成调整图层（effects 里是
   `contrast`/`brightness`/`saturation`/`gaussian_blur` 等）与不透明度关键帧；FrameResult 只给当帧 effect params，
   DOM 的 `getFlash` / `getNoiseOpacity` / `getVignette` / `getOverlayState` 仍自算（可后续映射，但要逐项对拍）。
5. **主层选择**：`clip_id` 是多段的 `main-0/1/2`；旧代码的 `find(main-0) ?? layers[0]` 会选到背景层。
   （本次 `mainLayerOf` 已按前缀修）

## 剩余项（建议下一批）

- 用 `FrameResult.overlay.items` 替换 `subsAt` 的排版（先保逐字动效的缺口怎么补：要么扩展 host API 带 per-char，
  要么把逐字预览标成 DOM 专属的展示近似）；`danmakuAt` ← `overlay.danmaku`；`stickersAt` ← layers。
- `videoFxAt` / `getFlash` / `getNoiseOpacity` / `getVignette` / `getOverlayState` 的 FrameResult 映射与对拍。
- 删 `engine.js` 的 `cameraAt` / `stickersAt` / `subsAt` / `danmakuAt` 等语义函数（需先把 13 条 parity 判据
  改到新口径，不能先删）。
- 默认路径与 `dhampirMode` 解耦：现在是「WebGPU 可用 → 默认 Dhampir；不可用 → DOM + wasm 求值」；
  彻底删按钮 / 单腿化仍待办。
- 新增帧级对拍门禁（`dhampir_project_frame` vs DOM 数值，容差 ε），本次只出了单帧测量。

## 复现命令

```bash
# 1) 转译一份真实工程（project_schema 2）
node tools/polish-to-dhampir.mjs .workbuddy/io-fixture --out .workbuddy/s5-fixture.doc.json
# 2) 无 WebGPU 的 Node 求值（web-target glue initSync）
node .workbuddy/s5-module-check.mjs
```

相关门禁结果见本轮汇报（build / webui check-*.mjs / 根目录 check-*.mjs / 结构门禁）。

---

## 第二段（2026-12-25 晚）：字幕 / 弹幕基础数据改吃 FrameResult.overlay

### 做了什么

- `PolishPreview.vue` 新增：`overlayView`（= `domFrameResult.overlay`）、`overlayCaptionLines`、
  `overlayDmRows`、`overlayLegActive`。
- **弹幕**：`dmRows = overlay.danmaku → {text, x: rect.x*W, y: rect.y*H + dy_px, opacity, color}`；
  `overlay` 缺席（求值器未就绪 / 这一帧没 overlay）才回落 `danmakuAt`。
- **字幕**：`overlay.items` 的**行级** `text / rect / opacity / dy_px / color` → 绝对定位的 `.ov-cap` 行盒
  （rect 归一化 × 画布 W/H；fontSize = rect.height/1.5 或匹配到的 DOM 行字号）。
  · 文字元素仍走 `PreviewTextLayer`（getElements，逐条样式来自 process）—— 用「文本相等或包含」从 overlay 层排除，避免双画。
  · 能按文本匹配到 `capRowsWrapped` 的同一行时，沿用 DOM 的逐字 `spans`、`formStyle`、`ring`、字号（`fontScale`）；
    匹配不到就只画 overlay 文本（纯行级）。
  · 旧 `PreviewCaptionLayer` 仅在无 overlay 时（`v-else`）走 —— 原路径保留作回退。
- **UI 标注**：DOM 模式且 overlay 生效时显示
  「DOM 近似 · 字幕/弹幕取 Dhampir overlay（逐字/逐轨样式为近似）」，title 写清哪些字段来自 overlay、哪些仍是 DOM 增强。
- 新增 CSS：`.ov-captions` / `.ov-cap` / `.overlay-leg-note`。

### 仍是近似 / 未替换（别假称全量完成）

1. **逐字变换 / 逐字动效 / 倾斜 / 竖排 / 白环**：overlay 没有这些字段 → 只能按文本匹配回 DOM 的
   `capRowsWrapped` 行来保留；匹配不到（折行不同 / 文字元素已排除）就没有。
2. **逐轨样式**：`overlay.subtitle_style` 是 `items.first()` 的轨道样式（多条字幕轨会串），所以
   **没有**用它的 stroke/color 去改样式；字号/描边/字体仍来自 DOM `subStyle`（近似）。
   单条 `item.color` / `opacity` / `dy_px` 是逐条权威值（已用）。
3. **文字元素**（`kind==='text'` 的 ASS 轨）仍走 `getElements`（`texts`），没吃 overlay。
4. **`subsAt` / `danmakuAt` 没删**：仍是 overlay 缺席时的回退，且 `capRowsWrapped` 还靠 `subsAt` 的
   文本对位取增强。`stickersAt` / `videoFxAt` / `getFlash` / `getNoiseOpacity` / `getVignette` /
   `getOverlayState` 也仍自算。
5. `dhampirMode` 仍可选（默认 WebGPU 可用自动进 Dhampir，不可用 DOM + wasm 求值）。

### 守卫

- `npm --prefix webui run build` 通过（指纹 90a52d72d3fd5a60）。

---

## 第三段（2026-12-25 晚）：贴纸改吃 FrameResult.layers；特效映射评估；dhampirMode 评估

### 已实现：贴纸

- `PolishPreview.vue`：`domFrameAssets`（`/api/polish/dhampir-project` 的 `project.assets`）、
  `domStickers`（原 `stickersAt`）、`overlayStickerRows`、`stickers`（两源合并）。
- 映射（demo fixture 实测）：`clip_id` 以 `sticker-` 开头的 layer → `source`=asset id、
  `transform.x/y`=**中心坐标**（相对画面中心的像素）、`scale` 含 fit、`rotation_deg`、`opacity` 含淡出关键帧。
  `left = W/2 + t.x − asset.width*t.scale/2`，`w = asset.width*t.scale`（h 用 height），
  `src = clipMediaUrl(asset.uri)`，`name` 优先取同 src 的 DOM 条目名（对 `stickerFailed` 键）。
- demo 实测：F588 `sticker-0` src=`sticker/demo_v.png` transform `{x:-666.4,y:14,scale:1,rot:0}` op=1
  → left 153.6 / top 414 / w=h 280；F589 scale 0.4 → w=h 112；asset 280×280 uri `assets/stickers/demo_v.png`。
- emoji 贴纸：转译器找不到图片文件 → DROP、不生成 layer ⇒ 仍由 `stickersAt` 的 `isEmoji` / 无 src 条目画（两源合并）。
- `PreviewStickerLayer.vue` 支持逐条 `st.w/st.h` 内联 width/height（emoji 条目无 w → 仍用 `--sticker-s`）。
- 回退：`domFrameResult` 缺席 → 原 `stickersAt`。

### 未替换：videoFxAt / getFlash / getNoiseOpacity / getVignette / getOverlayState

`FrameResult.layers[].effects` 确有 flash / noise / vignette / overlay / gaussian_blur 的 kind+params，
且 core 的 `amount × layer.opacity` 与 DOM 的 `amount × envelope` 公式对得上（demo 实测 noise max 0.0796≈0.08、
vignette 0.5、overlay 0.0333）。但**不能无损**，所以保留 DOM 自算：

1. `flash` kind **同时承载 flash 与 hue_shift**（spec: hue_shift → kind flash, amount 0.25, color [1,0,0.25]）。
   demo 实测 flash 类 effect 的 max 是 0.25 → 单看 kind 分不出走 `getFlash` 还是 `getOverlayState` 的 hue 档；
   按颜色猜不可靠（用户可自定义 flash 颜色）。
2. overlay 单色→透明：转译器把第二档 alpha（0）折进 `amount`（CLAMP 取平均），FrameResult 只看到同色两档
   （r2=r,g2=g,b2=b）→ 重建会变成**整块均匀半透明**而不是渐变。
3. 组合规则不同：Dhampir flash MaxStrict / vignette·noise MaxInclusive / overlay over；DOM 是「取第一条命中」。
4. `shake` 被烘进主层 `transform.x/y` 关键帧（与运镜位移混在一起），无法单独还原 `getShake`；
   `blur` 的 gaussian_blur radius（σ=radius/2）是层效果、DOM 是 video 的 CSS filter；`pulse` 已并入 scale（已吃）。
5. overlay 的 angle/shape 可逆（CSS→底座 = −90 的逆变换），但前面几条已足以判定不无损。

⇒ `videoFxAt` / `getFlash` / `getNoiseOpacity` / `getVignette` / `getOverlayState` **保留 DOM 自算**，
不假装替换；UI 的「DOM 近似」提示 + 本文档标注为近似。

### dhampirMode 默认化评估

- 现状：`onMounted` 自动 `toggleDhampir()`（有 WebGPU 默认进 Dhampir 真渲染）；无 WebGPU → catch 后
  `dhampirMode=false` + `dhampirError` → `ensureDomFrameEval` 走 DOM+FrameResult。按钮仍可手动切换。
- **不建议**把 `dhampirMode` 去掉 / 冻结为唯一路径：DOM 腿仍有上述近似（特效、逐字/逐轨、文字元素等），
  WebGPU 路径是更精确的真渲染；去掉按钮 = 有 GPU 的机器失去精确预览。
- 「dhampirMode 不再可选」的 S5 验收项 **未达成**，如实记为未完成。DOM 腿已明确标「DOM 近似」（UI + 文档）。

### 守卫

- `npm --prefix webui run build` 通过（指纹 5ae4ed67cf5abb8d）。
- 全部 `webui/scripts/check-*.mjs` exit 0；根目录 preview 相关门禁（preview-engine / preview-audio /
  preview-anim / text-layer-not-doubled / sway / karaoke / element-pos / effect-registry /
  dhampir-wiring / camera-zoom-parity / dhampir-preview-ring / dhampir-drop-list）exit 0。
