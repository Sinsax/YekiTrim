<template>
  <div class="export-mode">
    <div class="card mode-head">
      <div class="row spread">
        <b>导出与产物</b>
        <button class="btn btn-primary" data-cap="polish.export" :disabled="busy || rendering" @click="renderModal = true">导出成片</button>
      </div>
      <p class="hint">导出走 Dhampir 底座；同名自动加 _1/_2，不覆盖旧版本。</p>
    </div>

    <section class="card artifact-card" data-cap="polish.artifact">
      <div class="row spread">
        <b>产物</b>
        <span class="muted small">{{ artifacts.length }} 个文件</span>
      </div>
      <div class="art-body">
        <div class="art-list">
          <button
            v-for="f in artifacts"
            :key="f.name"
            class="art-row"
            :class="{ on: f.name === activeName }"
            type="button"
            @click="pickArtifact(f.name)"
          >
            <span class="mono art-name">{{ f.name }}</span>
            <span class="muted small">{{ f.kind === 'video' ? '成片' : '封面' }}</span>
          </button>
          <p v-if="!artifacts.length" class="hint">还没有产物：点右上「导出成片」。</p>
        </div>
        <div class="art-preview">
          <template v-if="active">
            <video v-if="active.kind === 'video'" :key="active.name" :src="activeUrl" controls class="art-video"></video>
            <img v-else :src="activeUrl" class="art-img" alt="">
            <a class="mini-btn" :href="activeUrl" :download="active.name">下载</a>
          </template>
          <div v-else class="empty small">选一个产物查看</div>
        </div>
      </div>
    </section>

    <section class="card title-card">
      <b>发布标题</b>
      <div class="row">
        <button type="button" class="mini-btn" :disabled="titleSyncing" title="把封面设计器里的标题（LLM 生成的那份）同步到这里" @click="syncTitleFromCover">{{ titleSyncing ? '同步中…' : '同步' }}</button>
        <input v-model="titleBase" class="fld-input flex-1" placeholder="标题" :disabled="!publishTitleLoaded" @keydown.enter.prevent="saveTitle">
        <button class="btn" :disabled="titleSaving || !publishTitleLoaded" @click="saveTitle">保存标题</button>
        <button class="mini-btn" type="button" @click="copyTitle">复制</button>
      </div>
      <div class="row">
        <label class="ck-line"><input v-model="useName" type="checkbox"> 主播名</label>
        <input v-model="pubName" class="fld-input flex-1" :disabled="!useName" :placeholder="namePlaceholder"
               title="主播名：空 = 跟随本项目；填了 = 只影响这条片段">
        <button type="button" class="mini-btn" :disabled="!nameHint || !publishTitleLoaded"
                title="把当前主播名写成本项目默认（跟随本项目的片段一起生效）"
                @click="saveNameToProject">写回本项目</button>
        <span class="muted small">{{ nameHint ? '【' + nameHint + '】' : '' }}</span>
      </div>
      <p class="hint">写入 output/publish_config.json 的 clips[].title；与封面标题是两回事。主播名：清空 = 跟随项目，关闭 = 本段不用。</p>
      <p v-if="titleErr" class="hint ss-err">{{ titleErr }}</p>
      <div class="row">
        <button v-if="isLocal" class="mini-btn" type="button" @click="openOutDir">打开输出目录</button>
        <span class="muted small">输出目录：{{ dir }}</span>
      </div>
    </section>

    <AppModal :show="renderModal" title="导出成片" @close="renderModal = false">
      <label>输出文件（项目内相对路径，留空用默认）</label>
      <input v-model="renderOutput" placeholder="vtuber-clip.mp4">
      <p class="hint mt-6">只接受项目内相对路径（同名自动改名）。</p>
      <p v-if="dhampirStatus && !dhampirStatus.ready" class="hint mt-6 ss-err">底座当前不可用：{{ dhampirProblems }}</p>
      <p v-else-if="dhampirStatus && dhampirStatus.ready" class="hint mt-6">底座就绪 ✓（画面归它、音轨仍由本仓混）</p>
      <p v-else class="hint mt-6">底座未就绪</p>
      <template #footer>
        <button class="btn btn-primary" :disabled="busy || rendering || renderBlocked" :title="renderBlockReason" @click="doRender">开始渲染</button>
        <button class="btn" @click="renderModal = false">取消</button>
      </template>
    </AppModal>
  </div>
