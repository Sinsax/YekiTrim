#!/usr/bin/env node
// 精修工作台几何断言（2026-12-26 更新：块属性回到视频左侧、预览提示合并同一行、右栏只做设置/LLM）。
//
// 守的是实机复现过的布局硬伤：
//   ① 1366×768 编辑态：.props-host 在视频 .preview-stage 左侧且同一排（宽 ≈232px，不被挤没），
//      时间轴在预览卡下方；右栏 position:sticky 且只放「画面与轨道 / LLM 预设」，不含 #polish-props-dock。
//   ② 预览状态栏 .dhampir-bar 单行显示：WebGPU 不可用时「近似预览 · …」与「DOM 近似 · …」
//      在同一行（top 差 < 3px），控制条下方不再另挂第二条 .overlay-leg-note。
//   ③ 点时间轴轨道块后，左侧 #polish-props-dock 里出选中表单（非空态、宽 >200），且仍在视频左侧。
//   ④ 封面 / 导出 / 未选片段：右侧设置栏隐藏；封面主列宽 ≥1000px；实验「文档层」页签默认不出现。
//   ⑤ 1024×768：右侧设置栏抽屉默认收起；左侧块属性仍内联可见；点块不弹抽屉，
//      点顶栏「画面 / LLM」按钮才打开抽屉（可关闭），全程不遮 .crumbs。
//   ⑥ 全程 0 未捕获异常 / 0 console error。
//
// 用法：node webui/scripts/check-polish-geometry.mjs
// 环境变量：VT_BASE（默认 http://127.0.0.1:26320）、DHAMPIR_CHROME（浏览器路径）。
// --self-test：额外验证「把属性列排到视频右侧」「把状态栏折成多行」探针会判失败（判据非空转）。
// 缺 Chrome / 服务 / 已初始化片段 → SKIP（exit 0，不算通过）。

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const BASE = process.env.VT_BASE || 'http://127.0.0.1:26320'
const SELF_TEST = process.argv.includes('--self-test')
const PORT = 9402
const CHROME_CANDIDATES = [
  process.env.DHAMPIR_CHROME || '',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const problems = []

const chromePath = CHROME_CANDIDATES.find((p) => existsSync(p))
if (!chromePath) {
  console.log('· SKIP：没找到 Chrome（想跑就设 DHAMPIR_CHROME=<chrome 路径>）')
  process.exit(0)
}

let target = null
try {
  const projects = (await fetch(BASE + '/api/projects').then((r) => r.json())).projects || []
  for (const p of projects) {
    const cl = await fetch(BASE + '/api/project-data/clips?project=' + p.id).then((r) => r.json())
    const list = Array.isArray(cl) ? cl : (cl.clips || [])
    const pol = await fetch(BASE + '/api/project-data/polish?project=' + p.id).then((r) => r.json()).catch(() => [])
    const pm = {}
    ;(Array.isArray(pol) ? pol : []).forEach((x) => { pm[x.dir] = x })
    const ready = list.filter((c) => pm[c.dir]?.polish_ready).map((c) => c.name)
    if (ready[0]) { target = { pid: p.id, clip: ready[0] }; break }
    if (list.length && !target) target = { pid: p.id, clip: list[0].name }
  }
} catch (e) {
  console.log('· SKIP：' + BASE + ' 上没有在跑的服务（' + (e.message || e) + '）')
  process.exit(0)
}
if (!target) {
  console.log('· SKIP：没有带片段的工程可测精修页')
  process.exit(0)
}

const profile = mkdtempSync(join(tmpdir(), 'cdp-polish-geom-'))
const chrome = spawn(chromePath, [
  '--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
  '--no-first-run', '--no-sandbox', '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' })

let page
for (let i = 0; i < 80; i++) {
  try {
    const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json()
    page = list.find((t) => t.type === 'page')
    if (page) break
  } catch { /* 还没起来 */ }
  await sleep(250)
}
if (!page) { console.error('✗ Chrome 起来了但拿不到调试目标'); process.exit(2) }

const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => { ws.onopen = r })
let id = 0
const pending = new Map()
const exceptions = []
const consoleErrors = []
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return }
  if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails
    exceptions.push((d.exception?.description || d.text || '').split('\n').slice(0, 3).join(' | ').slice(0, 400))
  }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
    consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ').slice(0, 300))
  }
}
const send = (method, params = {}) => new Promise((r) => {
  const i = ++id
  pending.set(i, r)
  ws.send(JSON.stringify({ id: i, method, params }))
})
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value
async function waitFor(expr, ms = 20000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(250) }
  return false
}

await send('Runtime.enable')
await send('Page.enable')

async function goto(hashPath, w, h) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  // 先离开到 about:blank 再进目标 URL：触发真实 document 全新加载（query 不能放在 # 前，会被 hash 路由判成 /）。
  await send('Page.navigate', { url: 'about:blank' })
  await sleep(250)
  await send('Page.navigate', { url: BASE + '/#/' + hashPath })
  await sleep(3500)
}

