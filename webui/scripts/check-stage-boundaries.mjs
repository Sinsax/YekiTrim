#!/usr/bin/env node
// 阶段工作台边界静态门禁（S5c；计划 §8.2 / §5.2）。
//
// 三条硬规矩（每条都对应一次静默回归）：
//   A. 三个 stage 目录互不 import（stages/prepare ↔ slices ↔ polish）。
//      阶段之间只经路由跳转 + 共享服务通信；互相 import 会让「一个阶段的改动」牵动另一个阶段。
//   B. stage 目录只 import 允许共享层：api / components / composables / polish / stores /
//      workbench / utils，以及 vue / vue-router 与同 stage 的相对模块。
//      禁止 views/*（旧页已删）、App.vue、main.js 等。
//   C. 旧路由 / 旧 redirect / 旧视图名在 webui/src 的**代码**里为 0（注释不算）；
//      新 stage-* 路由齐全且带 meta.stage；旧 views 文件不存在。
//
// 运行：node webui/scripts/check-stage-boundaries.mjs
// 退出码非 0 = 边界被破。所有规则带内存变异自证（不写盘）。

import { readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = join(root, 'webui', 'src')

let failed = 0
function check(label, ok, detail) {
  if (ok) console.log('  ok   ' + label)
  else {
    failed++
    console.log('  FAIL ' + label)
    if (detail) console.log('         ' + detail)
  }
}

const STAGES = ['prepare', 'slices', 'polish']
/** stage 内允许的共享层（相对 webui/src 的前缀）。 */
const SHARED = ['api', 'components', 'composables', 'polish', 'stores', 'workbench', 'utils']
const BARE_OK = new Set(['vue', 'vue-router'])

async function walk(dir) {
  const out = []
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...await walk(p))
    else out.push(p)
  }
  return out
}

const stageFiles = []
for (const st of STAGES) {
  let files = []
  try { files = await walk(join(SRC, 'stages', st)) } catch { /* 目录缺失由下方判据报 */ }
  for (const f of files) stageFiles.push({ stage: st, abs: f, rel: f.slice(SRC.length + 1).replaceAll('\\', '/') })
}
check('三个 stage 目录都有源码（prepare / slices / polish）',
  STAGES.every((st) => stageFiles.some((f) => f.stage === st)))

const sources = new Map()
for (const f of stageFiles) sources.set(f.rel, await readFile(f.abs, 'utf8'))

