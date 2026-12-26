# yekitrim-render-core — 事件/时间线**类型**与时间线数学（不含 GPU）

> 范围：`crates/yekitrim-render-core`/** ｜ 上游：`crates/yekitrim-polish`（`Event` / `Segment` / `CameraStyle` 就是它的字段类型）｜ 验证：`cargo check -p yekitrim-render-core`

## 职责

`polish.toml` 的**类型真源** + 时间线数学：`types.rs`（`Event` / `Segment` / `CameraStyle` / `Point` …，
被 `yekitrim-polish` 直接 `pub use` 成自己的字段类型）、`legacy.rs`（老工程 `duration` → `end` 的读时升级）、
`easing.rs`（缓动）。旧 `timeline.rs` 已在 2026-12-25 Dev 线 S3 删除，不要再把新的 CPU 参考求值器加回来。
本 crate **不认识业务**：不读 `polish.toml`、不做 LLM、不碰网络，**也不含任何 GPU 代码**。

> ⚠️ **这里曾经有一整套 wgpu 合成管线**（`draw` / `effects` / `render` / `composite` / `sprite` / `gpu` /
> `shaders` / `gif`，由 `wgpu` feature 门控）、一个浏览器真渲染预览 `yekitrim-wasm`（独立 target）、
> 以及桌面 `yekitrim-polish/src/render/native/` 的 `WgpuBackend`。**整条已删除**（用户拍板：
> GPU 出片与本仓无关，那侧交给独立的 **Dhampir 底座**，见根卡「本仓不再自带任何 GPU 渲染」）。
> 依赖也一并收干净（`wgpu` / `bytemuck` / `swash` / `image` / `futures` 都没了，只剩 `serde` /
> `serde_json`）。**别再往这里加回任何 GPU 管线、feature 或可选依赖。**

## 入口

- `types.rs`：
  - `CameraStyle::factor` —— **运镜倍率只有这一张表**（三档 `1.3 / 1.5 / 0.55`）：模板 canvas、
    模板 GSAP、`webui/src/polish/engine.js` 三处都走它。改倍率改这里。
  - `Event`（`Sticker` / `Camera` / `Sfx` / `Overlay` + 九种瞬时特效）、`Segment`、`Point`；
    事件字段是 `time` + `end`（**没有 `duration`**）；`manual` / `cut` 这些标记的语义见 `polish` 各卡。
    ⚠️ **贴纸的读写只有这一组入口**（两个载体字段不同名，散写必漏）：读
    `is_sticker()` / `sticker_keyword()` / `sticker_tag()` / `sticker_name()` / `sticker_source()` /
    `sticker_time()` / `sticker_span()`，写 `set_sticker_resolved()` / **`set_sticker_keyword()`** /
    `set_sticker_position()`。`keyword` 是**许愿词**、`source`+`name` 是**解析结果** ⇒ `process` Step 2
    解析成功后两个 setter 必须一起调（不归一化的症状：图是 ysyk 的、编辑器标签写着 emoji，
    见 `polish/src/process/AGENTS.md` 的同名条目）。
  - 安全区读取优先级 `free_rect()`（自由选框 → grid → origin）与 `grid_rect`（必须与
    `templates/index.html` 的 `liverOrigin` 对齐）。
  - `handheld_sway` 的**固定参数表**（横纵位移各两路低频正弦）：Rust ↔ JS 的一致性由
    `types.rs::handheld_sway_matches_js_reference` 的采样点钉住。
- 旧 CPU 求值器（`overlay_stops` / `get_overlay_state`）已删；覆盖层色档契约见
  `docs/plan/overlay-stops-contract.md`，当前实现是 `templates/index.html` + `engine.js`。
- `legacy.rs`：老工程字段兼容（与 `upgrade_event_times` 同一条"读时兜底"路线）。
- `easing.rs`：缓动函数。

## 边界

- ⚠️ 旧 `timeline.rs` 已删除（2026-12-25 S3）；不要再把 CPU 参考求值器加回来。
- 行为事实来源仍是 `templates/index.html` + `engine.js` + `PolishPreview.vue`；本 crate 不再承担
  CPU 参考求值，别再为它同步运镜/特效语义。
- `cargo test -p yekitrim-render-core --lib` 跑 `types.rs` / `legacy.rs` / `easing.rs` 的类型、迁移和缓动单测，
  不是成片行为的回归网（成片行为守卫在 `cargo test -p yekitrim-polish` 与 `webui/scripts/check-*.mjs`）。
- 本 crate 的依赖只有 `serde` / `serde_json`。要加依赖先问一句"这是不是业务"——
  业务属于 `yekitrim-polish`。

> 改动只允许落在本目录；跨模块改动先读对方卡，并跑两条门禁。

## 验证

```bash
cargo check -p yekitrim-render-core
cargo test -p yekitrim-render-core --lib        # types/legacy/easing 单测（不是出片行为的回归网）
```

`types.rs` 的字段改动会直接影响 `polish.toml` 的读写（**序列化格式就是文件格式**），
改完必须跑 `cargo test -p yekitrim-polish --lib project`；`easing.rs` 的改动会让 `engine.js` 与出片模板里对应的移植副本漂移 —— 改完同时跑 `node webui/scripts/check-handheld.mjs`
与 `node webui/scripts/check-overlay.mjs`。
