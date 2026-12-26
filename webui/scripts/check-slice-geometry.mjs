#!/usr/bin/env node
// 切片工作台几何断言（review H1/H2，2026-12-25）。
//
// 守什么（CDP 真量 getBoundingClientRect / computed style，不是静态 grep）：
//   ① 1440×900：`.grid.cols-3` 列数 ≥ 2（三栏壳下卡片墙不能被挤成单列）
//   ② 1440×900：rail 240 / dock 320 / taskbar 36 都 > 0；无横向溢出
//   ③ 1440×900：`.main` 滚到卡片墙中部后 `.stage-dock` 仍在视口内（sticky 生效）
//   ④ 1024×768：卡片墙列数 ≥ 2；dock 是抽屉（默认收起）且 FAB 能打开它
//   ⑤ 全程 0 未捕获异常 / 0 console error
//
// 怎么跑：node webui/scripts/check-slice-geometry.mjs
// 缺样本：没 Chrome 或 127.0.0.1:26320 没服务 → 打印 SKIP 并 exit 0（同 check-polish-page-loads）。
// 自证：--self-test 把 grid-template-columns 强制成 1 列，列数探针必须读到 1（判据非空转）。

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const BASE = process.env.VT_BASE || 'http://127.0.0.1:26320'
const SELF_TEST = process.argv.includes('--self-test')
const PORT = 9401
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

let projects
try {
  projects = (await fetch(BASE + '/api/projects').then((r) => r.json())).projects || []
} catch (e) {
  console.log('· SKIP：' + BASE + ' 上没有在跑的服务（' + (e.message || e) + '）')
  process.exit(0)
}

let pid = 0
for (const p of projects) {
  try {
    const [cl, ev] = await Promise.all([
      fetch(BASE + '/api/project-data/clips?project=' + p.id).then((r) => r.json()),
      fetch(BASE + '/api/project-data/events?project=' + p.id).then((r) => r.json()),
    ])
    const nc = Array.isArray(cl) ? cl.length : (cl.clips || []).length
    const ne = Array.isArray(ev) ? ev.length : (ev.events || []).length
    if (nc + ne > 0) { pid = p.id; break }
  } catch { /* 换下一个 */ }
}
if (!pid) {
  console.log('· SKIP：没有任何工程带事件或片段 —— 没有可打开的切片页')
  process.exit(0)
}

const profile = mkdtempSync(join(tmpdir(), 'cdp-slice-geom-'))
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
if (!page) { console.error('✗ Chrome 起来了但拿不到调试目标 —— 环境问题（不是页面问题）'); process.exit(2) }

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
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url: BASE + '/#/p/' + pid + '/slices' })
const mounted = await waitFor("!!document.querySelector('.slice-main') && !!document.querySelector('.grid.cols-3')", 30000)
await sleep(1500)

const MEASURE = `(() => {
  const grid = document.querySelector('.grid.cols-3')
  const dock = document.querySelector('.stage-dock')
  const rail = document.querySelector('.stage-rail')
  const taskbar = document.querySelector('.stage-taskbar')
  const main = document.querySelector('.slice-main')
  const scroller = document.querySelector('.main')
  const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom) } }
  const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0
  return {
    innerWidth, innerHeight,
    cols, gridCols: grid ? getComputedStyle(grid).gridTemplateColumns : '',
    grid: r(grid), dock: r(dock), rail: r(rail), taskbar: r(taskbar), main: r(main),
    dockDisplay: dock ? getComputedStyle(dock).display : '',
    dockPosition: dock ? getComputedStyle(dock).position : '',
    narrow: !!document.querySelector('.stage-wb.is-narrow'),
    fab: !!document.querySelector('.stage-dock-fab'),
    scrollTop: scroller ? Math.round(scroller.scrollTop) : -1,
    scrollHeight: scroller ? scroller.scrollHeight : -1,
    clientHeight: scroller ? scroller.clientHeight : -1,
    scrollWidth: scroller ? scroller.scrollWidth : -1,
  }
})()`

if (!mounted) problems.push('切片页没挂起来（等 30s 没等到 .slice-main + .grid.cols-3）')

const m1440 = await ev(MEASURE)
console.log('1440×900:', JSON.stringify(m1440))
if (m1440) {
  if (!(m1440.cols >= 2)) problems.push('1440 卡片墙列数 = ' + m1440.cols + '（要求 ≥2；grid=' + m1440.gridCols + '）')
  if (!(m1440.rail && m1440.rail.w >= 200)) problems.push('1440 rail 宽 ' + (m1440.rail?.w) + '（要求 ~240）')
  if (!(m1440.dock && m1440.dock.w >= 300)) problems.push('1440 dock 宽 ' + (m1440.dock?.w) + '（要求 ~320）')
  if (!(m1440.taskbar && m1440.taskbar.h === 36)) problems.push('taskbar 高 ' + (m1440.taskbar?.h) + '（要求 36）')
  if (m1440.scrollWidth > m1440.innerWidth + 1) problems.push('1440 有横向溢出：scrollWidth=' + m1440.scrollWidth + ' innerWidth=' + m1440.innerWidth)
}