// 左属性列 / 视频舞台 / 时间轴 / 右栏几何快照
const LAYOUT_M = `(() => {
  const ph = document.querySelector('.editor-preview-card .props-host');
  const ps = document.querySelector('.editor-preview-card .preview-stage .stage');
  const pcard = document.querySelector('.editor-preview-card');
  const tl = document.querySelector('.editor-host .tl-card');
  const aside = document.querySelector('.polish-aside');
  const col = document.querySelector('.polish-stage-col');
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
  return {
    propsHost: r(ph), videoStage: r(ps), previewCard: r(pcard), tl: r(tl), col: r(col),
    propsInAside: !!(aside && aside.querySelector('#polish-props-dock')),
    asidePos: aside ? getComputedStyle(aside).position : '',
    asideVisible: aside ? getComputedStyle(aside).display !== 'none' && aside.getBoundingClientRect().height > 0 : false,
    asideRole: aside ? aside.getAttribute('role') : '',
    docLayerTabs: !!document.querySelector('.tl-view-tabs'),
  };
})()`

const propsLeftOk = (m) => m && m.propsHost && m.videoStage
  && m.propsHost.w >= 220
  && m.propsHost.right <= m.videoStage.x + 1
  && Math.abs(m.propsHost.y - m.videoStage.y) < 4

// ── ① 1366×768：左块属性 + 右视频同排，右栏 sticky 只做设置 ──
await goto('p/' + target.pid + '/polish/' + encodeURIComponent(target.clip), 1366, 768)
const editReady = await waitFor("!!document.querySelector('.editor-host .tl-card') && !!document.querySelector('#polish-props-dock .props-panel')", 25000)
if (!editReady) {
  console.log('· SKIP：该片段时间轴/属性面板未就绪（clip=' + target.clip + '，可能未初始化精修）')
  chrome.kill(); ws.close()
  process.exit(0)
}
await sleep(1200)
const topM = await ev(LAYOUT_M)
console.log('1366 顶屏布局:', JSON.stringify(topM))
if (!(topM.col && topM.col.w >= 600)) problems.push('1366 精修舞台列宽 = ' + (topM.col && topM.col.w) + '（要求 ≥600）')
if (!propsLeftOk(topM)) problems.push('块属性不在视频左侧同排（或宽度不足）：' + JSON.stringify({ ph: topM.propsHost, vs: topM.videoStage }))
if (!topM.previewCard || !topM.tl || topM.tl.y < topM.previewCard.bottom - 2) problems.push('时间轴不在预览卡下方：' + JSON.stringify({ pc: topM.previewCard, tl: topM.tl }))
if (topM.asidePos !== 'sticky') problems.push('1366 右设置栏 position=' + topM.asidePos + '（要求 sticky）')
if (topM.propsInAside) problems.push('块属性仍放在右侧设置栏里（应在视频左侧）')
if (topM.docLayerTabs) problems.push('默认界面出现了实验「文档层」页签')

// ── ② 预览状态提示合并同一行（.dhampir-bar 内、无控制条下方的第二条）──
const barProbe = `(() => {
  const bar = document.querySelector('.dhampir-bar');
  if (!bar) return null;
  const msgs = Array.from(bar.querySelectorAll('.db-msg')).map(el => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), text: el.textContent.trim().slice(0, 40) }; });
  const outside = Array.from(document.querySelectorAll('.overlay-leg-note')).filter(el => !el.closest('.dhampir-bar'));
  const truncated = Array.from(bar.querySelectorAll('.db-msg')).filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent.trim().slice(0, 30));
  const tops = msgs.map(m => m.top);
  return { barH: Math.round(bar.getBoundingClientRect().height), barW: Math.round(bar.getBoundingClientRect().width), nMsgs: msgs.length, topSpread: tops.length ? Math.max(...tops) - Math.min(...tops) : 0, outsideCount: outside.length, truncated, msgs };
})()`
const statusBarOk = (b) => !!b && b.barH <= 30 && b.outsideCount === 0 && b.topSpread < 3 && (!b.truncated || b.truncated.length === 0)
await waitFor("!!document.querySelector('.dhampir-bar')", 10000)
const barM = await ev(barProbe)
console.log('预览状态行:', JSON.stringify(barM))
if (!statusBarOk(barM)) problems.push('预览近似提示未合并到同一行（或被省略号截断）：' + JSON.stringify(barM))
const ctlM = await ev(`(() => {
  const c = document.querySelector('.editor-preview-card .preview-controls');
  const card = document.querySelector('.editor-preview-card');
  if (!c || !card) return null;
  const cr = c.getBoundingClientRect(), kr = card.getBoundingClientRect();
  const fsBtn = Array.from(c.querySelectorAll('.mini-btn')).pop()?.getBoundingClientRect();
  return { h: Math.round(cr.height), overflowX: c.scrollWidth > c.clientWidth + 1, fsRight: fsBtn ? Math.round(fsBtn.right) : 0, cardRight: Math.round(kr.right) };
})()`)
console.log('预览控制条:', JSON.stringify(ctlM))
if (!ctlM || ctlM.h > 42 || ctlM.overflowX || ctlM.fsRight > ctlM.cardRight - 10) problems.push('预览播放控制条折行或溢出：' + JSON.stringify(ctlM))

