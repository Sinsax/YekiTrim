#!/usr/bin/env node
// 切片工作台几何断言（P1 布局，2026-12-26 改写；前身：S2 review H1/H2）。
//
// 守什么（CDP 真量 getBoundingClientRect / computed style，不是静态 grep）：
//   ① 1440×900：主列宽 ≥ 1000px（不再被 240+320 三栏壳压成 ~522px），卡片墙 ≥ 3 列
//   ② 1440×900：顶栏「手动切片」入口首屏可见、只有一个手动加片段入口；切到列表中段没有常驻底部大表单
//   ③ 1440×900：「手动切片」弹窗能打开（内部播放器/段列表宽度 > 0）且可关闭；「剪出设置」弹窗能打开
//   ④ 1366×768：卡片墙 ≥ 3 列、主列宽 ≥ 950px；1024×768：卡片墙 ≥ 2 列；全程无横向溢出、0 异常
//   ⑤ taskbar 高 36px（吸底）
//
// 怎么跑：node webui/scripts/check-slice-geometry.mjs
// 缺样本：没 Chrome（可用 DHAMPIR_CHROME=<chrome 路径>）或 127.0.0.1:26320 没服务 → 打印 SKIP 并 exit 0。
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
async function waitFor(expr, ms = 15000) {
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
  const taskbar = document.querySelector('.stage-taskbar')
  const main = document.querySelector('.slice-main')
  const scroller = document.querySelector('.main')
  const manualBtn = document.querySelector('[data-cap="prepare.manual-slice"]')
  const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom) } }
  const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0
  return {
    innerWidth, innerHeight,
    cols, gridCols: grid ? getComputedStyle(grid).gridTemplateColumns : '',
    grid: r(grid), taskbar: r(taskbar), main: r(main),
    mainW: main ? Math.round(main.getBoundingClientRect().width) : 0,
    manualBtn: r(manualBtn),
    manualAnchors: document.querySelectorAll('[data-cap="prepare.manual-slice"]').length,
    legacyAddAnchors: document.querySelectorAll('[data-cap="slices.add-clip"]').length,
    legacyInlineDetails: !!document.querySelector('.manual-card'),
    rail: !!document.querySelector('.stage-rail'),
    scrollWidth: scroller ? scroller.scrollWidth : -1,
  }
})()`

if (!mounted) problems.push('切片页没挂起来（等 30s 没等到 .slice-main + .grid.cols-3）')

const m1440 = await ev(MEASURE)
console.log('1440×900:', JSON.stringify(m1440))
if (m1440) {
  if (!(m1440.mainW >= 1000)) problems.push('1440 切片主列宽 ' + m1440.mainW + '（要求 ≥1000，不应再被左右栏挤压）')
  if (!(m1440.cols >= 3)) problems.push('1440 卡片墙列数 = ' + m1440.cols + '（要求 ≥3；grid=' + m1440.gridCols + '）')
  if (m1440.rail) problems.push('1440 仍存在旧 .stage-rail（切片左池应已撤掉）')
  if (!(m1440.taskbar && m1440.taskbar.h === 36)) problems.push('taskbar 高 ' + (m1440.taskbar?.h) + '（要求 36）')
  if (!m1440.manualBtn || !(m1440.manualBtn.w > 0 && m1440.manualBtn.y >= 50 && m1440.manualBtn.bottom <= m1440.innerHeight)) {
    problems.push('「手动切片」按钮不在首屏可见：' + JSON.stringify(m1440.manualBtn))
  }
  if (m1440.manualAnchors !== 1 || m1440.legacyAddAnchors !== 0 || m1440.legacyInlineDetails) {
    problems.push('手动加片段入口未收敛：manualAnchors=' + m1440.manualAnchors + ' legacyAdd=' + m1440.legacyAddAnchors + ' inlineDetails=' + m1440.legacyInlineDetails)
  }
  if (m1440.scrollWidth > m1440.innerWidth + 1) problems.push('1440 有横向溢出：scrollWidth=' + m1440.scrollWidth)
}

// 「手动切片」弹窗能开能关，内部几何 > 0
const openedManual = await ev("(() => { const b = document.querySelector('[data-cap=\"prepare.manual-slice\"]'); if (!b) return false; b.click(); return true })()")
if (!openedManual) problems.push('找不到「手动切片」按钮可点击')
else {
  await waitFor("!!document.querySelector('.modal .manual-body')", 5000)
  await sleep(400)
  const mm = await ev(`(() => {
    const body = document.querySelector('.modal .manual-body')
    if (!body) return null
    const b = body.getBoundingClientRect()
    return { w: Math.round(b.width), h: Math.round(b.height), modals: document.querySelectorAll('.modal-backdrop').length }
  })()`)
  console.log('手动切片弹窗:', JSON.stringify(mm))
  if (!mm || mm.w < 300 || mm.h < 100 || mm.modals !== 1) problems.push('手动切片弹窗尺寸/层级异常：' + JSON.stringify(mm))
  await ev("(() => { document.querySelector('.modal .modal-x')?.click(); return true })()")
  await sleep(300)
  if (await ev("!!document.querySelector('.modal .manual-body')")) problems.push('手动切片弹窗点 × 没关掉')
}

// 「剪出设置」弹窗能开（里面有 slices.settings）
await ev("(() => { const b = Array.from(document.querySelectorAll('.slices-bar button')).find(x => x.textContent.trim() === '剪出设置'); if (b) b.click(); return true })()")
await waitFor("!!document.querySelector('[data-cap=\"slices.settings\"]')", 5000)
if (!(await ev("!!document.querySelector('[data-cap=\"slices.settings\"]')"))) problems.push('点「剪出设置」没弹出剪出设置表单')
await ev("(() => { document.querySelector('.modal-backdrop .modal-x')?.click(); return true })()")
await sleep(300)

if (SELF_TEST) {
  await ev("(() => { const g = document.querySelector('.grid.cols-3'); if (g) g.style.gridTemplateColumns = '1fr'; return true })()")
  await sleep(200)
  const bad = await ev(MEASURE)
  const ok = bad && bad.cols === 1
  console.log((ok ? '  ok   ' : '  FAIL ') + '[自证] 强制 1 列后列数探针 = ' + (bad?.cols))
  if (!ok) problems.push('列数探针空转：强制 1 列后仍读到 ' + (bad?.cols))
  await ev("(() => { const g = document.querySelector('.grid.cols-3'); if (g) g.style.gridTemplateColumns = ''; return true })()")
}

await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false })
await sleep(800)
await ev("(() => { const s = document.querySelector('.main'); if (s) s.scrollTop = 0; return true })()")
const m1366 = await ev(MEASURE)
console.log('1366×768:', JSON.stringify({ cols: m1366?.cols, mainW: m1366?.mainW, scrollWidth: m1366?.scrollWidth }))
if (m1366) {
  if (!(m1366.cols >= 3)) problems.push('1366 卡片墙列数 = ' + m1366.cols + '（要求 ≥3）')
  if (!(m1366.mainW >= 950)) problems.push('1366 切片主列宽 = ' + m1366.mainW + '（要求 ≥950）')
  if (m1366.scrollWidth > m1366.innerWidth + 1) problems.push('1366 有横向溢出：' + m1366.scrollWidth)
}

await send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false })
await sleep(800)
const m1024 = await ev(MEASURE)
console.log('1024×768:', JSON.stringify({ cols: m1024?.cols, mainW: m1024?.mainW, scrollWidth: m1024?.scrollWidth }))
if (m1024) {
  if (!(m1024.cols >= 2)) problems.push('1024 卡片墙列数 = ' + m1024.cols + '（要求 ≥2）')
  if (m1024.scrollWidth > m1024.innerWidth + 1) problems.push('1024 有横向溢出：' + m1024.scrollWidth)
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
  console.log('✓ 切片工作台几何断言全过：1440/1366 主列宽与 ≥3 列、单一手动切片入口与弹窗、1024 ≥2 列、无横向溢出')
}
chrome.kill()
ws.close()
await sleep(300)
process.exit(process.exitCode || 0)
