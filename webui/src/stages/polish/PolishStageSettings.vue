<template>
  <div class="stage-settings">
    <div class="ss-tabs">
      <button class="mini-btn" data-cap="polish.track-settings" :class="{ selected: tab === 'project' }" @click="tab = 'project'">项目设置</button>
      <button class="mini-btn" data-cap="polish.canvas" :class="{ selected: tab === 'canvas' }" @click="tab = 'canvas'">画面尺寸</button>
      <button class="mini-btn" data-cap="polish.intro" :class="{ selected: tab === 'intro' }" @click="tab = 'intro'">片头片尾</button>
    </div>

    <div v-show="tab === 'project'" class="ss-pane">
      <div class="row ss-font-row">
        <span class="small muted">字幕字体</span>
        <span class="flex-1"></span>
        <button class="mini-btn" :disabled="styleWriteBlocked || !subtitlePosSet" @click="restoreSubtitlePos">↺ 位置</button>
        <button class="mini-btn" :disabled="styleWriteBlocked || !subtitleSizeSet" @click="restoreSubtitleSize">⟳ 大小</button>
      </div>
      <select class="fld-input" :value="subtitleFont" :disabled="styleWriteBlocked" @change="onSubFont">
        <option v-for="o in fontOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
      </select>
      <p v-if="fontsError" class="hint ss-err">
        字体库读取失败：{{ fontsError }}
        <button class="mini-btn" type="button" @click="emit('reload-fonts')">重试</button>
      </p>

      <div class="ss-grid">
        <label>字幕颜色 <input type="color" :value="subtitleColor" :disabled="styleWriteBlocked" @change="onSubColor"></label>
        <label>描边颜色 <input type="color" :value="subtitleStrokeColor" :disabled="!strokeEditable" @change="onSubStrokeColor"></label>
        <label class="ck-line"><input type="checkbox" :checked="outerRingOn" :disabled="styleWriteBlocked" @change="onOuterRingToggle($event.target.checked)"> 白边</label>
        <label>描边宽度 <input class="rv-input" type="number" min="0" max="24" :value="subtitleStrokeWidth" :disabled="!strokeEditable" @change="onSubStrokeWidth"></label>
        <label>字幕大小 <input class="rv-input" type="number" min="8" max="400" :value="subtitleSize" :disabled="styleWriteBlocked" @change="onSubSize"></label>
      </div>
      <label>字幕位置
        <span class="row" style="gap:6px">
          <input type="range" class="flex-1" min="0" max="50" step="0.5" :value="subtitlePosPct" :disabled="styleWriteBlocked" @input="onSubPosInput" @change="onSubPosChange">
          <input class="rv-input" type="number" min="0" max="50" step="0.5" :value="subtitlePosPct" :disabled="styleWriteBlocked" @change="onSubPosType">
        </span>
      </label>

      <label class="ck-line"><input type="checkbox" :checked="lanesOn.danmaku === true" :disabled="!ready" @change="emit('toggle-lane', 'danmaku')"> 显示弹幕</label>
      <select class="fld-input" :value="danmakuFont" :disabled="styleWriteBlocked" @change="onDanmakuFont">
        <option value="">默认（Noto Sans SC）</option>
        <option v-for="o in danmakuFontOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
      </select>
      <label>弹幕偏移（秒）
        <span class="row" style="gap:6px">
          <input type="range" class="flex-1" min="-10" max="10" step="0.5" :value="dmOffset" :disabled="styleWriteBlocked" @change="onDmOffset">
          <input class="rv-input" type="number" step="0.5" min="-10" max="10" :value="dmOffset" :disabled="styleWriteBlocked" @change="onDmOffset">
        </span>
      </label>

      <div class="ss-opts">
        <button v-for="src in allStickerOptions" :key="src.name" class="mini-btn" :class="{ selected: stickerSource.includes(src.name) }"
          :title="'贴纸来源：' + src.name + ' —— 点一下开/关'" @click="toggleStickerSource(src.name)">{{ src.name }}</button>
      </div>
      <p v-if="stickerSourcesError" class="hint ss-err">贴纸来源读取失败：{{ stickerSourcesError }}</p>
      <p v-else-if="!allStickerOptions.length" class="hint">贴纸库为空：往 stickers/ 放贴纸包</p>

      <div class="row" style="gap:6px">
        <button class="mini-btn flex-1 jc-center" :class="{ selected: selectRegion === 'danmaku_area' }" :disabled="!ready" @click="emit('toggle-select', 'danmaku_area')">弹幕位置</button>
        <button class="mini-btn flex-1 jc-center" :class="{ selected: selectRegion === 'liver' }" :disabled="!ready" @click="emit('toggle-select', 'liver')">人物位置</button>
      </div>
      <div v-if="selectRegion" class="row" style="gap:6px">
        <span class="mono small">{{ rectText }}</span>
        <button class="mini-btn" @click="emit('apply-select')">保存选框</button>
        <button class="mini-btn" @click="emit('clear-select')">清除</button>
      </div>
      <p v-else class="hint">点「弹幕位置 / 人物位置」后在预览上拖框；保存后会重算运镜与贴纸落点。</p>
      <div class="row" style="gap:6px">
        <button class="mini-btn flex-1 jc-center" :class="{ selected: stickerCfg.position_mode === 'manual' }" :disabled="stickerBusy || !ready" @click="emit('toggle-sticker-mode')">
          {{ stickerCfg.position_mode === 'manual' ? '固定落点' : '自动避让' }}
        </button>
        <button v-if="!pointEdit" class="mini-btn flex-1 jc-center" :disabled="stickerBusy || !ready" @click="emit('start-point-edit')">改落点</button>
        <span class="mono small">{{ pointEdit ? draftPosPct : stickerPosPct }}</span>
      </div>
      <div v-if="pointEdit" class="row" style="gap:6px">
        <button class="mini-btn primary" :disabled="stickerBusy" @click="emit('save-point-edit')">保存落点</button>
        <button class="mini-btn" :disabled="stickerBusy" @click="emit('cancel-point-edit')">取消</button>
      </div>

      <div class="mono small">运镜强度</div>
      <label v-for="z in ZOOM_FIELDS" :key="z.key" class="row" style="gap:6px;align-items:center">
        <span class="small" style="width:52px">{{ z.label }}</span>
        <input type="range" class="flex-1" :min="z.min" :max="z.max" step="0.05" :value="zoomValue(z.key)" :disabled="styleWriteBlocked" :title="z.title" @input="onZoomInput(z.key, $event)" @change="onZoomCommit(z.key, $event)">
        <span class="mono small" style="width:34px;text-align:right">{{ zoomValue(z.key).toFixed(2) }}</span>
      </label>
    </div>

    <div v-show="tab === 'canvas'" class="ss-pane">
      <div class="row" style="gap:4px">
        <button v-for="o in ORIENTATIONS" :key="o.value" class="mini-btn flex-1 jc-center" :class="{ selected: canvas.orientation === o.value }" :disabled="!ready" @click="onOrientation(o.value)">{{ o.label }}</button>
      </div>
      <label>缩放比例
        <span class="row" style="gap:6px">
          <input type="range" class="flex-1" min="0.1" max="4" step="0.01" :value="stageScale" :disabled="!ready" @change="onStageScale">
          <input class="rv-input" type="number" min="0.1" max="4" step="0.01" :value="stageScale" :disabled="!ready" @change="onStageScale">
        </span>
      </label>
      <template v-if="showStageGeom">
        <div class="small muted">主画面位置</div>
        <label v-for="ax in positionAxes" :key="ax.key" class="row" style="gap:6px">
          <span class="small muted" style="width:2.6em">{{ ax.label }}</span>
          <input type="range" class="flex-1" min="0" max="100" step="25" :value="ax.pct" :disabled="!ready || ax.inert" :title="ax.inert ? ax.hint : ''" @change="onAxis(ax.key, $event)">
          <span class="mono small">{{ ax.inert ? '—' : ax.text }}</span>
        </label>
        <p v-for="ax in positionAxes.filter(a => a.inert)" :key="ax.key + '-hint'" class="hint">{{ ax.hint }}</p>
      </template>
      <p class="hint">背景色 / 模糊暂无界面入口（可手改 polish.toml 的 [stage]）。</p>
    </div>

    <div v-show="tab === 'intro'" class="ss-pane">
      <template v-for="s in SIDES" :key="s.key">
        <label class="ck-line">
          <input type="checkbox" :checked="!!introOutro[s.key].asset_id" :disabled="ioBusy || !ready" @change="onIntroOutroToggle(s.key, $event.target.checked)">
          {{ s.label }}
        </label>
        <template v-if="introOutro[s.key].asset_id">
          <select class="fld-input" :value="introOutro[s.key].asset_id" :disabled="ioBusy || !ready" @change="onIntroOutroAsset(s.key, $event.target.value)">
            <option v-for="v in videoLibrary" :key="v.name" :value="v.name" :disabled="v.duration == null">{{ v.name }}{{ v.duration == null ? '（读不出时长）' : '' }}</option>
          </select>
          <div class="row" style="gap:4px">
            <span class="muted small">入</span>
            <input class="fld-input io-num" type="number" min="0" step="0.1" :value="introOutro[s.key].in_sec" :disabled="ioBusy || !ready" @change="onIntroOutroTrim(s.key, 'in_sec', $event.target.value)">
            <span class="muted small">出</span>
            <input class="fld-input io-num" type="number" min="0" step="0.1" :value="introOutro[s.key].out_sec" :disabled="ioBusy || !ready" @change="onIntroOutroTrim(s.key, 'out_sec', $event.target.value)">
            <span class="muted small">{{ introOutroSpan(s.key) }}</span>
          </div>
        </template>
        <p v-else class="hint">未启用</p>
      </template>
      <p v-if="ioError" class="hint ss-err">{{ ioError }}</p>
    </div>
  </div>
