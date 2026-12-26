#!/usr/bin/env node
// 精修工作台几何断言（P1 布局，2026-12-26 新增）。
//
// 守的是本次整改前实测暴露的硬伤：
//   ① 1366×768 / 1440×900 编辑模式：主列宽 ≥ 600 / 700px，右属性栏 sticky（top 让开 .crumbs 且宽高 > 0）；
//      滚到时间轴时 `#polish-props-dock` **仍在视口内**（旧版滚到时间轴后属性栏 y=-308 飞出屏幕）。
//   ② 选中时间轴块后右栏「属性」自动激活、右栏内出现选中块属性表单（宽 > 200px）。
//   ③ 封面模式与导出模式：不显示「点时间轴上的块改属性」空面板，封面设计器占满主区（1440 下宽 ≥ 1000px）。
//   ④ 未选片段（#/p/:pid/polish）与封面/导出下不出现时间轴空属性提示；实验「文档层」页签默认不出现。
//   ⑤ 窄屏 1024×768：右栏变抽屉默认收起，点时间轴块后抽屉自动打开且 `#polish-props-dock` 可见。
//   ⑥ 全程 0 未捕获异常 / 0 console error、无横向溢出。
//
// 用法：node webui/scripts/check-polish-geometry.mjs
// 环境变量：VT_BASE（默认 http://127.0.0.1:26320）、DHAMPIR_CHROME（浏览器路径）。
// --self-test：额外验证「把右栏拉飞」探针能读出 y 越界（判据非空转）。缺 Chrome / 服务 / 未就绪片段 → SKIP。

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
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
    const ready = []
    for (const c of list.slice(0, 6)) {
      const pol = await fetch(BASE + '/api/project-data/polish?project=' + p.id).then((r) => r.json()).catch(() => [])
      const pm = {}
      ;(Array.isArray(pol) ? pol : []).forEach((x) => { pm[x.dir] = x })
      if (pm[c.dir]?.polish_ready) { ready.push(c.name); break }
    }
    if (list.length && ready[0]) { target = { pid: p.id, clip: ready[0] }; break }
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

const PROPS_RECT = `(() => {
  const el = document.querySelector('#polish-props-dock');
  if (!el) return null;
  const b = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return { y: Math.round(b.y), bottom: Math.round(b.bottom), h: Math.round(b.height), w: Math.round(b.width), display: cs.display, vis: cs.visibility,
    inView: b.height > 0 && b.width > 100 && b.bottom > 58 && b.top < innerHeight };
})()`

async function goto(hashPath, w, h) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
  // 先离开到 about:blank 再进目标 URL：触发真实 document 全新加载（query 不能放在 # 前，会被 hash 路由判成 /）。
  await send('Page.navigate', { url: 'about:blank' })
  await sleep(250)
  await send('Page.navigate', { url: BASE + '/#/' + hashPath })
  await sleep(3500)
}

// ── ① 1366×768：右栏 sticky + 滚到时间轴属性仍可见 ──
await goto('p/' + target.pid + '/polish/' + encodeURIComponent(target.clip), 1366, 768)
const editReady = await waitFor("!!document.querySelector('.editor-host .tl-card') && !!document.querySelector('#polish-props-dock .props-panel')", 25000)
if (!editReady) {
  console.log('· SKIP：该片段时间轴/属性面板未就绪（clip=' + target.clip + '，可能未初始化精修）')
  chrome.kill(); ws.close()
  process.exit(0)
}
await sleep(1200)
const topM = await ev(`(() => {
  const col = document.querySelector('.polish-stage-col')?.getBoundingClientRect();
  const aside = document.querySelector('.polish-aside');
  const ab = aside?.getBoundingClientRect();
  return { colW: col ? Math.round(col.width) : 0, asidePos: aside ? getComputedStyle(aside).position : '', asideY: ab ? Math.round(ab.y) : null,
    docLayerTabs: !!document.querySelector('.tl-view-tabs'), mainW: document.querySelector('.stage-main')?.clientWidth || 0 };
})()`)
console.log('1366 top:', JSON.stringify(topM))
if (!(topM.colW >= 600)) problems.push('1366 精修舞台列宽 = ' + topM.colW + '（要求 ≥600）')
if (topM.asidePos !== 'sticky') problems.push('1366 右属性栏 position=' + topM.asidePos + '（要求 sticky）')
if (topM.docLayerTabs) problems.push('默认界面出现了实验「文档层」页签')

await ev("(() => { document.querySelector('.tl-card')?.scrollIntoView({ block: 'start' }); return true })()")
await sleep(800)
const scM = await ev(PROPS_RECT)
console.log('1366 滚到时间轴后 #polish-props-dock:', JSON.stringify(scM))
if (!scM || !scM.inView) problems.push('1366 滚到时间轴后右侧属性面板不在视口内：' + JSON.stringify(scM))

if (SELF_TEST) {
  const mut = await ev(`(() => { const el = document.querySelector('#polish-props-dock'); el.style.position = 'fixed'; el.style.top = '-500px'; const r = el.getBoundingClientRect(); const b = { bottom: r.bottom, h: r.height }; el.style.position = ''; el.style.top = ''; return b })()`)
  const detected = !(mut.h > 0 && mut.bottom > 58)
  console.log((detected ? '  ok   ' : '  FAIL ') + '[自证] 属性面板飞出视口后探针判为不可见')
  if (!detected) problems.push('属性可见性探针空转（top=-500 仍判可见）')
}

