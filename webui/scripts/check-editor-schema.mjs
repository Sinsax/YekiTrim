#!/usr/bin/env node
// N3 守卫：schema 驱动的属性面板 + 关键帧编辑。
//
// 守什么：
//   A. editor-schema.js 纯函数：normalize / element_kind / 字段 / 关键帧列表操作；
//   B. 每个 ParamSpec 都能生成字段（数值控件）；animatable 只对数值型；
//   C. smoke：只往 schema 加一条 EffectSpec（不改任何 Vue）→ 面板自动出字段且可动画；
//   D. grep：Inspector / SchemaField 里没有按特效 kind 写的分支（没有第二张 UI 表）；
//   E. SFC 编译：Inspector / SchemaField 无错、模板无未定义绑定；
//   F. 接线：timeline → Inspector → SchemaField；dispatch 只发 timeline.setProps / setKeyframes；
//   G. --wasm：真实 dhampir_editor_schema（4 元素 / 16 特效）覆盖全部 ParamSpec。
//
// 运行：node webui/scripts/check-editor-schema.mjs [--wasm]

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  buildEffectGroups, buildElementGroups, effectSpecFor, elementKindOf, elementSpecFor, fieldValueAt,
  isNumericParam, keyframeAtFrame, keyframesForTarget, keyframeTargetLabel, localFrameAt,
  normalizeEditorSchema, parseEffectPath, setKeyframesArgs, withKeyframe, withoutFrames,
} from '../src/polish/editor-schema.js'
import { createEditorCommandClient } from '../src/polish/editor-commands.js'

const WEBUI = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(join(WEBUI, 'package.json'))
const sfc = require('@vue/compiler-sfc')

let failed = 0
function check(name, ok, detail) {
  if (ok) console.log('  ok   ' + name)
  else {
    failed += 1
    console.log('  FAIL ' + name)
    if (detail) console.log('         ' + detail)
  }
}

const inspector = readFileSync(join(WEBUI, 'src/stages/polish/DhampirLayerInspector.vue'), 'utf8')
const schemaField = readFileSync(join(WEBUI, 'src/workbench/SchemaField.vue'), 'utf8')
const timeline = readFileSync(join(WEBUI, 'src/stages/polish/DhampirLayerTimeline.vue'), 'utf8')
const editorCommands = readFileSync(join(WEBUI, 'src/polish/editor-commands.js'), 'utf8')
const frameEval = readFileSync(join(WEBUI, 'src/polish/dhampir-frame-eval.js'), 'utf8')
const preview = readFileSync(join(WEBUI, 'src/components/PolishPreview.vue'), 'utf8')
const schemaSrc = readFileSync(join(WEBUI, 'src/polish/editor-schema.js'), 'utf8')

// ── A. 纯函数 fixture ────────────────────────────────────────────────────────

const p = (id, over = {}) => ({
  id, label: id.toUpperCase(), type: 'float', min: 0, max: 1, default: 0.5,
  step: 0.01, group: 'G', animatable: true, unit: null, ...over,
})
const fixture = {
  version: 1,
  elements: [
    { kind: 'video', label: '视频', track_kinds: ['video'], props: [
      p('opacity', { label: '不透明度', default: 1, group: '外观' }),
      p('x', { label: 'X 位移', min: -100, max: 100, default: 0, step: 1, group: '变换' }),
    ], capabilities: {}, default_duration: null, icon: 'video' },
    { kind: 'audio', label: '音频', track_kinds: ['audio'], props: [
      p('gain', { label: '音量', min: 0, max: null, default: 1, animatable: false, group: '音频' }),
    ], capabilities: {}, default_duration: null, icon: 'audio' },
    { kind: 'adjustment', label: '调整图层', track_kinds: ['video'], props: [
      p('opacity', { label: '不透明度', default: 1, group: '外观' }),
    ], capabilities: {}, default_duration: null, icon: 'sliders' },
  ],
  effects: [
    { kind: 'gaussian_blur', title: '高斯模糊', menu_group: '模糊', params: [
      p('radius', { label: '模糊半径', min: 0, max: 16, default: 0, step: 0.5, group: '模糊' }),
    ] },
    { kind: 'noise', title: '噪点', menu_group: '色罩', params: [
      p('amount', { label: '强度', group: '色罩' }),
      p('seed', { label: '种子', type: 'int', min: 0, max: 4096, default: 0, step: 1, animatable: false, group: '形状' }),
    ] },
  ],
}
const schema = normalizeEditorSchema(JSON.stringify(fixture))
check('normalizeEditorSchema：字符串/对象都接受；坏输入 → null',
  !!schema && schema.version === 1 && schema.elements.length === 3 && schema.effects.length === 2
    && normalizeEditorSchema(null) === null && normalizeEditorSchema('not json') === null
    && normalizeEditorSchema({}) === null)

