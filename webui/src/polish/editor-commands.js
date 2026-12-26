// Web 侧 Dhampir 文档命令客户端（host_api 8）。
//
// 不实现剪辑规则：只把 JSON 字符串边界包起来，并默认拿 editorState().rev 作 baseRev。
// 真正的命令校验、rev 检查、原子应用都在 Dhampir wasm（dhampir_command_apply）。
// 当前入口：文档层页签（DhampirLayerTimeline）的按钮/快捷键；旧 polish.toml 编辑器不走这条。

/** 命令日志（诊断/复现，不是历史栈）：内存、每会话一份，不落盘、不参与 undo。 */
export function createCommandLog() {
  const entries = []
  let seq = 0
  return {
    entries,
    record(entry) {
      seq += 1
      const item = { seq, ...entry }
      entries.push(item)
      return item
    },
    clear() { entries.length = 0; seq = 0 },
  }
}

export function createEditorCommandClient(getHost, options = {}) {
  const resolveHost = () => (typeof getHost === 'function' ? getHost() : getHost)
  const log = options.log || null
  const call = (name, ...args) => {
    const host = resolveHost()
    const fn = host && host[name]
    if (typeof fn !== 'function') throw new Error('Dhampir command host not ready: ' + name)
    return fn.apply(host, args)
  }
  const parse = (raw) => (typeof raw === 'string' ? JSON.parse(raw) : raw)
  /** history.undo / history.redo 也记命令日志（rev 从 editorState 前后读；返回值只有 ok/summary/issues）。 */
  const historyStep = (hostMethod, commandId, options = {}) => {
    const state = api.editorState()
    const revBefore = state && typeof state.rev === 'number' ? state.rev : 0
    const result = parse(call(hostMethod))
    let revAfter = revBefore
    try {
      const after = api.editorState()
      if (after && typeof after.rev === 'number') revAfter = after.rev
    } catch { /* 读不到 state 只影响日志里的 revAfter，不影响回执 */ }
    if (log) {
      const ok = !!(result && result.ok)
      log.record({
        revBefore, revAfter, commandId, args: {},
        source: options.source || 'menu',
        status: ok ? (revAfter === revBefore ? 'noop' : 'applied') : 'rejected',
        issues: result && Array.isArray(result.issues) ? result.issues : [],
      })
    }
    return result
  }
  const api = {
    commandSpecs() {
      const specs = parse(call('commandSpecs'))
      if (!Array.isArray(specs)) throw new Error('dhampir_command_specs did not return an array')
      return specs
    },
    editorState() { return parse(call('editorState')) },
    /** N3：属性面板 / 关键帧菱形的 ParamSpec schema（wasm dhampir_editor_schema）。 */
    editorSchema() { return parse(call('editorSchema')) },
    dispatch(commandId, args = {}, options = {}) {
      if (typeof commandId !== 'string' || !commandId) throw new Error('commandId must be a non-empty string')
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('args must be an object')
      const state = api.editorState()
      const revBefore = state && typeof state.rev === 'number' ? state.rev : 0
      const rev = options.baseRev == null ? revBefore : options.baseRev
      const result = parse(call('commandApply', commandId, JSON.stringify(args), rev))
      if (log) {
        const ok = !!(result && result.ok)
        const revAfter = result && typeof result.rev === 'number' ? result.rev : revBefore
        log.record({
          revBefore, revAfter, commandId, args,
          source: options.source || 'palette',
          status: ok ? (revAfter === revBefore ? 'noop' : 'applied') : 'rejected',
          issues: result && Array.isArray(result.issues) ? result.issues : [],
          ...(options.coalesceKey ? { coalesceKey: options.coalesceKey } : {}),
        })
      }
      return result
    },
    undo(options = {}) { return historyStep('projectUndo', 'history.undo', options) },
    redo(options = {}) { return historyStep('projectRedo', 'history.redo', options) },
  }
  return api
}