/** 抽 import 说明符：静态 import / export from / 动态 import()。 */
function importSpecs(src) {
  const out = []
  const re1 = /(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g
  let m
  while ((m = re1.exec(src))) out.push(m[1])
  const re2 = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  while ((m = re2.exec(src))) out.push(m[1])
  return out
}

/** 一条 import 的违规类型（null = 合法）。 */
function violation(stage, fromRel, spec) {
  if (BARE_OK.has(spec)) return null
  if (!spec.startsWith('.')) return '裸包不在允许清单：' + spec
  const target = posix.normalize(posix.join(posix.dirname(fromRel), spec))
  const rel = target.startsWith('webui/src/') ? target.slice('webui/src/'.length) : target
  const m = /^stages\/(prepare|slices|polish)(?:\/|$)/.exec(rel)
  if (m) {
    if (m[1] !== stage) return '跨阶段 import：' + rel
    return null
  }
  if (rel.startsWith('views/')) return '旧 views 已删（不许 import）：' + rel
  if (SHARED.some((p) => rel === p || rel.startsWith(p + '/') || rel === p + '.js')) return null
  return '不在允许共享层：' + rel
}

function boundaryViolations(fileMap) {
  const out = []
  for (const [rel, src] of fileMap) {
    const stage = rel.split('/')[1]
    for (const spec of importSpecs(src)) {
      const v = violation(stage, rel, spec)
      if (v) out.push(rel + ' → ' + spec + '（' + v + '）')
    }
  }
  return out
}

/** 去掉 JS 行/块注释与 HTML 注释，避免把「历史说明」当代码引用。 */
function stripComments(s) {
  return s
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}

const OLD_NAME_RE = /project-(?:prepare|slices|polish)\b|PolishView|PrepareView|ProjectSlicesView/g
const OLD_REDIRECT_RE = /path:\s*['"]\/(?:models|jobs|projects|polish)(?:['"/])/g
const allSrcFiles = await walk(SRC)
const oldNameHits = []
const oldRedirectHits = []
for (const f of allSrcFiles) {
  if (!/\.(vue|js|ts)$/.test(f)) continue
  const rel = f.slice(SRC.length + 1).replaceAll('\\', '/')
  const code = stripComments(await readFile(f, 'utf8'))
  for (const m of code.matchAll(OLD_NAME_RE)) oldNameHits.push(rel + ' → ' + m[0])
  for (const m of code.matchAll(OLD_REDIRECT_RE)) oldRedirectHits.push(rel + ' → ' + m[0])
}

const routerSrc = await readFile(join(SRC, 'router.js'), 'utf8')
const STAGE_ROUTES = [
  ['stage-prepare', 'prepare'], ['stage-slices', 'slices'], ['stage-polish', 'polish'],
  ['stage-polish-edit', 'polish'], ['stage-polish-cover', 'polish'], ['stage-polish-export', 'polish']
]
function missingStageRoutes(router) {
  const miss = []
  for (const [name, stage] of STAGE_ROUTES) {
    const at = router.indexOf("name: '" + name + "'")
    if (at < 0) { miss.push(name); continue }
    const window = router.slice(at, at + 260)
    if (!window.includes("meta: { stage: '" + stage + "' }")) miss.push(name + '(meta.stage)')
  }
  return miss
}

const violations = boundaryViolations(sources)
check('A 跨阶段 import = 0（并禁止非共享层 import）', violations.length === 0, violations.slice(0, 8).join('; '))
check('C 旧路由名 / 旧视图名在 webui/src 代码里 = 0', oldNameHits.length === 0, oldNameHits.slice(0, 8).join('; '))
check('C 旧路径 redirect（/models /jobs /projects /polish）= 0', oldRedirectHits.length === 0, oldRedirectHits.slice(0, 8).join('; '))
const missRoutes = missingStageRoutes(routerSrc)
check('C 新 stage-* 路由齐全且带 meta.stage', missRoutes.length === 0, missRoutes.join(', '))
check('C 旧视图文件已不存在',
  (await Promise.all(['PolishView.vue', 'PrepareView.vue', 'ProjectSlicesView.vue'].map((f) =>
    stat(join(SRC, 'views', f)).then(() => true).catch(() => false)))).every((x) => !x))
const routerCode = stripComments(routerSrc)
check('C 路由不再用 current_stage 猜落点（无 projectEntryGuard）',
  !routerCode.includes('projectEntryGuard') && !routerCode.includes('current_stage'))
check('C 路由仍有懒加载 chunk 失效自愈（onError + sessionStorage 闸门）',
  routerSrc.includes('router.onError') && routerSrc.includes('chunkReload'))

// ── 变异自证（只在内存里改字符串；证明上面的判据不是空转）──────────────────
console.log('\n-- 变异自证')
{
  const prep = 'stages/prepare/PrepareWorkbench.vue'
  const base = sources.get(prep)
  const cross = boundaryViolations(new Map([[prep, base + "\nimport X from '../slices/SliceMain.vue'\n"]]))
  check('[变异] 跨阶段 import（prepare → slices）被抓住', cross.length > 0 && /跨阶段/.test(cross[0]))
  const oldView = boundaryViolations(new Map([[prep, base + "\nimport X from '../../views/PolishView.vue'\n"]]))
  check('[变异] import 旧 views 被抓住', oldView.length > 0 && /views/.test(oldView[0]))
  const notShared = boundaryViolations(new Map([[prep, base + "\nimport App from '../../App.vue'\n"]]))
  check('[变异] import App.vue（不在共享层）被抓住', notShared.length > 0 && /共享层/.test(notShared[0]))
  const sameStage = boundaryViolations(new Map([[prep, base + "\nimport X from './PrepareStageSettings.vue'\n"]]))
  check('[自证] 同 stage 相对 import 合法（不是见 import 就红）', sameStage.length === 0)
  check('[变异] 旧路由名插回 router 被抓住', OLD_NAME_RE.test("name: 'project-polish'"))
  check('[变异] 旧 redirect 插回 router 被抓住', OLD_REDIRECT_RE.test("path: '/models', redirect: '/workbench'"))
  const brokenRouter = routerSrc.replace("name: 'stage-slices', meta: { stage: 'slices' }", "name: 'stage-slicesX', meta: { stage: 'slices' }")
  check('[变异] 改掉一个 stage-* 路由名 → 判据翻面', missingStageRoutes(brokenRouter).includes('stage-slices'))
  const noMeta = routerSrc.replace("meta: { stage: 'prepare' }", '')
  check('[变异] 摘掉 meta.stage → 判据翻面', missingStageRoutes(noMeta).includes('stage-prepare(meta.stage)'))
  check('[自证] 注释里的旧名字不算（stripComments 后不命中）',
    !OLD_NAME_RE.test(stripComments('// old PolishView was here')))
}

console.log(failed ? '\n' + failed + ' 项失败' : '\n全部通过')
process.exit(failed ? 1 : 0)