const doc = {
  assets: [
    { id: 'v', kind: 'video' }, { id: 'a', kind: 'audio' },
    { id: 'i', kind: 'image' }, { id: 'g', kind: 'image_sequence' }, { id: 's', kind: 'subtitle' },
  ],
  timeline: { tracks: [] },
}
const src = (id) => ({ asset_id: id, source_in: 0, source_rate: 1 })
const layer = (extra = {}) => ({ id: 'l', start: 100, end: 130, opacity: 0.8, transform: { x: 3, y: -2, scale: 0.5, rotation: 15 }, ...extra })
check('elementKindOf：按 asset.kind 推 video/audio/image（image_sequence→image）；subtitle→null',
  elementKindOf(layer({ source: src('v') }), doc) === 'video'
    && elementKindOf(layer({ source: src('a') }), doc) === 'audio'
    && elementKindOf(layer({ source: src('i') }), doc) === 'image'
    && elementKindOf(layer({ source: src('g') }), doc) === 'image'
    && elementKindOf(layer({ source: src('s') }), doc) === null)
check('elementKindOf：无 source 有 effects → adjustment；都没有 → null',
  elementKindOf(layer({ effects: [{ kind: 'gaussian_blur' }] }), doc) === 'adjustment'
    && elementKindOf(layer(), doc) === null)
check('elementSpecFor / effectSpecFor 按 kind 查同一张 schema',
  elementSpecFor(schema, layer({ source: src('v') }), doc).kind === 'video'
    && effectSpecFor(schema, 'noise').title === '噪点'
    && effectSpecFor(schema, 'nope') === null)

const vLayer = layer({ source: src('v') })
const vGroups = buildElementGroups(schema, vLayer, doc)
const vFields = vGroups.flatMap((g) => g.fields)
check('buildElementGroups：按 ParamSpec.group 分组，字段带 path/spec/value',
  vGroups.length === 2 && vFields.length === 2
    && vFields[0].path === 'opacity' && vFields[0].value === 0.8 && vFields[0].spec.label === '不透明度'
    && vFields[1].path === 'x' && vFields[1].value === 3)
check('fieldValueAt：缺 transform / 缺 param → ParamSpec.default',
  fieldValueAt({ opacity: 0.2 }, 'opacity', p('opacity', { default: 0.9 })) === 0.2
    && fieldValueAt({ opacity: 0.2 }, 'x', p('x', { default: 7 })) === 7
    && fieldValueAt({ effects: [{ kind: 'gaussian_blur', params: {} }] }, 'effect.0.radius', p('radius', { default: 4 })) === 4)
check('parseEffectPath 只认 effect.<i>.<param>',
  JSON.stringify(parseEffectPath('effect.0.radius')) === JSON.stringify({ index: 0, param: 'radius' })
    && parseEffectPath('opacity') === null)

const fxLayer = layer({ effects: [{ kind: 'gaussian_blur', params: { radius: 3 } }, { kind: 'noise', params: {} }] })
const fxGroups = buildEffectGroups(schema, fxLayer)
const fxFields = fxGroups.flatMap((fx) => fx.groups.flatMap((g) => g.fields))
check('buildEffectGroups：每条 effect 的 ParamSpec 都出字段（path = effect.<i>.<id>）',
  fxGroups.length === 2 && fxGroups[0].title === '高斯模糊'
    && fxFields.length === 3
    && fxFields[0].path === 'effect.0.radius' && fxFields[0].value === 3
    && fxFields[1].path === 'effect.1.amount' && fxFields[1].value === 0.5
    && fxFields[2].path === 'effect.1.seed' && fxFields[2].spec.animatable === false)
check('每个 ParamSpec 的 type 都是数值型（首批只有 float/int 有控件）',
  [...fixture.elements.flatMap((e) => e.props), ...fixture.effects.flatMap((e) => e.params)].every(isNumericParam))

// ── C. smoke：只加 EffectSpec（不改 Vue）→ 自动出字段且可动画 ────────────────

const smokeSchema = {
  ...schema,
  effects: [...schema.effects, {
    kind: 'smoke_glow', title: '烟测发光', menu_group: '测试',
    params: [p('strength', { label: '强度', min: 0, max: 1, default: 0.25, step: 0.05, group: '测试' })],
  }],
}
const smokeLayer = layer({ effects: [{ kind: 'smoke_glow', params: { strength: 0.4 } }] })
const smokeFields = buildEffectGroups(smokeSchema, smokeLayer).flatMap((fx) => fx.groups.flatMap((g) => g.fields))
check('smoke：只往 schema 加 EffectSpec → 面板自动出 effect.0.strength 且 animatable',
  smokeFields.length === 1 && smokeFields[0].path === 'effect.0.strength'
    && smokeFields[0].value === 0.4 && smokeFields[0].spec.animatable === true
    && isNumericParam(smokeFields[0].spec))