</template>

<script setup>
/**
 * 精修阶段设置（S4 补齐，三页签）：
 * 项目设置（字幕字体/大小/颜色/描边/白边/位置 + 弹幕字体/偏移/显示 + 贴纸来源 + 区域框选）、
 * 画面尺寸（方向 / 缩放 / 主画面位置）、片头片尾（开关 + 素材 + 入出点裁剪）。
 * 从 PolishView 右栏三页签迁移；区域框选/落点通过 emit 与父级（PolishWorkbench/usePolishWorkbench）协作。
 */
import { computed, onMounted, ref } from 'vue'
import { saveProjectPatch, fetchVideoLibrary, fetchStickerSources } from '../../api/polish'
import { findFontInLibrary, fontLabelFor } from '../../polish/fonts'
import { toast } from '../../stores/toast'

const props = defineProps({
  pid: { type: [String, Number], required: true },
  dir: { type: String, required: true },
  cfg: { type: Object, default: null },
  fonts: { type: Array, default: () => [] },
  lanesOn: { type: Object, default: () => ({}) },
  ready: { type: Boolean, default: false },
  cfgError: { type: String, default: '' },
  fontsError: { type: String, default: '' },
  selectRegion: { type: String, default: '' },
  rectText: { type: String, default: '' },
  stickerCfg: { type: Object, default: () => ({ position_mode: 'auto', position: '50% 50%' }) },
  stickerPosPct: { type: String, default: '' },
  draftPosPct: { type: String, default: '' },
  pointEdit: { type: Boolean, default: false },
  stickerBusy: { type: Boolean, default: false }
})
const emit = defineEmits(['reload', 'toggle-lane', 'toggle-select', 'apply-select', 'clear-select',
  'toggle-sticker-mode', 'start-point-edit', 'cancel-point-edit', 'save-point-edit', 'reload-fonts'])