if (SELF_TEST) {
  const st1 = await ev(`(() => {
    const bar = document.querySelector('.dhampir-bar');
    bar.style.flexDirection = 'column';
    bar.style.alignItems = 'flex-start';
    const b = { barH: Math.round(bar.getBoundingClientRect().height), outsideCount: 0, topSpread: 0, truncated: [], nMsgs: bar.querySelectorAll('.db-msg').length };
    bar.style.flexDirection = ''; bar.style.alignItems = '';
    return b;
  })()`)
  const caughtBar = !statusBarOk(st1)
  console.log((caughtBar ? '  ok   ' : '  FAIL ') + '[自证] 状态行改成纵向堆叠后单行探针判红', JSON.stringify(st1))
  if (!caughtBar) problems.push('预览单行探针空转（flexDirection=column 未判红）')

  const st2 = await ev(`(() => {
    const ph = document.querySelector('.editor-preview-card .props-host');
    const st = document.querySelector('.editor-preview-card .preview-stage .stage');
    ph.style.gridColumn = '2'; st.style.gridColumn = '1';
    const probe = ${LAYOUT_M};
    ph.style.gridColumn = ''; st.style.gridColumn = '';
    return probe;
  })()`)
  const caughtSide = !propsLeftOk(st2)
  console.log((caughtSide ? '  ok   ' : '  FAIL ') + '[自证] 属性列排到视频右侧后位置探针判红', JSON.stringify({ ph: st2.propsHost, vs: st2.videoStage }))
  if (!caughtSide) problems.push('左属性位置探针空转（order:2 排到右侧仍判通过）')
}

// ── ③ 点时间轴块（pointerdown）→ 左侧属性面板出选中表单，且仍在视频左侧 ──
const clicked = await ev(`(() => {
  const blk = document.querySelector('.tl-card .lane-track:not(.edl-track):not(.ruler-track) .block');
  if (!blk) return false;
  blk.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
  return true;
})()`)
await sleep(700)
const selM = await ev(`(() => {
  const p = document.querySelector('#polish-props-dock .props-panel');
  const ps = document.querySelector('.editor-preview-card .preview-stage .stage');
  const pr = p ? p.getBoundingClientRect() : null;
  const vr = ps ? ps.getBoundingClientRect() : null;
  return {
    hasPanel: !!p,
    hasEmpty: !!document.querySelector('#polish-props-dock .props-empty'),
    panelW: pr ? Math.round(pr.width) : 0,
    inputs: p ? p.querySelectorAll('input, select').length : 0,
    leftOfVideo: pr && vr ? pr.right <= vr.left + 1 : false,
  };
})()`)
console.log('选块后左侧属性面板:', JSON.stringify({ clicked, ...selM }))
if (!clicked || !selM.hasPanel || selM.hasEmpty || !(selM.panelW > 200) || !selM.inputs || !selM.leftOfVideo) {
  problems.push('点击时间轴块后视频左侧未显示选中块表单：' + JSON.stringify({ clicked, ...selM }))
}

// ── ④ 封面 / 导出 / 未选片段空态 ──
await goto('p/' + target.pid + '/polish/' + encodeURIComponent(target.clip) + '/cover', 1440, 900)
await sleep(1500)
const covM = await ev(`(() => {
  const a = document.querySelector('.polish-aside');
  const asideVisible = a ? getComputedStyle(a).display !== 'none' && a.getBoundingClientRect().height > 0 : false;
  const eh = document.querySelector('.editor-host');
  const editorVisible = eh ? getComputedStyle(eh).display !== 'none' : false;
  const cov = document.querySelector('.polish-stage-col')?.getBoundingClientRect();
  return { asideVisible, editorVisible, colW: cov ? Math.round(cov.width) : 0 };
})()`)
console.log('封面模式:', JSON.stringify(covM))
if (covM.asideVisible || covM.editorVisible) problems.push('封面模式下仍显示编辑舞台或右侧设置栏')
if (!(covM.colW >= 1000)) problems.push('封面模式主列宽 = ' + covM.colW + '（1440 下要求 ≥1000）')