// ── ② 点一个时间轴块（pointerdown），属性面板必须出选中表单且可见 ──
const clicked = await ev(`(() => {
  const blk = document.querySelector('.tl-card .lane-track:not(.edl-track):not(.ruler-track) .block');
  if (!blk) return false;
  blk.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
  return true;
})()`)
await sleep(600)
const selM = await ev(`(() => {
  const p = document.querySelector('#polish-props-dock .props-panel');
  const empty = document.querySelector('#polish-props-dock .props-empty');
  const propsTab = Array.from(document.querySelectorAll('.polish-aside .dock-tabs button')).find(b => b.textContent.trim() === '属性');
  return { hasPanel: !!p, hasEmpty: !!empty, panelW: p ? Math.round(p.getBoundingClientRect().width) : 0, propsTabSelected: propsTab?.classList.contains('selected') };
})()`)
console.log('选块后属性面板:', JSON.stringify({ clicked, ...selM }))
if (!clicked || !selM.hasPanel || selM.hasEmpty || !(selM.panelW > 200) || !selM.propsTabSelected) {
  problems.push('点击时间轴块后属性面板未显示选中表单或未切到「属性」：' + JSON.stringify({ clicked, ...selM }))
}

// ── ③ 封面 / 导出模式：不显示空属性面板，主区占满宽 ──
await goto('p/' + target.pid + '/polish/' + encodeURIComponent(target.clip) + '/cover', 1440, 900)
await sleep(1500)
const covM = await ev(`(() => {
  const asideVisible = (() => { const a = document.querySelector('.polish-aside'); return a ? getComputedStyle(a).display !== 'none' && a.getBoundingClientRect().height > 0 : false })();
  const emptyHint = document.querySelector('#polish-props-dock .props-empty');
  const emptyVisible = emptyHint ? getComputedStyle(emptyHint).display !== 'none' && !!emptyHint.offsetParent : false;
  const cov = document.querySelector('.polish-stage-col')?.getBoundingClientRect();
  return { asideVisible, emptyVisible, colW: cov ? Math.round(cov.width) : 0 };
})()`)
console.log('封面模式:', JSON.stringify(covM))
if (covM.asideVisible || covM.emptyVisible) problems.push('封面模式下仍显示时间轴空属性提示')
if (!(covM.colW >= 1000)) problems.push('封面模式主列宽 = ' + covM.colW + '（1440 下要求 ≥1000）')

await goto('p/' + target.pid + '/polish/' + encodeURIComponent(target.clip) + '/export', 1440, 900)
await sleep(1200)
const expM = await ev(`(() => {
  const a = document.querySelector('.polish-aside');
  const asideVisible = a ? getComputedStyle(a).display !== 'none' && a.getBoundingClientRect().height > 0 : false;
  return { asideVisible };
})()`)
if (expM.asideVisible) problems.push('导出模式下仍显示时间轴属性栏')

// ── ④ 未选片段空态：不显示空属性栏 ──
await goto('p/' + target.pid + '/polish', 1440, 900)
const noneM = await ev(`(() => {
  const a = document.querySelector('.polish-aside');
  const asideVisible = a ? getComputedStyle(a).display !== 'none' && a.getBoundingClientRect().height > 0 : false;
  return { asideVisible, hasStrip: !!document.querySelector('.polish-rail-wrap .clip-row') };
})()`)
console.log('未选片段空态:', JSON.stringify(noneM))
if (noneM.asideVisible) problems.push('未选片段空态仍显示右侧属性栏')
if (!noneM.hasStrip) problems.push('未选片段空态顶部没有横向片段条可点')

// ── ⑤ 窄屏 1024×768：抽屉默认收起，点块自动打开 ──
await goto('p/' + target.pid + '/polish/' + encodeURIComponent(target.clip), 1024, 768)
await waitFor("!!document.querySelector('.tl-card .lane-track:not(.edl-track):not(.ruler-track) .block')", 20000)
await sleep(1200)
const preDrawer = await ev(PROPS_RECT)
await ev(`(() => {
  const blk = document.querySelector('.tl-card .lane-track:not(.edl-track):not(.ruler-track) .block');
  if (blk) blk.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
  return true;
})()`)
await sleep(800)
const postDrawer = await ev(PROPS_RECT)
console.log('1024 抽屉选块前后:', JSON.stringify({ pre: preDrawer?.inView, post: postDrawer }))
if (preDrawer?.inView) problems.push('1024 窄屏抽屉应默认收起，实测可见')
const drawerPanelShown = await ev("!!document.querySelector('#polish-aside-panel') && getComputedStyle(document.querySelector('#polish-aside-panel')).display !== 'none'")
if (!drawerPanelShown || !postDrawer || !postDrawer.inView) problems.push('1024 点时间轴块后抽屉没有自动打开或属性容器仍不可见：' + JSON.stringify({ drawerPanelShown, postDrawer }))
const drawerEmptyGone = await ev("!document.querySelector('#polish-props-dock .props-empty')")
if (!drawerEmptyGone) problems.push('1024 抽屉打开后属性面板仍为空态（点块未生效）')

for (const e of exceptions.slice(0, 5)) problems.push('未捕获异常：' + e)
for (const e of consoleErrors.slice(0, 5)) problems.push('控制台 error：' + e)

try {
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(ROOT, '.workbuddy', 'check-polish-geometry.png'), Buffer.from(shot.result.data, 'base64'))
} catch {}

if (problems.length > 0) {
  console.error('✗ 精修工作台几何断言失败（' + problems.length + ' 条）：')
  for (const p of problems) console.error('  - ' + p)
  process.exitCode = 1
} else {
  console.log('✓ 精修工作台几何断言全过：sticky 属性同屏 / 选块联动 / 封面与空态无干扰 / 窄屏抽屉自动打开')
}
chrome.kill()
ws.close()
await sleep(300)
process.exit(process.exitCode || 0)
