// S6 拆巨石：CoverDesigner 的标题 HTML 拼接（escape → emoji 环 → 高亮）。
// 这些函数原来内联在 CoverDesigner.vue 里，只读这五个 ref（由调用方传入，仍是同一份响应式状态）。
import { computed } from 'vue'

export function useCoverTitleHtml({ stageScale, emojiFontId, stroke, titleLines, highlightKeywords }) {
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

/** 没有 `title_lines` 时的回退：与 `cover.rs` 一致 —— 砍掉 `【主播名】` 前缀，再按中英标点拆行。 */
function splitTitleFallback(raw) {
  const clean = String(raw || '').split('【')[0]
  return clean
    .split(/[，。！？、,.!]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

/** emoji 基字符 / 延伸字符判定 —— 与 Rust `cover.rs::is_emoji_base / is_emoji_extend` **同一套范围**
 *  （改一边必须改另一边：判据漂了就是"预览包了环、出片没包"或反之）。 */
function isEmojiBase(cp) {
  return (cp >= 0x1F000 && cp <= 0x1FAFF) || (cp >= 0x2600 && cp <= 0x27BF) || (cp >= 0x2B00 && cp <= 0x2BFF)
}
function isEmojiExtend(cp) {
  return cp === 0xFE0F || cp === 0xFE0E || cp === 0x200D || cp === 0x20E3
    || (cp >= 0x1F3FB && cp <= 0x1F3FF) || (cp >= 0xE0020 && cp <= 0xE007F)
}

/** 把标题里的 emoji 段包成 span：**库内 emoji 字体族名 + 描边环**，与出片 `cover.rs::emoji_run_span`
 *  同口径（那是权威）：① 位图 emoji 在 Takumi 里没有描边路径，`-webkit-text-stroke` 对它无效，
 *  所以环用 8 向 `drop-shadow` 平移叠加（Chrome 同一条链同语义）；
 *  ② `display:inline-block` 是 **Takumi 侧 filter 生效的前提**（实测行内 span 的 filter 不出环）；
 *  ③ 环宽 = 描边/4 × 舞台缩放（= 文字描边外扩量的一半，用户口径）。 */
function wrapEmojiRuns(escaped) {
  const s = stageScale.value || 1
  const id = emojiFontId.value
  // 环宽 = 描边/4（文字描边外扩量的一半）—— 2026-10-02 用户口径「emoji 的描边太厚了，削弱一半」。
  // ⚠️ 不留 1px 下限：描边 0 ⇒ 环消失；⚠️ 只发 **4 向**（`filter: drop-shadow` 是链式的，
  // 加对角后每条方向被推两次 ⇒ 外缘 ≈ 2.4k，实测 k=5 时暗带 13px。见 cover.rs 的注释）
  const ring = Math.round(((Number(stroke.value) || 0) / 4) * s * 10) / 10
  const dirs = [[ring, 0], [-ring, 0], [0, ring], [0, -ring]]
  const filter = ring > 0 ? dirs.map(([dx, dy]) => `drop-shadow(${dx}px ${dy}px 0 #2a2522)`).join(' ') : ''
  const style = `${id ? `font-family:'${id}';` : ''}display:inline-block;${filter ? `filter:${filter}` : ''}`
  let out = '', run = '', prevZwj = false
  for (const ch of Array.from(escaped)) {
    const cp = ch.codePointAt(0)
    if (isEmojiBase(cp) || (run && (isEmojiExtend(cp) || prevZwj))) {
      run += ch
    } else {
      if (run) { out += `<span class="cov-emoji" style="${style}">${run}</span>`; run = '' }
      out += ch
    }
    prevZwj = cp === 0x200D
  }
  if (run) out += `<span class="cov-emoji" style="${style}">${run}</span>`
  return out
}

function highlightTitleLine(line, kws) {
  // ⚠️ 顺序与 Rust 一致：**先 escape、再包 emoji 段、最后套高亮**（高亮词是中文关键词，
  // 不可能出现在"只有 emoji 字符"的那段里；顺序反了会把 span 标签当正文匹配）。
  let html = wrapEmojiRuns(escapeHtml(line))
  for (const kw of kws) {
    const target = escapeHtml(kw).toLowerCase()
    if (!target) continue
    let out = ''
    let rest = html
    let idx = rest.toLowerCase().indexOf(target)
    while (idx >= 0) {
      out += rest.slice(0, idx) + '<span class="hl">' + rest.slice(idx, idx + target.length) + '</span>'
      rest = rest.slice(idx + target.length)
      idx = rest.toLowerCase().indexOf(target)
    }
    html = out + rest
  }
  return html
}

const titleHtml = computed(() => {
  const lines = titleLines.value.length ? titleLines.value : ['']
  const kws = highlightKeywords.value.filter(Boolean)
  return lines.map(line => highlightTitleLine(line, kws)).join('\n')
})

  return { titleHtml, escapeHtml, splitTitleFallback, isEmojiBase, isEmojiExtend, wrapEmojiRuns, highlightTitleLine }
}