await goto('p/' + target.pid + '/polish/' + encodeURIComponent(target.clip) + '/export', 1440, 900)
await sleep(1200)
const expM = await ev(`(() => {
  const a = document.querySelector('.polish-aside');
  return { asideVisible: a ? getComputedStyle(a).display !== 'none' && a.getBoundingClientRect().height > 0 : false };
})()`)
if (expM.asideVisible) problems.push('导出模式下仍显示右侧设置栏')

await goto('p/' + target.pid + '/polish', 1440, 900)
const noneM = await ev(`(() => {
  const a = document.querySelector('.polish-aside');
  return {
    asideVisible: a ? getComputedStyle(a).display !== 'none' && a.getBoundingClientRect().height > 0 : false,
    hasStrip: !!document.querySelector('.polish-rail-wrap .clip-row'),
  };
})()`)
console.log('未选片段空态:', JSON.stringify(noneM))
if (noneM.asideVisible) problems.push('未选片段空态仍显示右侧设置栏')
if (!noneM.hasStrip) problems.push('未选片段空态顶部没有横向片段条可点')

// ── ⑤ 窄屏 1024×768：块属性仍在视频左侧内联；右设置抽屉手动开合 ──
await goto('p/' + target.pid + '/polish/' + encodeURIComponent(target.clip), 1024, 768)
await waitFor("!!document.querySelector('.tl-card .lane-track:not(.edl-track):not(.ruler-track) .block')", 20000)
await sleep(1200)
const pre1024 = await ev(LAYOUT_M)
console.log('1024 初始:', JSON.stringify({ propsHost: pre1024.propsHost, videoStage: pre1024.videoStage, asideVisible: pre1024.asideVisible, asideRole: pre1024.asideRole }))
if (pre1024.asideVisible) problems.push('1024 右侧设置抽屉应默认收起，实测可见')
if (!propsLeftOk(pre1024)) problems.push('1024 左侧块属性未内联在视频左侧：' + JSON.stringify(pre1024))

await ev(`(() => {
  const blk = document.querySelector('.tl-card .lane-track:not(.edl-track):not(.ruler-track) .block');
  if (blk) blk.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
  return true;
})()`)
await sleep(600)
const afterClick1024 = await ev(LAYOUT_M)
if (afterClick1024.asideVisible) problems.push('1024 点块不应再弹出右侧设置抽屉（块属性已在左侧）')
if (!propsLeftOk(afterClick1024)) problems.push('1024 点块后左侧属性位置异常：' + JSON.stringify(afterClick1024.propsHost))

const openedDrawer = await ev(`(() => {
  const btn = Array.from(document.querySelectorAll('.polish-bar-right button')).find(b => b.textContent.trim() === '画面 / LLM');
  if (!btn) return false;
  btn.click();
  return true;
})()`)
await sleep(600)
const drawerOpenM = await ev(`(() => {
  const a = document.querySelector('#polish-aside-panel');
  const b = a ? a.getBoundingClientRect() : null;
  const tabs = a ? Array.from(a.querySelectorAll('.ss-tabs button')).map(x => x.textContent.trim()) : [];
  return { exists: !!a, visible: a ? getComputedStyle(a).display !== 'none' && b.height > 0 : false, y: b ? Math.round(b.y) : 0, tabs };
})()`)
console.log('1024 手动点开设置抽屉:', JSON.stringify({ openedDrawer, ...drawerOpenM }))
if (!openedDrawer || !drawerOpenM.visible || drawerOpenM.y < 56 || !drawerOpenM.tabs.includes('画面尺寸')) {
  problems.push('1024 点「画面 / LLM」后设置抽屉未正确打开（或遮住面包屑）：' + JSON.stringify(drawerOpenM))
}
await ev("document.querySelector('#polish-aside-panel .stage-collapse')?.click()")
await sleep(500)
const drawerClosed = await ev("getComputedStyle(document.querySelector('#polish-aside-panel')).display === 'none'")
if (!drawerClosed) problems.push('1024 设置抽屉点关闭按钮后未收起')

for (const e of exceptions.slice(0, 5)) problems.push('未捕获异常：' + e)
for (const e of consoleErrors.slice(0, 5)) problems.push('控制台 error：' + e)

try {
  mkdirSync(join(ROOT, '.workbuddy'), { recursive: true })
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(ROOT, '.workbuddy', 'check-polish-geometry.png'), Buffer.from(shot.result.data, 'base64'))
} catch {}

if (problems.length > 0) {
  console.error('✗ 精修工作台几何断言失败（' + problems.length + ' 条）：')
  for (const p of problems) console.error('  - ' + p)
  process.exitCode = 1
} else {
  console.log('✓ 精修工作台几何断言全过：块属性在视频左侧 / 近似提示同一行 / 封面与空态无干扰 / 窄屏左属性内联且设置抽屉手动开合')
}
chrome.kill()
ws.close()
await sleep(300)
process.exit(process.exitCode || 0)