</template>

<script setup>
/**
 * 精修「导出与产物」模式（S4）：渲染入口 + 产物清单/预览 + 发布标题。
 * 从 PolishView 的产物条 / 渲染弹窗拆出（简化：不含主播名三态 / 封面同步）。
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import AppModal from '../../components/AppModal.vue'
import { projectData } from '../../api/projectData'
import { runRender, fetchDhampirStatus, fetchProject, openPath } from '../../api/polish'
import { watchJob } from '../../api/jobs'
import { clipMediaUrl } from '../../utils'
import { toast } from '../../stores/toast'
import { localNoAuthKnown } from '../../stores/health'

const props = defineProps({
  pid: { type: [String, Number], required: true },
  dir: { type: String, required: true },
  clipName: { type: String, default: '' },
  clipEntry: { type: Object, default: null },
  busy: { type: Boolean, default: false }
})
const emit = defineEmits(['reload'])

const renderModal = ref(false)
const renderOutput = ref('')
const rendering = ref(false)

const renderedFile = computed(() => props.clipEntry?.rendered_file || null)
const artifacts = computed(() => {
  const list = props.clipEntry?.artifacts
  if (Array.isArray(list) && list.length) return list
  const out = []
  if (renderedFile.value) out.push({ name: renderedFile.value, kind: 'video', bytes: 0, mtime: 0 })
  if (props.clipEntry?.cover_file) out.push({ name: props.clipEntry.cover_file, kind: 'image', bytes: 0, mtime: 0 })
  return out
})
const activeName = ref('')
const active = computed(() => artifacts.value.find((f) => f.name === activeName.value) || null)
const activeUrl = computed(() => (active.value ? clipMediaUrl(props.pid, props.dir, active.value.name) : ''))
/** 用户手选过哪一行（与它所属的片段目录）：同一片段内产物刷新时不抢回默认项。 */
let pickedByUser = false
let pickedForDir = null
function pickArtifact(name) {
  if (name === activeName.value) return
  activeName.value = name
  pickedByUser = true
  pickedForDir = props.dir
}
watch([() => props.dir, artifacts], () => {
  const list = artifacts.value
  const keep = list.some((f) => f.name === activeName.value)
  if (keep && pickedByUser && pickedForDir === props.dir) return
  if (!list.length) { activeName.value = ''; return }
  // 默认 = 最新成片（rendered_file）→ 最新 video → 当前 cover → 最后一项。别退回"列表最后一项"。
  const latestVideo = [...list].reverse().find((f) => f.kind === 'video')
  const cover = list.find((f) => f.name === props.clipEntry?.cover_file)
  const pick = list.find((f) => f.name === renderedFile.value) || latestVideo || cover || list[list.length - 1]
  activeName.value = pick.name
  pickedByUser = false
  pickedForDir = null
}, { immediate: true })

let jobCloser = null
function closeJob() {
  try { jobCloser?.close?.() } catch { /* 订阅已结束 */ }
  jobCloser = null
}

async function doRender() {
  if (props.busy || rendering.value) return
  rendering.value = true
  try {
    const r = await runRender(props.pid, props.dir, renderOutput.value.trim())
    toast(r?.queued ? '已排队：轮到时自动开始' : '导出已启动')
    renderModal.value = false
    if (r?.id) {
      closeJob()
      jobCloser = watchJob(r.id, { onDone: () => { rendering.value = false; closeJob(); emit('reload') } })
    } else rendering.value = false
  } catch (e) {
    rendering.value = false
    toast(e.message || '导出失败', 'err')
  }
}