const tab = ref('project')
const SIDES = [{ key: 'intro', label: '片头' }, { key: 'outro', label: '片尾' }]
const ORIENTATIONS = [
  { value: 'landscape', label: '横屏 1920×1080' },
  { value: 'portrait', label: '竖屏 1080×1920' }
]

const subtitleFont = computed(() => props.cfg?.style?.subtitle?.font || '')
const danmakuFont = computed(() => props.cfg?.style?.danmaku?.font || '')
/** 读失败闸门：cfg 读失败 / 没读到 / 静默刷新失败（cfgError）时一个键都不许写。 */
const styleWriteBlocked = computed(() => !!props.cfgError || !props.cfg || !props.ready)
const subtitleSize = computed(() => {
  const v = props.cfg?.style?.subtitle?.size
  return typeof v === 'number' && Number.isFinite(v) ? v : 72
})
const subtitleSizeSet = computed(() => typeof props.cfg?.style?.subtitle?.size === 'number')
const subtitleColor = computed(() => props.cfg?.style?.subtitle?.color || '#dcbda0')
const dmOffset = computed(() => {
  const raw = props.cfg?.style?.danmaku?.offset_secs
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : -3
})
/** 库里能进正文下拉的字体（排除 emoji / .ttc / 未安装）；字幕与弹幕两个下拉共用这一份底表。 */
const libraryFontOptions = computed(() => {
  const opts = []
  for (const f of (props.fonts || [])) {
    if (f.installed === false || /\.ttc$/i.test(f.file || '') || f.emoji) continue
    const base = f.family && f.family !== f.id ? `${f.family}（${f.id}）` : (f.id || f.family)
    if (!base) continue
    opts.push({ value: f.id, label: f.is_default ? `${base}[默认]` : base })
  }
  return opts
})
const fontOptions = computed(() => {
  const opts = [...libraryFontOptions.value]
  const cur = subtitleFont.value
  if (!cur) { opts.unshift({ value: '', label: '未指定 · 用默认文字字体' }); return opts }
  if (opts.some((o) => o.value === cur)) return opts
  const hit = findFontInLibrary(props.fonts, cur)
  if (!hit) { opts.push({ value: cur, label: `${cur}（不在字体库）` }); return opts }
  const i = opts.findIndex((o) => o.value === hit.id)
  if (i >= 0) opts[i] = { ...opts[i], value: cur }
  else opts.push({ value: cur, label: fontLabelFor(props.fonts, cur) })
  return opts
})
const danmakuFontOptions = computed(() => {
  const opts = [...libraryFontOptions.value]
  const cur = danmakuFont.value
  if (!cur || opts.some((o) => o.value === cur)) return opts
  const hit = findFontInLibrary(props.fonts, cur)
  if (!hit) { opts.push({ value: cur, label: `${cur}（不在字体库）` }); return opts }
  const i = opts.findIndex((o) => o.value === hit.id)
  if (i >= 0) opts[i] = { ...opts[i], value: cur }
  else opts.push({ value: cur, label: fontLabelFor(props.fonts, cur) })
  return opts
})