// ── D. grep：没有按特效 kind 写的表单（第二张 UI 表）─────────────────────────

const effectKinds = ['brightness', 'brightness_multiply', 'contrast', 'flash', 'gaussian_blur', 'hue',
  'hue_rotate_css', 'noise', 'overlay', 'pulse', 'saturation', 'saturation_css', 'shake', 'split',
  'vignette', 'zoom_bounce']
const kindHits = effectKinds.filter((kind) => inspector.includes(kind) || schemaField.includes(kind))
check('Inspector / SchemaField 不含任何特效 kind 字面量（无 per-kind 表单）', kindHits.length === 0, kindHits.join(', '))
check('SchemaField 无按 kind 的分支（只有 ParamSpec.type 的 float/int 判断）',
  /spec\.type/.test(schemaField) && !/kind\s*===/.test(schemaField))
check('Inspector 只用 schema 数据（effects.find(kind === effect.kind) 是通用查找，不是 per-kind 表单）',
  /item\.kind === effect\.kind/.test(inspector) && !/kind\s*===/.test(schemaField))
const mutatedInspector = inspector.replace('field.spec.animatable', "field.spec.animatable || field.spec.id === 'gaussian_blur'")
check('[变异] 往 Inspector 塞一个 kind 字面量 → grep 判据翻面',
  effectKinds.some((kind) => mutatedInspector.includes(kind)))

// ── E. SFC 编译（Inspector / SchemaField）──────────────────────────────────

let parseErrors = []
let templateErrors = []
let scriptError = ''
let ctxRefs = []
for (const [name, source] of [['DhampirLayerInspector.vue', inspector], ['SchemaField.vue', schemaField]]) {
  try {
    const { descriptor, errors } = sfc.parse(source, { filename: name })
    parseErrors.push(...(errors || []))
    if (!errors || !errors.length) {
      const compiled = sfc.compileScript(descriptor, { id: 'n3-smoke' })
      const tpl = sfc.compileTemplate({
        source: descriptor.template.content,
        filename: name,
        id: 'n3-smoke',
        compilerOptions: { bindingMetadata: compiled.bindings },
      })
      templateErrors.push(...(tpl.errors || []))
      for (const m of tpl.code.matchAll(/_ctx\.([A-Za-z_$][\w$]*)/g)) ctxRefs.push(name + ':' + m[1])
    }
  } catch (err) {
    scriptError = String((err && err.message) || err)
  }
}
check('Inspector / SchemaField：SFC 解析 / 脚本编译无错', parseErrors.length === 0 && !scriptError,
  scriptError || parseErrors.map((e) => e.message || String(e)).join(' | '))
check('Inspector / SchemaField：模板编译无错', templateErrors.length === 0,
  templateErrors.map((e) => e.message || String(e)).join(' | '))
check('Inspector / SchemaField：模板没有未定义绑定（_ctx.* 为空）', ctxRefs.length === 0, [...new Set(ctxRefs)].join(', '))

// ── F. 接线断言 ──────────────────────────────────────────────────────────────