// ---- 发布标题 + 主播名三态（片段覆盖 / 跟随项目 / 不用）----
const titleBase = ref('')
const useName = ref(true)
const pubName = ref('')
const projectStreamer = ref('')
const publishTitleLoaded = ref(false)
const titleClip = ref('')
const savedPublishTitle = ref('')
const savedTitleCore = ref('')
let savedStreamer = null
const titleErr = ref('')
/** 空输入 = 跟随本项目；填了 = 这条片段自己的覆盖。 */
const followName = computed(() => !pubName.value.trim())
const nameHint = computed(() => (pubName.value.trim() || (useName.value ? projectStreamer.value : '')).trim())
const namePlaceholder = computed(() => (
  followName.value
    ? (projectStreamer.value ? '跟随本项目：' + projectStreamer.value : '跟随本项目（未设置）')
    : '这条片段自己的主播名（清空 = 跟随本项目）'
))
const nameTag = computed(() => (nameHint.value ? '【' + nameHint.value + '】' : ''))
const finalTitle = computed(() => {
  const tag = useName.value ? nameTag.value : ''
  const body = titleBase.value.trim()
  return tag ? body + tag : body
})
/**
 * 种子：用 clips 行的 publish_title_core / streamer_name / streamer_name_effective
 * （只有 `/project-data/clips` 的行有这些字段；polish 的条目只有产物状态）。
 * ⚠️ 同一片段里正在编辑（未保存）时，静默刷新不许覆盖用户输入（旧页 dirty 守卫）。
 */
function seedPublishTitle(entry) {
  const name = String(props.clipName || '')
  const dirty = publishTitleLoaded.value && name === titleClip.value
    && finalTitle.value.trim() !== savedPublishTitle.value
  if (dirty) return
  titleClip.value = name
  publishTitleLoaded.value = !!entry && !!name
  titleErr.value = ''
  titleBase.value = String(entry?.publish_title_core ?? entry?.meta?.title ?? entry?.title ?? '').trim()
  savedTitleCore.value = titleBase.value
  const override = entry?.streamer_name
  savedStreamer = override === undefined ? null : override
  pubName.value = (override === null || override === undefined) ? '' : String(override)
  useName.value = !(override === '') && String(entry?.streamer_name_effective || '').trim() !== ''
  if (override === null || override === undefined) {
    projectStreamer.value = String(entry?.streamer_name_effective || '').trim()
  }
  savedPublishTitle.value = String(entry?.publish_title || '').trim() || finalTitle.value.trim()
}
watch([() => props.clipEntry, () => props.clipName], ([entry]) => seedPublishTitle(entry), { immediate: true })
const titleSaving = ref(false)
async function saveTitle() {
  if (!props.clipName || !publishTitleLoaded.value) return false
  const core = titleBase.value.trim()
  const streamer = !useName.value ? '' : (pubName.value.trim() ? pubName.value.trim() : null)
  if (core === savedTitleCore.value && streamer === savedStreamer) return true
  titleSaving.value = true
  titleErr.value = ''
  try {
    await projectData.setClipTitle(props.pid, props.clipName, core, streamer)
    savedTitleCore.value = core
    savedStreamer = streamer
    savedPublishTitle.value = finalTitle.value.trim()
    toast('发布标题已保存')
    emit('reload')
    return true
  } catch (e) {
    titleErr.value = '保存失败：' + (e.message || e)
    toast(titleErr.value, 'err')
    return false
  } finally {
    titleSaving.value = false
  }
}
/** 写回本项目：把当前主播名设成项目默认（detection.vtuber_name），本条恢复跟随。 */
async function saveNameToProject() {
  const v = nameHint.value
  if (!v) return
  titleErr.value = ''
  try {
    await projectData.patchConfig(props.pid, { detection: { vtuber_name: v } })
    projectStreamer.value = v
    pubName.value = ''
    await saveTitle()
    emit('reload')
    toast('已写回本项目')
  } catch (e) {
    titleErr.value = '写回本项目失败：' + (e?.message || String(e))
  }
}
const titleSyncing = ref(false)
async function syncTitleFromCover() {
  if (titleSyncing.value) return
  if (!publishTitleLoaded.value || !props.clipName) { toast('标题还没加载完，稍后再试'); return }
  titleSyncing.value = true
  try {
    const c = await fetchProject(props.pid, props.dir)
    const lines = (c?.cover?.title_lines || []).map((s) => String(s ?? '').trim()).filter(Boolean)
    if (!lines.length) { toast('封面还没有标题 —— 先在封面设计器里生成或填写'); return }
    titleBase.value = lines.reduce((acc, line) => {
      if (!acc) return line
      const gap = /[A-Za-z0-9]$/.test(acc) && /^[A-Za-z0-9]/.test(line) ? ' ' : ''
      return acc + gap + line
    }, '')
    await saveTitle()
    if (!titleErr.value) toast('已同步封面标题')
  } catch (e) {
    toast('同步失败：' + (e.message || e), 'err')
  } finally {
    titleSyncing.value = false
  }
}
function copyViaSelection(text) {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.top = '0'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  const ok = document.execCommand('copy')
  ta.remove()
  return ok
}
async function copyTitle() {
  const t = finalTitle.value.trim()
  if (!t) return
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(t); toast('已复制'); return } catch {}
  }
  try {
    if (!copyViaSelection(t)) throw new Error('浏览器拒绝了复制命令')
    toast('已复制')
  } catch (e) { toast('复制失败，请手动选中文本复制：' + (e.message || e), 'err') }
}