// ---- 描边 / 白边 / 位置 ----
const STROKE_DEFAULT_WIDTH = 12
const STROKE_DEFAULT_COLOR = '#403c3b'
function toSixHex(c) {
  const s = String(c || '').trim()
  const m = s.match(/^#?([0-9a-fA-F]{3,8})$/)
  if (!m) return null
  let h = m[1]
  if (h.length === 3 || h.length === 4) h = [...h].map((ch) => ch + ch).join('')
  if (h.length === 8) h = h.slice(0, 6)
  if (h.length !== 6) return null
  return '#' + h.toLowerCase()
}
function parseStroke(raw) {
  if (typeof raw !== 'string') return null
  const m = raw.trim().match(/^(-?\d+(?:\.\d+)?)\s*px\s+(#[0-9a-fA-F]{3,8})$/)
  if (!m) return null
  const w = Number(m[1])
  if (!Number.isFinite(w) || w < 0) return null
  const c = toSixHex(m[2])
  if (!c) return null
  return { w, c }
}
const subtitleStrokeParsed = computed(() => parseStroke(props.cfg?.style?.subtitle?.stroke))
const subtitleStrokeWidth = computed(() => (subtitleStrokeParsed.value ? subtitleStrokeParsed.value.w : STROKE_DEFAULT_WIDTH))
const subtitleStrokeColor = computed(() => (subtitleStrokeParsed.value ? subtitleStrokeParsed.value.c : STROKE_DEFAULT_COLOR))
const strokeEditable = computed(() => !styleWriteBlocked.value && subtitleStrokeParsed.value !== null)
const outerRingOn = computed(() => String(props.cfg?.style?.subtitle?.outer_stroke ?? 'auto #ffffff').trim() !== '')
const subtitlePosSet = computed(() => {
  const v = props.cfg?.style?.subtitle?.position_pct
  return typeof v === 'number' && Number.isFinite(v)
})
const subtitlePosPct = computed(() => (subtitlePosSet.value ? props.cfg.style.subtitle.position_pct : 12))

function composeStroke(w, c) {
  const raw = Number(w)
  const width = Number.isFinite(raw) ? Math.max(0, Math.min(24, Math.round(raw))) : STROKE_DEFAULT_WIDTH
  return width + 'px ' + (toSixHex(c) || STROKE_DEFAULT_COLOR)
}

async function save(patch, okMsg) {
  if (styleWriteBlocked.value) { toast('配置未读到，已暂停保存', 'err'); return false }
  try {
    await saveProjectPatch(props.pid, props.dir, patch)
    if (okMsg) toast(okMsg)
    emit('reload')
    return true
  } catch (e) {
    toast(e.message || '保存失败', 'err')
    emit('reload')
    return false
  }
}
function onSubFont(e) { save({ subtitle_font: String(e.target.value || '') }, '字幕字体已保存') }
function onDanmakuFont(e) { save({ danmaku_font: String(e.target.value || '') }, '弹幕字体已保存') }
function onSubSize(e) {
  const raw = String(e.target.value ?? '').trim()
  const n = Number(raw)
  if (raw === '' || !Number.isFinite(n)) { e.target.value = String(subtitleSize.value); return }
  const next = Math.min(400, Math.max(8, Math.round(n)))
  e.target.value = String(next)
  save({ subtitle_size: next }, '字幕大小已保存')
}
function onSubColor(e) {
  const v = String(e.target.value || '').trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(v)) save({ subtitle_color: v }, '字幕颜色已保存')
}
function onSubStrokeColor(e) {
  const cur = subtitleStrokeParsed.value
  if (!cur) return
  save({ subtitle_stroke: composeStroke(cur.w, e.target.value) }, '描边颜色已保存')
}
function onSubStrokeWidth(e) {
  const cur = subtitleStrokeParsed.value
  if (!cur) return
  const n = Number(e.target.value)
  if (!Number.isFinite(n)) { e.target.value = String(cur.w); return }
  e.target.value = String(Math.max(0, Math.min(24, Math.round(n))))
  save({ subtitle_stroke: composeStroke(n, cur.c) }, '描边宽度已保存（成片侧为近似）')
}
function onOuterRingToggle(on) {
  save({ subtitle_outer_stroke: on ? 'auto #ffffff' : '' }, on ? '白边已开' : '白边已关')
}
function onSubPosInput(e) {
  const n = Number(e.target.value)
  if (Number.isFinite(n) && props.cfg) props.cfg.style.subtitle.position_pct = Math.min(50, Math.max(0, n))
}
function onSubPosChange(e) {
  const n = Number(e.target.value)
  if (!Number.isFinite(n)) return
  save({ subtitle_position_pct: Math.min(50, Math.max(0, n)) }, '字幕位置已保存')
}
function onSubPosType(e) {
  const raw = String(e.target.value ?? '').trim()
  const n = Number(raw)
  if (raw === '' || !Number.isFinite(n)) { e.target.value = String(subtitlePosPct.value); return }
  save({ subtitle_position_pct: Math.min(50, Math.max(0, n)) }, '字幕位置已保存')
}
async function restoreSubtitlePos() { await save({ subtitle_position_pct: null }, '字幕位置已恢复为未设置') }
function restoreSubtitleSize() { toast('字号无法精确回退（72 是默认值）；请手动改回 72') }

function onDmOffset(e) {
  const n = Number(e.target.value)
  if (!Number.isFinite(n)) { e.target.value = String(dmOffset.value); return }
  save({ danmaku_offset_secs: Math.min(10, Math.max(-10, n)) }, '弹幕偏移已保存')
}

// ---- 贴纸来源 ----
const stickerSources = ref([])
const stickerSourcesError = ref('')
const stickerSource = computed(() => props.cfg?.sticker_source || [])
const allStickerOptions = computed(() => {
  const known = new Set(stickerSources.value.map((s) => s.name))
  const extra = stickerSource.value.filter((n) => !known.has(n)).map((n) => ({ name: n, missing: true }))
  return [...stickerSources.value, ...extra]
})
async function loadStickerSources() {
  try {
    const r = await fetchStickerSources(props.pid, props.dir, '读取贴纸来源')
    stickerSources.value = r.sources || []
    stickerSourcesError.value = ''
  } catch (e) { stickerSourcesError.value = e.message || String(e) }
}
function toggleStickerSource(name) {
  const cur = stickerSource.value
  const next = cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name]
  save({ sticker_source: next }, '贴纸配置已保存')
}

// ---- 运镜强度（[style.camera] 七档；只暴露配置不改默认）----
const ZOOM_FIELDS = [
  { key: 'zoom_closeup', label: '特写', min: 1.0, max: 3.0 },
  { key: 'zoom_full', label: '全（原画）', min: 1.0, max: 3.0 },
  { key: 'zoom_close', label: '近景', min: 1.0, max: 3.0 },
  { key: 'zoom_micro', label: '微（句读微推）', min: 1.0, max: 3.0 },
  { key: 'zoom_mid', label: '中景', min: 1.0, max: 3.0 },
  { key: 'zoom_wide', label: '画中画', min: 0.05, max: 1.0 }
]
const ZOOM_DEFAULTS = { zoom_closeup: 2.0, zoom_full: 1.0, zoom_close: 1.5, zoom_micro: 1.06, zoom_mid: 1.3, zoom_wide: 0.55 }
function zoomValue(key) {
  const v = props.cfg?.style?.camera?.[key]
  if (Number.isFinite(v)) return v
  const d = ZOOM_DEFAULTS[key]
  return Number.isFinite(d) ? d : 1.0
}
function onZoomInput(key, e) {
  const n = Number(e.target.value)
  if (!Number.isFinite(n) || !props.cfg) return
  props.cfg.style = { ...(props.cfg.style || {}), camera: { ...(props.cfg.style?.camera || {}), [key]: n } }
}
async function onZoomCommit(key, e) {
  const n = Number(e.target.value)
  if (!Number.isFinite(n)) return
  const f = ZOOM_FIELDS.find((x) => x.key === key)
  const next = Math.min(f.max, Math.max(f.min, Math.round(n * 100) / 100))
  const camera = Object.fromEntries(ZOOM_FIELDS.map((x) => [x.key, zoomValue(x.key)]))
  camera[key] = next
  save({ camera }, f.label + '强度已保存（' + next.toFixed(2) + '）')
}

// ---- 画面尺寸 / 主画面位置 ----
const canvas = computed(() => props.cfg?.canvas || { orientation: 'landscape' })
const stageScale = computed(() => {
  const v = Number(props.cfg?.stage?.scale)
  return Number.isFinite(v) && v > 0 ? v : 1
})
function onOrientation(v) { save({ canvas: { ...(props.cfg?.canvas || {}), orientation: v } }, '画面方向已保存') }
function onStageScale(e) {
  const n = Number(e.target.value)
  if (!Number.isFinite(n)) return
  save({ stage: { ...(props.cfg?.stage || {}), scale: Math.min(4, Math.max(0.1, n)) } }, '缩放比例已保存')
}
const positionAxes = computed(() => ['position_x_pct', 'position_y_pct'].map((key) => {
  const st = props.cfg?._canvas?.stage || {}
  const pctRaw = Number(st[key])
  const pct = Number.isFinite(pctRaw) ? Math.max(0, Math.min(100, pctRaw)) : 50
  const free = Number(key === 'position_x_pct' ? st.free_x : st.free_y)
  const inert = Number.isFinite(free) && free === 0
  return { key, pct, inert, label: key === 'position_x_pct' ? '水平' : '垂直', text: Math.round(pct) + '%', hint: '该轴已贴满，放大后才能平移' }
}))
const showStageGeom = computed(() => positionAxes.value.some((a) => !a.inert) || stageScale.value !== 1)
function onAxis(key, e) { save({ stage: { ...(props.cfg?.stage || {}), [key]: Number(e.target.value) } }, '主画面位置已保存') }

// ---- 片头片尾 ----
const videoLibrary = ref([])
const ioBusy = ref(false)
const ioError = ref('')
const introOutro = computed(() => ({
  intro: { asset_id: '', in_sec: 0, out_sec: 0, ...(props.cfg?.intro_outro?.intro || {}) },
  outro: { asset_id: '', in_sec: 0, out_sec: 0, ...(props.cfg?.intro_outro?.outro || {}) }
}))
async function loadVideoLibrary() {
  try {
    const r = await fetchVideoLibrary(props.pid, props.dir, '读取视频素材库')
    videoLibrary.value = r?.videos || []
  } catch (e) { videoLibrary.value = []; ioError.value = '素材库读取失败：' + e.message }
}
function introOutroSpan(side) {
  const cur = introOutro.value[side]
  const asset = videoLibrary.value.find((v) => v.name === cur.asset_id)
  if (!asset || asset.duration == null) return '—'
  const inS = Math.max(0, Number(cur.in_sec) || 0)
  const outS = Number(cur.out_sec) > inS ? Math.min(Number(cur.out_sec), asset.duration) : asset.duration
  return (outS - inS).toFixed(1) + 's'
}
async function saveIntroOutro(side, next) {
  if (!props.ready || ioBusy.value) return
  ioBusy.value = true
  ioError.value = ''
  try {
    await saveProjectPatch(props.pid, props.dir, { intro_outro: { [side]: next } })
    emit('reload')
  } catch (e) { ioError.value = '片头/片尾保存失败：' + e.message } finally { ioBusy.value = false }
}
function onIntroOutroToggle(side, on) {
  const cur = introOutro.value[side]
  if (on) {
    const first = videoLibrary.value.find((v) => v.duration != null)
    if (!first) { ioError.value = '素材库里还没有可用的视频'; return }
    if (!cur.asset_id) saveIntroOutro(side, { asset_id: first.name, in_sec: 0, out_sec: 0 })
  } else if (cur.asset_id) saveIntroOutro(side, { asset_id: '', in_sec: 0, out_sec: 0 })
}
function onIntroOutroAsset(side, name) {
  const cur = introOutro.value[side]
  saveIntroOutro(side, { asset_id: name, in_sec: cur.in_sec, out_sec: cur.out_sec })
}
function onIntroOutroTrim(side, field, raw) {
  const cur = introOutro.value[side]
  const n = parseFloat(raw)
  const v = Number.isFinite(n) && n > 0 ? Number(n.toFixed(3)) : 0
  if (v === cur[field]) return
  saveIntroOutro(side, { ...cur, [field]: v })
}

onMounted(() => { loadStickerSources(); loadVideoLibrary() })
</script>

<style scoped>
.stage-settings { display: flex; flex-direction: column; gap: 8px; }
.ss-tabs { display: flex; gap: 4px; }
.ss-tabs .mini-btn { flex: 1 1 0; justify-content: center; padding: 4px 4px; font-size: 11.5px; }
.ss-pane { display: flex; flex-direction: column; gap: 6px; }
.ss-pane label { font-size: 12px; color: var(--ink-dim); }
.ss-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 6px; }
.ss-grid label { display: flex; flex-direction: column; gap: 2px; }
.ss-row { display: flex; gap: 6px; }
.ss-font-row { gap: 4px; }
.ck-line { display: flex; align-items: center; gap: 6px; }
.ck-line input[type="checkbox"] { width: auto; flex: none; margin: 0; }
.ss-opts { display: flex; flex-wrap: wrap; gap: 4px; }
.io-num { width: 4.5em; }
.ss-err { color: var(--red-deep); }
.hint { font-size: 12px; color: var(--ink-dim); }
</style>