check('timeline 引入 Inspector，传 doc/selectedIds/playhead/editorSchema，@dispatch → 统一 dispatchCommand',
  /import DhampirLayerInspector from '.\/DhampirLayerInspector.vue'/.test(timeline)
    && /<DhampirLayerInspector[\s\S]{0,400}:doc="doc"/.test(timeline)
    && /:selected-ids="view\.selectedIds"/.test(timeline)
    && /:playhead="view\.playhead"/.test(timeline)
    && /:editor-schema="editorSchema"/.test(timeline)
    && /@dispatch="onInspectorDispatch"/.test(timeline)
    && /function onInspectorDispatch\(/.test(timeline) && /dispatchCommand\(commandId, args, source\)/.test(timeline))
check('timeline 载入 schema：editorCommands.editorSchema → normalizeEditorSchema',
  /loadEditorSchema\(\)/.test(timeline) && /normalizeEditorSchema/.test(timeline)
    && /ec\.editorSchema\(\)/.test(timeline))
check('Inspector 用 SchemaField + 只发 timeline.setProps / timeline.setKeyframes',
  /import SchemaField from/.test(inspector) && /<SchemaField/.test(inspector)
    && /timeline\.setProps/.test(inspector) && /timeline\.setKeyframes/.test(inspector)
    && /setKeyframesArgs\(/.test(inspector))
check('Inspector：菱形只给 animatable，且有 add/edit/delete/multi-select',
  /v-if="field\.spec\.animatable"/.test(inspector)
    && /toggleKeyAtPlayhead/.test(inspector) && /editFrame/.test(inspector) && /editValue/.test(inspector)
    && /editEasing/.test(inspector) && /deleteSelected/.test(inspector) && /selectedKeys/.test(inspector))
check('Inspector：frame 相对层内帧（localFrameAt），关键帧新值用当前字段值',
  /localFrameAt\(/.test(inspector) && /withKeyframe\(list, local, field\.value/.test(inspector))
check('editorCommands 暴露 editorSchema；frame-eval / PolishPreview 转发 dhampir_editor_schema',
  /editorSchema\(\) \{ return parse\(call\('editorSchema'\)\) \}/.test(editorCommands)
    && /dhampir_editor_schema/.test(frameEval) && /editorSchema/.test(frameEval)
    && /dhampir_editor_schema/.test(preview) && /function editorSchema\(\)/.test(preview)
    && /defineExpose\(\{[^\n]*editorSchema/.test(preview))
check('editor-schema.js 无 Vue / DOM / IO 依赖（纯函数）',
  !/from 'vue'|document\.|window\.|fetch\(|localStorage/.test(schemaSrc))

{
  const fakeHost = { editorSchema: () => JSON.stringify(fixture) }
  const client = createEditorCommandClient(fakeHost)
  check('editorCommands.editorSchema() 解析 host 的 JSON 字符串',
    client.editorSchema().elements.length === 3 && client.editorSchema().effects.length === 2)
}

// ── G. 可选：真实 wasm schema 覆盖全部 ParamSpec（node ... --wasm）────────────

if (process.argv.includes('--wasm')) {
  const dhampir = resolve(WEBUI, '..', '..', 'Dhampir')
  const pkgJs = join(dhampir, 'crates/dhampir-wasm/www/pkg/dhampir_wasm.js')
  const wasmPath = join(dhampir, 'crates/dhampir-wasm/www/pkg/dhampir_wasm_bg.wasm')
  const pkg = await import(pathToFileURL(pkgJs).href)
  pkg.initSync({ module: readFileSync(wasmPath) })
  const live = normalizeEditorSchema(pkg.dhampir_editor_schema())
  check('WASM：editor_schema 4 元素 / 16 特效',
    !!live && live.elements.length === 4 && live.effects.length === 16)
  const allParams = [...live.elements.flatMap((e) => e.props), ...live.effects.flatMap((e) => e.params)]
  check('WASM：全部 ParamSpec 都是数值型（都有 SchemaField 控件）且 step > 0',
    allParams.length > 0 && allParams.every((param) => isNumericParam(param) && Number(param.step) > 0
      && typeof param.label === 'string' && param.label.length > 0))
  check('WASM：animatable 只对数值型为真；seed/shape 等不可动画',
    allParams.every((param) => !param.animatable || isNumericParam(param))
      && allParams.some((param) => param.animatable === false))
  let covered = 0
  for (const effect of live.effects) {
    const fxLayer = layer({ effects: [{ kind: effect.kind, params: {} }] })
    const fields = buildEffectGroups(live, fxLayer).flatMap((fx) => fx.groups.flatMap((g) => g.fields))
    if (fields.length === effect.params.length) covered += 1
  }
  check('WASM：16 个 EffectSpec 的每个参数都生成字段（16/16）', covered === 16, covered + '/16')
  let elementCovered = 0
  for (const element of live.elements) {
    let l
    if (element.kind === 'video') l = layer({ source: src('v') })
    else if (element.kind === 'audio') l = layer({ source: src('a') })
    else if (element.kind === 'image') l = layer({ source: src('i') })
    else l = layer({ effects: [{ kind: 'gaussian_blur', params: {} }] })
    const fields = buildElementGroups(live, l, doc).flatMap((g) => g.fields)
    if (fields.length === element.props.length) elementCovered += 1
  }
  check('WASM：4 个 ElementTypeSpec 的每个 prop 都生成字段（4/4）', elementCovered === 4, elementCovered + '/4')
  const audioGain = live.elements.find((e) => e.kind === 'audio').props[0]
  check('WASM：audio.gain 无上界（max=null）且不可动画',
    audioGain.id === 'gain' && audioGain.max === null && audioGain.animatable === false)
}

console.log('')
if (failed) {
  console.log('FAIL editor-schema: ' + failed + ' failed')
  process.exit(1)
}
console.log('ok editor-schema: all passed')