// ---- 底座就绪位 / 打开输出目录 ----
const dhampirStatus = ref(null)
const dhampirProblems = computed(() => (dhampirStatus.value?.problems ?? []).map((p) => String(p).split('（')[0]).join('；'))
const renderBlocked = computed(() => !!(dhampirStatus.value && !dhampirStatus.value.ready))
const renderBlockReason = computed(() => (renderBlocked.value ? '底座未就绪：' + (dhampirProblems.value || '原因见导出弹窗里的提示') : ''))
const isLocal = localNoAuthKnown()
async function loadDhampirStatus() {
  try { dhampirStatus.value = await fetchDhampirStatus(props.pid, props.dir) } catch { /* 拿不到不挡 */ }
}
async function openOutDir() {
  try { await openPath(props.dir) } catch (e) { toast(e.message || '打开目录失败', 'err') }
}
onMounted(loadDhampirStatus)
watch(() => props.dir, () => {
  // 换片段：上一段填的输出文件名 / 弹窗 / 底座结论都属于上一个片段。
  renderModal.value = false
  renderOutput.value = ''
  dhampirStatus.value = null
  loadDhampirStatus()
})
onUnmounted(closeJob)
</script>

<style scoped>
.export-mode { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.mode-head { display: flex; flex-direction: column; gap: 4px; padding: 10px 14px; }
.artifact-card { padding: 12px 14px; }
.art-body { display: flex; gap: 12px; margin-top: 8px; min-height: 160px; }
.art-list { flex: 0 0 220px; display: flex; flex-direction: column; gap: 2px; max-height: 300px; overflow: auto; }
.art-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; width: 100%;
  padding: 5px 7px; border: 1px solid transparent; border-radius: var(--r-sm); background: transparent;
  text-align: left; cursor: pointer; }
.art-row:hover { background: var(--bg-soft); }
.art-row.on { background: var(--main-soft); border-color: var(--main); }
.art-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.art-preview { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.art-video { max-width: 100%; max-height: 300px; border-radius: var(--r-sm); background: #000; }
.art-img { max-width: 100%; max-height: 300px; border-radius: var(--r-sm); }
.title-card { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; }
.hint { font-size: 12px; color: var(--ink-dim); }
.ss-err { color: var(--red-deep); }
</style>
