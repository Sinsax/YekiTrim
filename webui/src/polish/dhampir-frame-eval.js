/**
 * S5 — DOM 预览腿的 Dhampir 求值桥（**不需要 WebGPU**）。
 *
 * wasm 导出（工程求值 + 文档层只读/命令/历史）：
 *   dhampir_project_open(json)         解析 + 校验工程，写线程本地 PROJECT
 *   dhampir_project_set_subtitles(...) 登记字幕/弹幕旁写文本（overlay 的来源）
 *   dhampir_project_frame(n)           只读 PROJECT → FrameResult（layers + overlay）
 *   dhampir_project_doc()              只读 PROJECT → 规范化工程 JSON（文档层编辑器读）
 *   dhampir_command_specs / editor_state / command_apply / project_undo / project_redo
 *                                     （N2 文档层编辑：rev 校验与历史仍由 wasm 管）
 *
 * 这些导出都是纯 CPU 求值，不碰 GPU；GPU 入口是 dhampir_project_attach / draw。
 * 所以没有 WebGPU 的浏览器也能拿到与出片同源的 layers/overlay。
 *
 * 另外把命令/历史导出也转发一遍（DOM 腿没有 dhampirPkgNs，文档层编辑器要能 dispatch/undo）。
 *
 * 宿主（PolishPreview.vue）负责动态 import wasm-bindgen 的 glue 并 `await default()`，
 * 以及从 `/api/polish/dhampir-project` 取 `project` / `subtitles`。
 */

/** `project.assets(kind=subtitle)` + `/api/polish/dhampir-project` 的 `subtitles` → entries。 */
export function subtitleEntriesOf(project, subtitles) {
  const texts = subtitles || {}
  const out = []
  for (const a of (project && project.assets) || []) {
    if (a.kind !== 'subtitle') continue
    const name = String(a.uri || '').split(/[\\/]/).pop()
    const text = texts[name]
    if (!text) continue
    const ext = (name.split('.').pop() || '').toLowerCase()
    out.push({
      assetId: a.id,
      text,
      format: ext === 'ass' || ext === 'ssa' ? 'ass' : 'srt',
    })
  }
  return out
}

/** FrameResult.layers 里的主画面层（多段时 clip_id = main-0 / main-1 / …）。 */
export function mainLayerOf(frameResult) {
  const layers = (frameResult && frameResult.layers) || []
  return layers.find((l) => String(l.clip_id || '').startsWith('main-')) || layers[0] || null
}

/**
 * 包一个 wasm 命名空间：open 后逐帧返回 FrameResult。
 *
 * ⚠️ wasm 的 PROJECT 是**模块级单例**：Dhampir WebGPU 引擎正在跑的时候不要 open ——
 * `dhampir_project_open` 会清 HISTORY / 帧缓存 / 动图缓存。宿主只在没进 Dhampir 模式时用它。
 */
export function createDhampirFrameEval(pkgNs) {
  if (!pkgNs || typeof pkgNs.dhampir_project_open !== 'function'
      || typeof pkgNs.dhampir_project_frame !== 'function') {
    throw new Error('Dhampir wasm 缺少求值导出（dhampir_project_open / dhampir_project_frame）')
  }
  let opened = false
  let cachedFrame = -1
  let cachedResult = null
  let subtitleFailures = []

  function open(project, subtitles) {
    const res = JSON.parse(pkgNs.dhampir_project_open(JSON.stringify(project)))
    subtitleFailures = []
    if (!res || res.ok !== true) {
      opened = false
      cachedFrame = -1
      cachedResult = null
      return res || { ok: false, issues: [] }
    }
    if (typeof pkgNs.dhampir_project_set_subtitles === 'function') {
      for (const e of subtitleEntriesOf(project, subtitles)) {
        try {
          const r = JSON.parse(pkgNs.dhampir_project_set_subtitles(e.assetId, e.text, e.format))
          if (!r || r.ok !== true) subtitleFailures.push({ assetId: e.assetId, result: r })
        } catch (err) {
          subtitleFailures.push({ assetId: e.assetId, error: String((err && err.message) || err) })
        }
      }
    }
    opened = true
    cachedFrame = -1
    cachedResult = null
    return res
  }

  function frame(n) {
    if (!opened) return null
    const f = Math.max(0, Math.round(Number(n) || 0))
    if (f === cachedFrame) return cachedResult
    const r = JSON.parse(pkgNs.dhampir_project_frame(f))
    if (!r || r.error) return r
    cachedFrame = f
    cachedResult = r
    return r
  }

  /** 只读当前 PROJECT（没有工程时 wasm 返回 'null'）。DOM 腿没有 dhampirPkgNs，走这里。 */
  function doc() {
    const fn = pkgNs.dhampir_project_doc
    return typeof fn === 'function' ? fn() : 'null'
  }

  /** 命令求值后，本 helper 的帧缓存（按帧号）失效。 */
  function invalidate() {
    cachedFrame = -1
    cachedResult = null
  }

  function commandSpecs() {
    const fn = pkgNs.dhampir_command_specs
    return typeof fn === 'function' ? fn() : '[]'
  }

  function editorState() {
    const fn = pkgNs.dhampir_editor_state
    return typeof fn === 'function' ? fn() : 'null'
  }

  /** N3：属性面板 / 关键帧菱形用的 ParamSpec schema（无该导出 → '{}'）。 */
  function editorSchema() {
    const fn = pkgNs.dhampir_editor_schema
    return typeof fn === 'function' ? fn() : '{}'
  }

  function commandApply(commandId, argsJson, baseRev) {
    const fn = pkgNs.dhampir_command_apply
    if (typeof fn !== 'function') return null
    const out = fn(commandId, argsJson, baseRev)
    invalidate()
    return out
  }

  function undo() {
    const fn = pkgNs.dhampir_project_undo
    if (typeof fn !== 'function') return null
    const out = fn()
    invalidate()
    return out
  }

  function redo() {
    const fn = pkgNs.dhampir_project_redo
    if (typeof fn !== 'function') return null
    const out = fn()
    invalidate()
    return out
  }

  return {
    open,
    frame,
    doc,
    invalidate,
    commandSpecs,
    editorState,
    editorSchema,
    commandApply,
    undo,
    redo,
    get opened() { return opened },
    get subtitleFailures() { return subtitleFailures },
  }
}