// H2：滚到卡片墙中部，dock 仍要在视口里（sticky）。
const maxScroll = Math.max(0, (m1440?.scrollHeight || 0) - (m1440?.clientHeight || 0))
const targetScroll = Math.min(1500, maxScroll)
if (targetScroll >= 200) {
  await ev(`(() => { const s = document.querySelector('.main'); s.scrollTop = ${targetScroll}; return s.scrollTop })()`)
  await sleep(600)
  const mScroll = await ev(MEASURE)
  console.log('1440 滚动 ' + targetScroll + 'px 后:', JSON.stringify({ dock: mScroll?.dock, dockPosition: mScroll?.dockPosition, scrollTop: mScroll?.scrollTop }))
  if (!mScroll) problems.push('滚动后量不到几何')
  else {
    if (mScroll.dockPosition !== 'sticky') problems.push('滚动后 .stage-dock position=' + mScroll.dockPosition + '（要求 sticky）')
    if (!(mScroll.dock && mScroll.dock.y >= 0 && mScroll.dock.y < mScroll.innerHeight && mScroll.dock.bottom > 0)) {
      problems.push('滚动后 dock 不在视口内：' + JSON.stringify(mScroll.dock))
    }
  }
} else {
  console.log('· SKIP：卡片墙不够长（maxScroll=' + maxScroll + '），无法验证滚动后 dock 可见性')
}

if (SELF_TEST) {
  // 变异自证：把网格强制成 1 列，列数探针必须读到 1（否则探针空转）。
  await ev("(() => { const g = document.querySelector('.grid.cols-3'); if (g) g.style.gridTemplateColumns = '1fr'; return true })()")
  await sleep(200)
  const bad = await ev(MEASURE)
  const ok = bad && bad.cols === 1
  console.log((ok ? '  ok   ' : '  FAIL ') + '[自证] 强制 1 列后列数探针 = ' + (bad?.cols))
  if (!ok) problems.push('列数探针空转：强制 1 列后仍读到 ' + (bad?.cols))
  await ev("(() => { const g = document.querySelector('.grid.cols-3'); if (g) g.style.gridTemplateColumns = ''; return true })()")
}

// 1024×768：窄屏（≤1320）dock 抽屉默认收起、rail 自动收到 48；卡片墙仍要 ≥2 列。
await send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false })
await waitFor("!!document.querySelector('.stage-wb.is-narrow')", 5000)
await sleep(800)
await ev("(() => { const s = document.querySelector('.main'); if (s) s.scrollTop = 0; return true })()")
await sleep(300)
const m1024 = await ev(MEASURE)
console.log('1024×768:', JSON.stringify(m1024))
if (m1024) {
  if (!(m1024.cols >= 2)) problems.push('1024 卡片墙列数 = ' + m1024.cols + '（要求 ≥2；grid=' + m1024.gridCols + '）')
  if (!m1024.narrow) problems.push('1024 没进 is-narrow（断点 1320 失效）')
  if (m1024.dockDisplay !== 'none') problems.push('1024 dock 应默认收起（display none），实际 ' + m1024.dockDisplay)
  if (!m1024.fab) problems.push('1024 没有「阶段设置」FAB')
  if (m1024.scrollWidth > m1024.innerWidth + 1) problems.push('1024 有横向溢出：scrollWidth=' + m1024.scrollWidth + ' innerWidth=' + m1024.innerWidth)
}

// 1024 抽屉能打开（点 FAB）且宽度/位置合理。
const opened = await ev("(() => { const b = document.querySelector('.stage-dock-fab'); if (!b) return false; b.click(); return true })()")
if (opened) {
  await sleep(500)
  const drawer = await ev(`(() => { const d = document.querySelector('.stage-dock.is-drawer'); if (!d) return null; const b = d.getBoundingClientRect(); return { display: getComputedStyle(d).display, pos: getComputedStyle(d).position, x: Math.round(b.x), w: Math.round(b.width), h: Math.round(b.height), inBody: d.parentElement === document.body } })()`)
  console.log('1024 抽屉:', JSON.stringify(drawer))
  if (!drawer || drawer.display === 'none' || drawer.w < 200 || drawer.h < 200) problems.push('1024 抽屉没打开：' + JSON.stringify(drawer))
  if (drawer && !drawer.inBody) problems.push('1024 抽屉没 Teleport 到 body（会被 .crumbs 压住）')
}

for (const e of exceptions.slice(0, 5)) problems.push('未捕获异常：' + e)
for (const e of consoleErrors.slice(0, 5)) problems.push('控制台 error：' + e)

const shot = await send('Page.captureScreenshot', { format: 'png' })
try { writeFileSync(join(ROOT, '.workbuddy', 'check-slice-geometry.png'), Buffer.from(shot.result.data, 'base64')) } catch {}

if (problems.length > 0) {
  console.error('✗ 切片工作台几何断言失败（' + problems.length + ' 条）：')
  for (const p of problems) console.error('  - ' + p)
  process.exitCode = 1
} else {
  console.log('✓ 切片工作台几何断言全过：1440 列数≥2、dock sticky 可见、1024 列数≥2 / 抽屉可开')
}
chrome.kill()
ws.close()
await sleep(300)
process.exit(process.exitCode || 0)