# 覆盖层色档契约（overlay_stops）

> 来源：`crates/yekitrim-render-core/src/timeline.rs` 的 `overlay_stops` 文档注释。
> 该旧 CPU 求值器已在 Dev 线 S3 删除（2026-12-25）；本文件只保留仍然有效的覆盖层语义契约。

## 有效色档规则

`overlay_type == "gradient"` 的有效色档：

- `colors` 清理空白后 ≥2 档：原样使用（过滤空串）；
- 只剩一档或只有 `color`：按「该色 → 同色零透明」补第二档；
- 没有任何可用颜色：返回 `None`（不画）。
- **返回的色档保证 ≥2 档且无空串**：canvas 按 `addColorStop(i / (n - 1))` 铺档，`n == 1` 会 `0/0 = NaN` 抛 `IndexSizeError`；空串会抛 `SyntaxError`，打断整个 chunk 渲染。
- 兜底第二档必须是同色零透明，不能用 CSS 的 `transparent`：canvas 在非预乘空间插值，写 `transparent` 会让预览与成片观感不一致。

## 相关语义

- `fade_in` / `fade_out` 是整窗线性斜坡，不叠 0.4s 进出包络，分支必须排在包络之前。
- `hue` 档的缺省窗口是 `HUE_WINDOW_SECS = 0.95` 秒（现位于 `yekitrim-render-core/src/types.rs`）；读时迁移把 `end` 归一化成 `time + 0.95`。

## 实现位置

现役 JS 实现：

- `crates/yekitrim-polish/templates/index.html`（出片模板；`overlayStops`）
- `webui/src/polish/engine.js`（DOM 预览；`overlayStops`）
- `webui/src/components/PolishPreview.vue` 经 `engine.js` 消费

对拍：`node webui/scripts/check-overlay.mjs`。
