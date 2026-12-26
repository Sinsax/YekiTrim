// canvas.js — 输出画布参数的**唯一来源**（WebUI 侧）。
// Rust 侧的 SSOT 是 `_canvas` 契约（ProjectFile::canvas_contract / resolve_stage）：
// 横屏 1920×1080 为基准，竖屏 1080×1920；k = W/1920、kh = H/1080。
// 横屏画布 k=kh=1 —— 所有几何逐像素不变（零回归）。
// 引擎（engine.js）与预览（PolishPreview.vue）一律从这里取 {W,H,k,kh}，
// 与 templates/index.html 顶部的 CW/CH/CK/CKH 同一套换算，改一处必须同步另一处。

export const BASE_W = 1920
export const BASE_H = 1080

/**
 * 从 `_canvas` 契约（或整个 config）解析画布参数。
 * @param {object|null} canvasCfg config._canvas（也可直接传整个 config，内部自动取 _canvas）
 * @returns {{W:number,H:number,k:number,kh:number}}
 */
export function canvasOf(canvasCfg) {
  const c = canvasCfg && canvasCfg._canvas ? canvasCfg._canvas : canvasCfg || {}
  const W = Number(c.width) > 0 ? Number(c.width) : BASE_W
  const H = Number(c.height) > 0 ? Number(c.height) : BASE_H
  return { W, H, k: W / BASE_W, kh: H / BASE_H }
}

/**
 * 贴纸缩放倍率 = 短边/1080（与 placement.rs Frame::sticker_scale 一致）。
 * 横竖画布短边都是 1080 ⇒ 恒为 1，贴纸不随画布缩放而缩水
 * （字幕/弹幕字号同样不缩放，见 polish-vertical-canvas.md 决策表第 8 条）。
 */
export function stickerScale(cv) { return Math.min(cv.W, cv.H) / BASE_H }

/** 贴纸盒子边长（280 的短边缩放，与 placement.rs Frame::sticker_size 一致） */
export function stickerSize(cv) { return 280 * stickerScale(cv) }

/** 贴纸安全边距（32 的短边缩放，与 placement.rs Frame::margin 一致） */
export function stickerMargin(cv) { return 32 * stickerScale(cv) }

/** 贴纸上浮量（18 的短边缩放，与 placement.rs Frame::float_up 一致） */
export function stickerFloatUp(cv) { return 18 * stickerScale(cv) }

/**
 * 画面构成的等比缩放 = 转译器/模板里的 `FIT`（`SR.w / srcW`，含 `[stage]` 的 padding 与 scale）。
 *
 * ⚠️ Dhampir 主层 `transform.scale` = **camera zoom × FIT**（`cameraOffset`: `scale = zoom * FIT`）。
 * 而 DOM 的 `<video>` 已经由 `object-fit` 适配过一次 ⇒ 把底座 scale 当 CSS `scale()` 用之前
 * 必须先除掉 FIT（只除 stage 那份，不除 zoom）。不除的症状：720p 代理 → 1080p 画布 FIT=1.5
 * ⇒ DOM 预览恒定放大 1.5×（4:3 素材进 16:9 是 4.5×）。
 *
 * 与 `ProjectFile::stage_draw_rect` / 模板 `stageDrawRect` 逐式同义：
 * padding 定布局盒 → axis 定画面大小 → 绕盒心乘 scale。源尺寸缺失 / axis 认不出 ⇒ 1（旧行为）。
 *
 * @param {object} config 整个 preview config（读 `_canvas.src` / `_canvas.stage`）
 * @param {{W:number,H:number}} cv
 */
export function stageFitFactor(config, cv) {
  const c = config && config._canvas ? config._canvas : config || {}
  const st = c.stage || {}
  const src = c.src || {}
  const bw = Number(src.width) || 0
  const bh = Number(src.height) || 0
  const cw = Number(cv && cv.W) || 0
  const ch = Number(cv && cv.H) || 0
  if (!(bw > 0) || !(bh > 0) || !(cw > 0) || !(ch > 0)) return 1
  let pad = Number(st.padding) || 0
  const cap = Math.min(cw, ch) / 2 - 1
  if (pad > cap) pad = cap > 0 ? cap : 0
  const bwid = cw - pad * 2
  const bhgt = ch - pad * 2
  const axis = st.axis || 'fill'
  let w
  if (axis === 'x') {
    w = (bw * bhgt) / bh
    if (w > bwid) w = bwid
  } else if (axis === 'y') {
    w = bwid
    if ((bh * w) / bw > bhgt) w = (bw * bhgt) / bh
  } else {
    w = bw * Math.max(bwid / bw, bhgt / bh)
  }
  w *= Number(st.scale) || 1
  return w / bw
}
