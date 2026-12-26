// 布局不变式（2026-10）。它不查"算法漂移"，而是把**本轮真踩过的坑**钉成静态判据。
//
// 每一条都对应一次"构建通过、两条门禁全绿、而界面已经坏了"：
//
//  ①（L3 改写；2026-11-27 砍到 **5 列**：链路/用哪支/温度/输出上限/推理 —— 测试与状态列已删）**「按链路覆盖」是一张 5 列表格**
//     （链路/接口/模型/温度/输出上限/推理/测试/状态），
//     且**窄屏横滚**（`min-width:640px`）而不是把格子压扁。
//     历史：L3 之前它是 `.llm-cols` 两栏网格 —— 用户口径"各占 50%"，而两栏里并排的滑块会被压到
//     **59px**（1280px 下只剩 41px，刻度根本看不见）。现在一列一义，滑条不再进表格格子，所以
//     "两栏等宽 / 滑块跨满整行"这两条判据随结构一起退场，换成"表格列定义 + 横滚兜底"。
//  ②（2026-11-27 改口）**数字列直接是滑块 + 数字框**，"点开才可编辑"那套已删。
//     静态判据：LlmLinkTable 里必须真有 `isEditing(...)` 分支 + `@click="open(...)"` 入口。
//     没有它 = 一开始就是满屏输入框，"一眼看出哪条链路被改过"就不成立了。
//  ③ `.ov-cols` 必须有**单栏态**（"只看一边"）：点那个按钮要真的只剩一栏占满整行。
//  ④ **模型行只留 id + 显示名**（额外参数/能力手填/档位 2026-11-27 全删）。
//  ⑤ 模板里用到的**关键标识符必须在 `<script setup>` 里定义过**。Vue 对未定义变量**不报错**
//     （渲染成 undefined）：`doctorProblem` 就是这么漏掉的 —— `:style="{ order: doctorProblem ? -1 : 99 }"`
//     恒取 `99`，"运行状况"永远沉底，界面上看不出任何异常。
//
//  ⑥ 区域选框的坐标系：`layout` 里的区域百分比是 **`sr`（主画面矩形）** 的百分比，而拖拽是在
//     **舞台**里进行的 —— 编辑端必须"存盘走 `stageToSrRect`、显示走 `srToStageRect`"，
//     且**点选落点不许跟着换算**（`[sticker] position` 是另一个键、另一套基准）。
//     漏掉任一半，只要 `sr ≠ 整块画布` 存下来的区域就不是用户画的那一块，而且**不报错**。
//
//  ⑦ 主画面位置的**两轴**滑杆（2026-10-05 xy 改版）：合成一条 `position_pct` 就会丢掉一整个轴；
//     而**贴满的那条轴没有余量**（`free_* == 0`）—— 不置灰 + 不写原因，用户拖了没反应只能猜。
//     判据还必须钉住「放大后位置组要出现」：整组只按 `!sameRatio` 藏起来的话，`scale>1` 的裁切取景
//     在同比工程里**根本没有入口**。
//
//  ⑧ 「哪一类渲不渲染」= 时间轴每条轨道前那枚**眼睛**（`[stage.lanes]`，2026-10-06）：
//     眼睛的亮灭**只读 Rust 注入的 `_lanes`**（默认值只住 `ProjectFile::lane_default` 一处），
//     前端自己再推一遍默认必然两边不一致、而且不报错；开关落盘必须走 `[stage.lanes]`
//     （写成 `[stage] camera = false` 这种平铺键会静默存不进去 —— PUT 是逐字段白名单）。
//
//  ⑯ 每条**内容轨**一枚眼睛，结构轨（分段/屏蔽）**没有** —— 给它补一枚"看着有作用、
//     其实什么也不管"的按钮，比没有更糟。
//
//  ⑰ 轨道名可点 = **这一条轨道的设置**，与时间轴块的属性面板**互斥**共用一列；
//     `#tl-props-host` 是 Teleport 目标，必须是**空容器**（往里面塞页面自己的子节点会被 patch 顶掉）。
//     右栏那两块（生成与导出 / 画面构成）合并成一块后不许再有页签（`genTab`）。
//
//  ⑱ 弹幕**没有独立泳道**（用户早前明确不加泳道）⇒ 它的显示开关与字体住「字幕 / 弹幕」轨的面板里；
//     而弹幕字体同时决定**丈量宽度**（滚动时长按宽度算）—— 量宽与渲染必须同一个族，
//     三处（预览 DOM / 模板 canvas / 转译器 ASS）都要读它。⚠️ `.dm` / `.cap` 必须写
//     `font-family:inherit`：`app.css` 的 `*{font-family:var(--font)}` 是**直接命中**，会压过
//     父层的内联字体栈（继承值永远输给本元素的任何声明）—— 不写就是"字体设置一点用没有"，
//     静默、无报错。
//     ⚠️ **空值的口径（2026-10 第二轮变更）**：`[style.danmaku] font` 为空 = **出厂默认文字字体**
//     （`Noto Sans SC`，= Rust `default_font()`），**不是**"跟随字幕那条字体栈"。旧口径有三个真问题：
//     ① 字幕那栏存的是**族名**、弹幕这栏存的是**库 id**，格式本就不同（拿族名当 id 用）；
//     ② 于是弹幕看起来和字幕一模一样，而用户预期是"默认那支"；
//     ③ **真出片通道（底座转译器）从不实现这一档**（填 `'Sans'`）⇒ 预览是字幕那支、
//        成片是 `Sans`，**不一致且不报错**。所以判据钉"三处都退到同一个常量"。
//
//  ⑨ 「打开输出目录」只在本机渲染（服务端模式那里也没有这个端点）。
//
//  ⑩ 面板类快捷键**不许在输入框里抢键**（2026-10-05 用户报：封面设计器里在标题文本框按 Delete，
//     一个键把**整个文本图层**删了）。判据是**行为**级：把 `utils.isEditableKeyEvent` 抽出来喂
//     假事件，并钉住四处调用点都真的过它 —— 少一处就是一类静默事故。
//
//  ⑪ 动图贴纸的「已加载」必须绑**引擎代**（2026-10-05 用户报：贴纸在 Dhampir 预览里不显示，
//     强刷新才回来）。底座 `dhampir_project_open` 里有 `clear_animations()`，而宿主那边
//     `animLoaded` 按 uri 继承、加载函数又短路"同素材不重传" ⇒ 每次热重载（每次编辑都会有一次）
//     引擎手里的动图被清掉而宿主不再交字节。判据：两项短路都带 `animGen === dhampirAnimGen`，
//     且**每个** `open()` 与 `attach()` 之后都 +1。
//
//  ⑫ 剪切按钮的文案必须按**这一条片段自己**的任务（2026-10-05 用户报：切一条，「所有都是排队」）。
//     服务端 `cut_one` 必持 `p{pid}:out`/`p{pid}:idx` ⇒ 拿项目级键当判据就会让满墙卡片一起变样。
//     判据钉三件事：走 `cutLabel`、按 `clipKey`+`cut_one` 过滤、在跑优先于排队。
//     （「一键全切」刻意**不带** clip 键 ⇒ 不会点亮整墙，这条口径与用户一致。）
//
//  ⑬ `/api/jobs` 的轮询要**空闲降频**（2026-10-05 用户要求），但**空闲间隔必须 < `SNAPSHOT_TTL_MS`**：
//     `busyOn` 的按钮门控靠快照新鲜度，间隔逼近 TTL 会让 `stale` 在边界抖动（门控时灵时不灵）。
//     钉两件事：两个档位常量都在、间隔按「有在跑的任务且页面可见」选、定时器链在 stop 里清干净。
//
//  ⑮ 屏蔽区间的跳转：`source_in` 是**素材帧号**，而工程网格可能被抬到 30fps ——宿主混用就是“经过屏蔽时声音和视频全乱”。
//
// 为什么是静态脚本而不是浏览器测试：本仓 `webui/scripts/` 的 7 个契约脚本都是**零依赖、不 import
// 应用模块、不需要起服务**的源码文本判据（见 webui/AGENTS.md 的口径）。要跑真几何断言得同时起
// 服务 + Chrome，那会把本地门禁变成"要环境才能跑"。所以这里只钉**源码级**的不变式；
// 真正的渲染几何（滑条到底多少 px）仍要靠 CDP 探针，本脚本的注释里留了实测数字。
//
// 运行：node webui/scripts/check-layout-invariants.mjs
// 退出码非 0 = 有不变式被破坏。**每条都带"变异自证"**：改坏源码后判据必须翻面（否则它只是空转）。

// ═══════════════════════════════════════════════════════════════════════════
// S5 旧页判据迁移账（2026-12-25，S5c）：旧 views/{PolishView,PrepareView,ProjectSlicesView}.vue
// 已在 S5 删除，判据不许只删不补。逐条去向：
//   · ① RULES / ② CRITICAL_BINDINGS 的消费循环：S5 曾把循环一起删掉（数组还在、门禁空转）→ 已恢复，
//     并给三个新 stage 页补了关键标识符绑定（解构出的名字也算定义）。
//   · ⑥ 区域选框坐标系 / ⑪ 动图引擎代 / ⑫ 剪切文案 / ⑬ jobs 轮询 / ⑮ 屏蔽换算 / ㉓ 字幕搜索缩放 /
//     ㉑ 项目列表排序 / ㉚ 总览搜索：锚点没变 → 原样恢复。
//   · ⑦ 主画面位置两轴 → PolishStageSettings「画面尺寸」；⑧ lane 开关 → usePolishWorkbench 的
//     lanesOn/toggleLane；⑨ 打开输出目录 → PolishExportMode；⑩ 键盘闸 → usePrepareWorkbench；
//     ⑲ 换片段不重挂 → usePolishWorkbench 的 silent switch + resetClipUiState；
//     ⑳/㉔/㉕/㉖/㉙ → stages/slices/ManualSlice 与 stages/prepare/PrepareWorkbench；
//     ㉗ LLM → dock 的「LLM 预设」页签（PolishLlmPreset）；㊴ 字体注册 → usePolishWorkbench。
//   · ⑰ 旧 `.right-col` / `.side-tabs` / `#tl-props-host` / 三组 lane-group 面板 / 任务栏塞进
//     时间轴右上角 / 「右栏只有一块卡片」等布局判据：随旧 PolishView 整体删除，**已过时**——
//     新壳是 StageWorkbench 的 rail/main/dock/taskbar 四槽 + dock 三页签（属性/阶段设置/LLM 预设）
//     + 独立 StageTaskBar，旧 DOM 不再存在。等价新判据见 ⑰（dock 三页签 v-show、空 #polish-props-dock、
//     EditorHost 显式 props-target、阶段设置三页签）。
//   · ⑱ 旧「弹幕设置 .sw-toggle 自己就是开关」：新阶段设置改成 checkbox + emit toggle-lane（⑱ 已改写）。
//   · ㉗ 旧「LLM 在右栏项目设置页签、排在渲染导出上面」：新 IA 把 LLM 独立成 dock 页签、导出是
//     中区 mode 页签 → 位置判据改写为「dock 有 LLM 预设页签且阶段设置里没有」。
//   · S5c 已补两个迁移缺口（原先注释为风险，现已接回并加判据）：
//     ㉕ ManualSlice 新增 sliceBands 多段色带（全部段 + 同一套 segColor + 当前段高亮 + 点选换段）；
//     ㉘ PolishRail「N 段」chip 的 title 补回 rangesHint（clipRow 带 ranges）。
// ═══════════════════════════════════════════════════════════════════════════

import { readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

let failed = 0
function check(label, actual, expected) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    console.log(`  ok   ${label}`)
  } else {
    failed++
    console.log(`  FAIL ${label}`)
    console.log(`         实得: ${JSON.stringify(actual)}`)
    console.log(`         期望: ${JSON.stringify(expected)}`)
  }
}

// 2026-11-25 整改后 server 侧那两个巨型文件都拆成了目录（api/project_data/*.rs 等）：
// 目录就按文件名顺序拼接全部 .rs —— 判据是「在这些源码里能 grep 到」。
const read = async (p) => {
  const abs = join(root, p)
  if (!(await stat(abs)).isDirectory()) return readFile(abs, 'utf8')
  const names = (await readdir(abs)).filter((n) => n.endsWith('.rs')).sort()
  const parts = await Promise.all(names.map((n) => readFile(join(abs, n), 'utf8')))
  return parts.join('\n')
}
// S6：PolishPreview 的三层（贴纸 / 文字元素 / 字幕）搬进 components/polish/preview/*.vue ——
// 判据按**父 + 三子层源码并集**读（正则与变异自证原样保留，只改读法）。
const previewLayers = ['PreviewStickerLayer.vue', 'PreviewTextLayer.vue', 'PreviewCaptionLayer.vue']
const readPreview = async () => [
  await read('webui/src/components/' + 'PolishPreview.vue'),
  ...(await Promise.all(previewLayers.map((n) => read('webui/src/components/polish/preview/' + n)))),
].join('\n')
const settings = await read('webui/src/views/SettingsView.vue')
// L3 起的五块 IA：①② 两条判据钉在链路表格组件上（它才是"点开才编辑"的实现处）
const llmLinkTable = await read('webui/src/components/llm/LlmLinkTable.vue')
const llmModelList = await read('webui/src/components/llm/LlmModelList.vue')
const overview = await read('webui/src/components/HomeClipsOverview.vue')
const workbench = await read('webui/src/views/WorkbenchView.vue')
const modelList = await read('webui/src/components/ModelList.vue')
const utilsJs = await read('webui/src/utils.js')
const coverDesigner = await read('webui/src/components/CoverDesigner.vue')
// S6：属性面板整块搬进 TimelinePropsPanel（同源子组件）—— 判据读**父 + 子两份源码**的并集，
// 正则与变异自证原样保留（只改读法，不删判据）。
const timelineEditor = (await read('webui/src/components/TimelineEditor.vue')) + '\n'
  + (await read('webui/src/components/polish/timeline/TimelinePropsPanel.vue'))
  + '\n' + (await read('webui/src/components/polish/timeline/TimelineLaneTracks.vue'))
const clipsSection = await read('webui/src/components/ProjectClipsSection.vue')
const previewVue = await readPreview()
const jobsStore = await read('webui/src/composables/useJobs.js')
const jobsApiJs = await read('webui/src/api/jobs.js')
const engineJs = await read('webui/src/polish/engine.js')
const templateHtml = await read('crates/yekitrim-polish/templates/index.html')
// ⚠️ 出片**真路径**（底座 Dhampir 工程由它转译出来）—— ⑱ 要钉它与预览/模板同口径。
const translator = await read('tools/polish-to-dhampir.mjs')
// S5：旧 views/{PolishView,PrepareView,ProjectSlicesView}.vue 已删 —— 新页源码从这里读。
const polishWorkbench = await read('webui/src/stages/polish/PolishWorkbench.vue')
const polishSettings = await read('webui/src/stages/polish/PolishStageSettings.vue')
const polishWorkbenchJs = await read('webui/src/stages/polish/usePolishWorkbench.js')
const polishRail = await read('webui/src/stages/polish/PolishRail.vue')
const editorHost = await read('webui/src/stages/polish/EditorHost.vue')
const polishExportMode = await read('webui/src/stages/polish/PolishExportMode.vue')
const polishLlmPreset = await read('webui/src/stages/polish/PolishLlmPreset.vue')
const prepareWorkbench = await read('webui/src/stages/prepare/PrepareWorkbench.vue')
const prepareWorkbenchJs = await read('webui/src/stages/prepare/usePrepareWorkbench.js')
const sliceWorkbench = await read('webui/src/stages/slices/SliceWorkbench.vue')
const sliceMain = await read('webui/src/stages/slices/SliceMain.vue')
const manualSlice = await read('webui/src/stages/slices/ManualSlice.vue')
const assetLibrary = await read('webui/src/stages/polish/AssetLibrary.vue')

/** 每条：label + 判据 + **怎么改坏它**（用于自证判据不是空转的）。 */
const RULES = [
  {
    // L3：链路覆盖从"两栏网格"改成表格（一列一义）。判据 = 表头各列都在 + 窄屏横滚兜底。
    // ⚠️ 2026-11-26 加「测试」列：每行要能按**自己的**接口+模型验一次（只测默认模型不够）。
    // ⚠️ 2026-11-27 接口 + 模型合并成「用哪支」一列 ⇒ 8 列变 7 列；**接口列必须消失**
    //    （负向判据：它一回来就说明又分成两个下拉选了）。
    label: '「按链路覆盖」是 5 列表格（用哪支/温度/输出上限/推理）且窄屏横滚',
    why: '金额/参数挤在窄列里就不可读 —— 必须给 min-width 让它横滚而不是压扁',
    hit: (s) =>
      /class="lt-tbl"/.test(s)
      && /min-width:\s*760px/.test(s)
      && /<th class="lt-c-link">链路<\/th>/.test(s)
      && /<th class="lt-c-model">用哪支<\/th>/.test(s)
      && /<th class="lt-c-reason">推理<\/th>/.test(s)
      && !/lt-c-test/.test(s)
      && !/lt-c-state/.test(s)
      && !/lt-c-prov/.test(s),
    break: (s) => s.replace('min-width:760px', 'min-width:0')
  },
  {
    // 2026-11-27：三个独立字段（provider / model / 链路）会被配成非法组合，
    // 而 problems() 不查"这支模型属不属于这个接口" ⇒ 把配对下沉到选项值里，界面上选不出错配。
    label: '「用哪支」一个下拉：选项值 = `接口|模型`（配对由界面保证）',
    why: '接口与模型分成两个下拉时，A 家的模型能选给 B 家（后端不校验，跑起来才 404）',
    hit: (s) =>
      /function pickModel\(/.test(s)
      && /<optgroup/.test(s)
      && /:value="p\.id \+ '\|' \+ m\.id"/.test(s),
    break: (s) => s.replace(`:value="p.id + '|' + m.id"`, ':value="m.id"')
  },
  {
    // L3：用户口径"点开才可编辑"—— 灰字态与编辑态必须是两条分支，且入口是 @click="open(...)"。
    label: '温度/输出上限是「滑块 + 数字框」，直接可改（不再点开才编辑）',
    why: '用户 2026-11-27："链路部分凡是数字显示的设置都改为滑块+数字的方式"',
    hit: (s) =>
      /class="lt-sl"/.test(s)
      && /type="range"/.test(s)
      && /class="lt-num"/.test(s)
      && !/function open\(/.test(s)
      && !/isEditing\(/.test(s),
    break: (s) => s.replaceAll('type="range"', 'type="hidden"')
  },
  {
    // 2026-10-06 用户口径变更：「未导出和已导出改成类似切片的那种筛选 tag，**所有切片都显示在一个区域内**」——
    // 原先那条「`.ov-cols` 必须有单栏态」测的是**两栏并排 + 只看一边**，那套已经被筛 tag 取代。
    // 现在要钉的是相反的事：**卡片墙只能有一面**，两栏结构不许回来（回来就又是两个滚动区）。
    label: '切片总览只有一面卡片墙（筛选 tag 取代了未导出/已导出两栏）',
    why: '用户要求"所有切片都显示在一个区域内"——两栏各自滚动会让"找一条片段"要在两个区里分别翻',
    hit: (s) => {
      const walls = (s.match(/class="ov-wall"/g) || []).length
      return walls === 1 && !/class="ov-cols"/.test(s) && /OV_FILTERS/.test(s)
    },
    // 变异：把两栏结构加回来（`ov-cols` 一出现就该判翻面）
    break: (s) => s.replace('<div v-if="shownClips.length"', '<div class="ov-cols"><div v-if="shownClips.length"')
  },
  {
    // 2026-10-06：两栏结构（`.ov-cols` / `.ov-sec-done` 的竖虚线）已随筛选 tag 一起删除 ——
    // 那条"单栏时撤掉竖虚线"的判据随之作废（它测的节点不再存在）。
    // 取而代之的判据：**搜索框必须真的存在且能锁到三处**（标题/字幕/弹幕）——
    // 用户口径里的"关键词可以锁到标题，字幕，弹幕"，缺一个就是没做完。
    label: '切片总览的搜索能锁标题/字幕/弹幕三处',
    why: '用户点名要"关键词可以锁到标题，字幕，弹幕"——少一处等于功能没做全',
    hit: (s) =>
      /v-model="query"/.test(s)
      && /\{ key: 'title', label: '标题'/.test(s)
      && /\{ key: 'subtitle', label: '字幕'/.test(s)
      && /\{ key: 'danmaku', label: '弹幕'/.test(s),
    break: (s) => s.replace("{ key: 'danmaku', label: '弹幕'", "{ key: 'x', label: '弹幕'")
  },
  {
    // 2026-11-26：全局 extra_params 取消 ⇒ 编辑框搬进「每个模型」的展开区（LlmModelList）。
    // 用户原口径仍是"太矮就根本看不清有什么内容"，这里钉模型级那个 JSON 框的高度。
    label: '模型行只留 id + 显示名（额外参数 / 能力手填 / 档位已删）',
    why: '用户 2026-11-27："模型配置还是只保留基础的配置吧，因为很多参数都在链路那边有了"',
    hit: (s) =>
      /class="ml-input"/.test(s)
      && !/ml-extra/.test(s)
      && !/catalog:\s*m\.caps/.test(s)
      && !/LEVEL_VOCAB/.test(s),
    break: (s) => s + '\n<textarea class="mono ml-extra" rows="6"></textarea>\n'
  },
  {
    label: 'ModelList 的下载按钮按 canDownload 门控（下载是 admin-only）',
    why: '这个组件挂在**人人可见的首页**上，而 POST /api/models/download 服务端回 403（仅管理员）',
    hit: (s) => /v-if="!m\.installed && canDownload"/.test(s) && /canDownload\s*=\s*computed/.test(s),
    break: (s) => s.replace('v-if="!m.installed && canDownload"', 'v-if="!m.installed"')
  }
]

/** 关键标识符：模板里用到 + `<script setup>` 里必须定义过。 */
const CRITICAL_BINDINGS = [
  // 2026-11-15：doctorProblem/doctorIssues 随「运行状况」卡并入 SetupChecklist 删除；
  // 这张卡换成钉新的模板关键标识符（setupReady 管两块卡显隐、doctorError 要传进检查项照实报）。
  ['webui/src/views/WorkbenchView.vue', workbench, ['loadDoctor', 'doctorError', 'setupReady']],
  ['webui/src/components/HomeClipsOverview.vue', overview, ['ovFilter', 'OV_FILTERS', 'searchIn', 'query', 'shownClips']],
  ['webui/src/views/SettingsView.vue', settings, ['localNoAuth', 'visibleSections']],
  ['webui/src/components/ModelList.vue', modelList, ['canDownload']],
  // 识别页「处理流程」卡（2026-11-15 布局重构）：模板直接渲染这些标识符，
  // 漏一个 import 就是静默空白 —— statusClass 真的漏过（chip 渲染成无样式 span）。
  // 文字动效那组控件（2026-10-13）。⚠️ **Vue 对模板里未定义的标识符不报错**，
  // 而是渲染成空白 —— 症状是"面板里少了一行，没有任何报错"。这里逐个钉住。
  // S5 新页：模板里直接渲染的关键标识符（Vue 对未定义变量不报错，渲染成空白）。
  ['webui/src/stages/polish/PolishWorkbench.vue', polishWorkbench, ['dockTab', 'mode', 'MODE_TABS', 'clipEntry', 'pointLabel']],
  ['webui/src/stages/prepare/PrepareWorkbench.vue', prepareWorkbench, ['stageRows', 'stageSel', 'busy', 'fmtSecs']],
  ['webui/src/stages/slices/SliceWorkbench.vue', sliceWorkbench, ['scopeKeys', 'cutting', 'showCutting']]

]

console.log('\n① 布局不变式（每条都做变异自证）')
for (const r of RULES) {
  const sources = {
    label: r.label,
    hit: r.hit(settings) || r.hit(overview) || r.hit(modelList) || r.hit(llmLinkTable) || r.hit(llmModelList)
  }
  check(r.label, sources.hit, true)

  // 变异自证：改坏**命中的那份**源码，判据必须翻面
  const all = [settings, overview, workbench, modelList, llmLinkTable, llmModelList]
  const idx = all.findIndex((s) => r.hit(s))
  const broken = r.break(all[idx])
  const stillHits = broken !== all[idx] && (r.hit(broken) || (idx !== 0 && r.hit(settings)))
  check(`[变异] ${r.label} → 判据翻面`, stillHits, false)
  if (broken === all[idx]) {
    failed++
    console.log(`  FAIL [变异] ${r.label}：变异没生效（break() 没改到东西）—— 这条自证是空转的`)
  }
}

console.log('\n② 模板标识符必须在 <script setup> 里定义过（Vue 对未定义变量不报错）')
/** 定义判据（含 S5 新页的 `const { a, b } = useX()` 解构）。变异自证必须与它同源。 */
function nameDefined(script, n) {
  return new RegExp(`(const|let|function)\\s+${n}\\b`).test(script)
    || new RegExp(`\\b${n}\\s*[:=]`).test(script)
    || new RegExp(`import\\s*\\{[^}]*\\b${n}\\b[^}]*\\}`).test(script)
    || new RegExp(`const\\s*\\{[^}]*\\b${n}\\b[^}]*\\}`).test(script)
}
for (const [file, src, names] of CRITICAL_BINDINGS) {
  const script = src.slice(src.indexOf('<script'))
  const tpl = src.slice(0, src.indexOf('<script'))
  for (const n of names) {
    const usedInTpl = tpl.includes(n)
    const defined = nameDefined(script, n)
    check(`${file.split('/').pop()} · ${n}（必须定义过）`, defined, true)
    check(`${file.split('/').pop()} · ${n}（模板用到就必须定义）`, !usedInTpl || defined, true)
  }
  const n = names[0]
  // 变异：const/function 声明与解构绑定都改掉名字 —— 用 nameDefined 复核（否则解构名永远打不红）。
  // 把该名字的**全部** token 改掉（含 import 绑定 / 解构），再喂同一个 nameDefined 复核。
  const mutated = script.replace(new RegExp(`\\b${n}\\b`, 'g'), n + 'X')
  check(`[变异] ${file.split('/').pop()} · ${n} 改掉定义 → 判据翻面`, nameDefined(mutated, n), false)
}

// ── ⑥ 区域选框的坐标系：`layout` 是 **`sr`（主画面矩形）百分比**，编辑端必须做两次换算 ──
// 判据缺口 #7（`docs/plan/polish-preview-bugs-2026-10-05.md` §④）：拖拽在**舞台**里进行，
// 而 `layout.<区域>.top_left/bottom_right` 的基准是 **`sr`**（源帧经画面构成摆到画布上的那一块）
// —— 两个渲染端（模板 canvas / engine）+ 转译器 + Rust `process::placement` 都按 `sr` 读。
// 编辑端过去把舞台百分比**直接**写盘：只要 `sr ≠ 整块画布`（源比例≠画布 / `scale≠1` /
// `padding≠0`），存下来的区域与画面所指的位置就不是同一块，**而且不报错**（用户报的
// "区域与落点对不上"）。这里钉三件事：①存盘走 `stageToSrRect`；②显示走 `srToStageRect`；
// ③**点选落点仍用舞台坐标** —— `[sticker] position` 是另一个键、另一套基准（盒子中心），
// 所以 `pctAt` 里**不许**出现这两个换算（把两个换算合并就会把落点一起改错）。
{
  const preview = await readPreview()
  const fnBody = (name) => {
    const i = preview.indexOf(`function ${name}(`)
    if (i < 0) return ''
    let j = preview.indexOf('{', i)
    let depth = 0
    for (; j < preview.length; j++) {
      if (preview[j] === '{') depth++
      else if (preview[j] === '}') { depth--; if (!depth) return preview.slice(i, j + 1) }
    }
    return preview.slice(i)
  }
  const emitBody = fnBody('emitRect')
  check('⑥ 能定位 emitRect', emitBody.length > 0, true)
  check('⑥ 存盘走 stage→sr 换算', /stageToSrRect\(/.test(emitBody), true)
  check('⑥ 存盘不再直接吐舞台百分比', /r2\(r\.x0\)/.test(emitBody), false)
  check('⑥ 显示走 sr→stage 换算', /selNorm\(srToStageRect\(props\.selectRect\)\)/.test(preview), true)
  const pctBody = fnBody('pctAt')
  check('⑥ 点选落点仍用舞台坐标（pctAt 不参与换算）', /stageToSrRect|srToStageRect/.test(pctBody), false)
  // 变异自证：摘掉 emitRect 里那次换算 → 上面两条必须翻面
  const mutated = emitBody.replace('const sr = stageToSrRect(r)', 'const sr = r')
  check('[变异] ⑥ 变异确实摘掉了换算', mutated !== emitBody, true)
  check('[变异] ⑥ 摘掉换算后"存盘走换算"判据翻面', /stageToSrRect\(/.test(mutated), false)
}

// ── ⑦ 主画面位置 = **两轴各一条五档**（S5 改写：旧 PolishView → stages/polish/PolishStageSettings）──
// 旧锚点（`patchStage({ [ax.key]: ... })` / `.right-col` 页签）随 PolishView 删除；
// 等价新锚点 = 阶段设置「画面尺寸」页签里的 positionAxes / onAxis / showStageGeom。
{
  const s0 = polishSettings
  const twoAxes = (s) => s.includes('v-for="ax in positionAxes"')
    && s.includes('const positionAxes = computed')
    && s.includes('position_x_pct') && s.includes('position_y_pct')
  const submitsBoth = (s) => s.includes('@change="onAxis(ax.key, $event)"')
    && s.includes('[key]: Number(e.target.value)')

  const readsFree = (s) => s.includes('st.free_x') && s.includes('st.free_y')
  const disablesInert = (s) => s.includes(':disabled="!ready || ax.inert"')
  const hintInline = (s) => s.includes('{{ ax.hint }}') && s.includes('已贴满，放大后才能平移')
  const afterZoom = (s) => s.includes('positionAxes.value.some((a) => !a.inert) || stageScale.value !== 1')
  check('⑦ 两轴各一条滑杆（positionAxes 渲染两轴键）', twoAxes(s0), true)
  check('⑦ 提交的是两轴键（onAxis 按 ax.key 写回）', submitsBoth(s0), true)
  check('⑦ 置灰判据读契约的 free_x / free_y（不自己推 axis/scale）', readsFree(s0), true)
  check('⑦ 无效轴置灰（`:disabled` 带上 ax.inert）', disablesInert(s0), true)
  check('⑦ 无效轴的**行内**原因在（不是只挂 title）', hintInline(s0), true)
  check('⑦ 放大后位置组要出现（同比工程也有裁切取景入口）', afterZoom(s0), true)
  const MUT7 = [
    ['摘掉无效轴置灰', (s) => s.replace(':disabled="!ready || ax.inert"', ':disabled="!ready"')],
    ['摘掉行内原因（只留 title）', (s) => s.replace(/<p v-for="ax in positionAxes\.filter\(a => a\.inert\)"[^>]*>\{\{ ax\.hint \}\}<\/p>/, '')],
    ['置灰判据改成自己算（不读契约）', (s) => s.replaceAll('st.free_x', 'false ? 0 : 0').replaceAll('st.free_y', 'false ? 0 : 0')],
    ['退回「同比就整组隐藏」（放大后也没有入口）', (s) => s.replace('positionAxes.value.some((a) => !a.inert) || stageScale.value !== 1', 'positionAxes.value.some((a) => !a.inert)')],
    ['两轴合成回单条（位置操作退回一维）', (s) => s.replace('v-for="ax in positionAxes"', 'v-if="false"')],
  ]
  for (const [what, mutate] of MUT7) {
    const m = mutate(s0)
    check('[变异] ⑦ ' + what + ' → 源码确实被改了', m !== s0, true)
    const ok = twoAxes(m) && submitsBoth(m) && readsFree(m) && disablesInert(m) && hintInline(m) && afterZoom(m)
    check('[变异] ⑦ ' + what + ' → 判据翻面', ok, false)
  }
}

// ── ⑧ 轨道眼睛：亮灭只读注入 + 开关落盘 `[stage.lanes]`（S5 改写：旧 PolishView → usePolishWorkbench）──
{
  const readsInjected = (s) =>
    /function laneEnabled\(lane\) \{[\s\S]{0,120}?props\.lanesOn\[lane\][\s\S]{0,120}?typeof v === 'boolean' \? v : true/.test(s)
  const pageReadsLanes = (s) => s.includes('const lanesOn = computed(() => cfg.value?._lanes || {})')
  const writesLanes = (s) =>
    s.includes('patchStage({ lanes: { ...(stageCfg.value.lanes || {}), [lane]: !cur } })')
  const noPortraitKeys = (s) =>
    !s.includes('portrait_camera') && !s.includes('portrait_effects') && !s.includes('portrait_sfx')
  check('⑧ 眼睛的亮灭只读注入的 `_lanes`（不自己推默认）', readsInjected(timelineEditor), true)
  check('⑧ 页面读 Rust 注入的 `_lanes`（usePolishWorkbench）', pageReadsLanes(polishWorkbenchJs), true)
  check('⑧ 开关落盘走 `[stage.lanes]`（不是平铺键）', writesLanes(polishWorkbenchJs), true)
  check('⑧ 老的三键（portrait_*）清干净了', noPortraitKeys(polishWorkbenchJs + timelineEditor), true)
  const eyeOk = (m) => readsInjected(m) && pageReadsLanes(polishWorkbenchJs) && writesLanes(polishWorkbenchJs) && noPortraitKeys(polishWorkbenchJs + m)
  const pageOk = (m) => readsInjected(timelineEditor) && pageReadsLanes(m) && writesLanes(m) && noPortraitKeys(m + timelineEditor)
  const writeOk = (m) => readsInjected(timelineEditor) && pageReadsLanes(polishWorkbenchJs) && writesLanes(m) && noPortraitKeys(polishWorkbenchJs + timelineEditor)
  const MUT8 = [
    ['眼睛恒亮（不看注入）', timelineEditor, (s) => s.replace('props.lanesOn ? props.lanesOn[lane] : undefined', 'undefined'), eyeOk],
    ['页面自己按 `stage.lanes` 推默认（不读注入）', polishWorkbenchJs, (s) => s.replace('cfg.value?._lanes || {}', 'cfg.value?.stage?.lanes || {}'), pageOk],
    ['开关写成平铺键（PUT 白名单里没有 ⇒ 静默存不进去）', polishWorkbenchJs, (s) => s.replace('{ lanes: { ...(stageCfg.value.lanes || {}), [lane]: !cur } }', '{ [lane]: !cur }'), writeOk],
  ]
  for (const [what, src2, mutate, still] of MUT8) {
    const m = mutate(src2)
    check('[变异] ⑧ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ⑧ ' + what + ' → 判据翻面', still(m), false)
  }
}


// ── ⑰ 精修：块属性在视频左侧 + 右栏「画面与轨道 / LLM 预设」两页签（2026-12-26 用户口径：块属性回到视频左侧）──
// 块属性空容器 #polish-props-dock 在 EditorHost 预览卡内、排在视频舞台之前；右栏只放阶段设置与 LLM 预设。
{
  const dockTabs = (s) => {
    const at = s.indexOf('<div class="dock-tabs">')
    if (at < 0) return []
    const end = s.indexOf('</div>', at)
    return [...s.slice(at, end).matchAll(/dockTab === '(\w+)'/g)].map((m) => m[1])
  }
  check('⑰ 右栏两页签：画面与轨道 / LLM 预设（不再把块属性藏右栏页签）', dockTabs(polishWorkbench), ['settings', 'llm'])
  check('⑰ 右栏两个 pane 用 v-show（不随切页签卸载）',
    /v-show="dockTab === 'settings'"/.test(polishWorkbench)
      && /v-show="dockTab === 'llm'"/.test(polishWorkbench)
      && !polishWorkbench.includes('v-if="dockTab ==='), true)
  const emptyDock = (s) => /<div id="polish-props-dock" class="props-dock-host"><\/div>/.test(s)
  const dockUnique = (s1, s2) => (s1 + s2).split('id="polish-props-dock"').length - 1 === 1
  check('⑰ #polish-props-dock 是 EditorHost 内的空容器（Teleport 目标）且全页唯一',
    emptyDock(editorHost) && !polishWorkbench.includes('id="polish-props-dock"') && dockUnique(polishWorkbench, editorHost), true)
  const propsLeftOfVideo = (s) => {
    const a = s.indexOf('class="props-host"')
    const b = s.indexOf('class="preview-stage"')
    return a >= 0 && b >= 0 && a < b
  }
  check('⑰ 块属性列 .props-host 排在视频 .preview-stage 之前（左属性 + 右视频，与旧版一致）',
    propsLeftOfVideo(editorHost) && /\.preview-row\s*\{\s*display:\s*grid/.test(editorHost)
      && /props-target="#polish-props-dock"/.test(editorHost), true)
  check('⑰ TimelineEditor 保留 propsTarget 默认 + 挂载后才设 Teleport 目标',
    /propsTarget: \{ type: String, default: '#tl-props-host' \}/.test(timelineEditor)
      && /const teleportTo = ref\(''\)/.test(timelineEditor)
      && /onMounted\(\(\) => \{[\s\S]{0,200}?document\.querySelector\(target\)/.test(timelineEditor)
      && /teleportTo\.value = target/.test(timelineEditor), true)
  const stageTabs = (s) => [...s.matchAll(/@click="tab = '(\w+)'"/g)].map((m) => m[1])
  check('⑰ 阶段设置三页签：项目设置 / 画面尺寸 / 片头片尾', stageTabs(polishSettings), ['project', 'canvas', 'intro'])
  check('⑰ 阶段设置三个 pane 用 v-show（不卸载）',
    /v-show="tab === 'project'"/.test(polishSettings) && /v-show="tab === 'canvas'"/.test(polishSettings)
      && /v-show="tab === 'intro'"/.test(polishSettings), true)
  check('⑰ 阶段设置仍有 字幕样式 / 弹幕 / 贴纸来源 / 区域框选 / 片头片尾',
    ['字幕字体', '弹幕偏移', '贴纸来源', '弹幕位置', '人物位置', '片头', '片尾'].every((k) => polishSettings.includes(k)), true)
  check('⑰ 旧 .right-col / .side-tabs 锚点已退场（新页不靠旧 DOM）',
    !/class="right-col"|class="side-tabs"/.test(polishWorkbench + polishSettings), true)
  const dockTabsOk = (s) => JSON.stringify(dockTabs(s)) === JSON.stringify(['settings', 'llm'])
  const stageTabsOk = (s) => JSON.stringify(stageTabs(s)) === JSON.stringify(['project', 'canvas', 'intro'])
  const MUT17 = [
    ['右栏少了一个页签（LLM 预设没了）', polishWorkbench, (s) => s.replace(/dockTab === 'llm'/g, "dockTab === 'llmX'"), dockTabsOk],
    ['右栏设置 pane 改成 v-if（切页签就卸载）', polishWorkbench, (s) => s.replace("v-show=\"dockTab === 'settings'\"", "v-if=\"dockTab === 'settings'\""), (m) => /v-show="dockTab === 'settings'"/.test(m) && !m.includes('v-if="dockTab ===')],
    ['块属性跑到视频右侧（props-host 排到 preview-stage 后）', editorHost, (s) => {
      const a = s.indexOf('        <div class="props-host">')
      const b = s.indexOf('        <div class="preview-stage">')
      if (a < 0 || b < 0 || a >= b) return s
      const blockA = s.slice(a, b)
      return s.slice(0, a) + s.slice(b, s.indexOf('    </section>', b)) + blockA + s.slice(s.indexOf('    </section>', b))
    }, propsLeftOfVideo],
    ['往 Teleport 目标里塞子节点', editorHost, (s) => s.replace('<div id="polish-props-dock" class="props-dock-host"></div>', '<div id="polish-props-dock" class="props-dock-host"><span></span></div>'), emptyDock],
    ['阶段设置少了一个页签（片头片尾）', polishSettings, (s) => s.replace("@click=\"tab = 'intro'\"", "@click=\"tab = 'introX'\""), stageTabsOk],
    ['阶段设置删掉弹幕偏移（旧能力静默丢）', polishSettings, (s) => s.replaceAll('弹幕偏移', '偏移'), (m) => m.includes('弹幕偏移')],
  ]
  for (const [what, src2, mutate, still] of MUT17) {
    const m = mutate(src2)
    check('[变异] ⑰ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ⑰ ' + what + ' → 判据翻面', still(m), false)
  }
}


// ── ⑱ 弹幕字体 / 显示开关（S5 改写：旧 PolishView → PolishStageSettings + usePolishWorkbench）──
// 弹幕仍没有独立泳道；显示开关从「弹幕设置」标签变成阶段设置里的 checkbox（emit toggle-lane）。
{
  const noDanmakuLane = (s) => !s.includes("lane: 'danmaku'")
  const dmToggleInPanel = (s) =>
    /lanesOn\.danmaku === true/.test(s) && /@change="emit\('toggle-lane', 'danmaku'\)"/.test(s)
  const dmFontSaves = (s) => /function onDanmakuFont\(e\) \{ save\(\{ danmaku_font:/.test(s)
  const DM_DEFAULT = 'Noto Sans SC'
  const measureByFamily = (s) =>
    s.includes('export function measureDanmakuWidths(dms, fontSize, fontFamily)')
    && s.includes('hit.size === size && hit.family === family')
    && s.includes("dmMeasureCtx.font = '600 ' + size + 'px ' + (family || 'sans-serif')")
    && s.includes('function dmFontFamily(cfg)')
    && new RegExp("const fam = own \\|\\| '" + DM_DEFAULT + "'").test(s)
    && !s.includes('const sub = (cfg.style && cfg.style.subtitle && cfg.style.subtitle.font)')
  const templateMeasuresByFamily = (s) =>
    s.includes('function dmFontFamily()')
    && s.includes("cx.font = '600 ' + fs + 'px ' + dmFontFamily();")
    && s.includes("ctx.font = '600 ' + fs_dm + ' ' + dmFontFamily();")
    && new RegExp("var fam = own \\|\\| '" + DM_DEFAULT + "'").test(s)
    && !s.includes('CFG.style.subtitle && CFG.style.subtitle.font')
  const translatorMatches = (s) =>
    new RegExp("const DEFAULT_DANMAKU_FONT = '" + DM_DEFAULT + "'").test(s)
    && s.includes('font: dmStyle.font || DEFAULT_DANMAKU_FONT')
    && s.includes('font_family: fontFamilyFor(dmStyle.font || DEFAULT_DANMAKU_FONT)')
    && !s.includes("dmStyle.font ?? 'Sans'")
  const layersInheritFont = (s) =>
    /\.dm \{[\s\S]{0,700}?font-family:inherit;/.test(s) && /\.cap \{[\s\S]{0,400}?font-family:inherit;/.test(s)
  const measOk = (m) => measureByFamily(m) && templateMeasuresByFamily(templateHtml) && layersInheritFont(previewVue)
  check('⑱ 弹幕没有独立泳道（用户口径：不加泳道）', noDanmakuLane(timelineEditor), true)
  check('⑱ 弹幕的显示开关住阶段设置（lanesOn.danmaku + emit toggle-lane）', dmToggleInPanel(polishSettings), true)
  check('⑱ 弹幕字体走 `danmaku_font` 落盘', dmFontSaves(polishSettings), true)
  check('⑱ 预览量宽带字体族 + 缓存键含字体族', measureByFamily(engineJs), true)
  check('⑱ 模板 canvas 量宽带字体族（与预览同口径）', templateMeasuresByFamily(templateHtml), true)
  check('⑱ 出片转译器同口径（空值 = 出厂默认，不再是 `Sans`）', translatorMatches(translator), true)
  check('⑱ 下拉首项不再叫「跟字幕」（用户点名）', /<option value="">默认（Noto Sans SC）<\/option>/.test(polishSettings), true)
  check('⑱ `.dm` / `.cap` 声明 `font-family:inherit`（否则被全局 `*` 规则盖掉）', layersInheritFont(previewVue), true)
  const MUT18 = [
    ['量宽的缓存键丢掉字体族（换字体拿旧宽度 ⇒ 没滚到边就消失）', engineJs, (s) => s.replace('hit.size === size && hit.family === family', 'hit.size === size'), measOk],
    ['预览量宽退回 sans-serif（丢掉字体族）', engineJs, (s) => s.replace(" + (family || 'sans-serif')", ''), measOk],
    ['`.dm` 的 inherit 摘掉（字体设置静默失效）', previewVue, (s) => s.replace('      font-family:inherit; }', '      }'), layersInheritFont],
    ['模板量宽退回 sans-serif（丢掉字体族）', templateHtml, (s) => s.replace(" + dmFontFamily();\n    for (var i = 0", "\n    for (var i = 0"), templateMeasuresByFamily],
    ['预览弹幕字体退回裸 sans-serif（丢掉出厂默认）', engineJs, (s) => s.replace("const fam = own || '" + DM_DEFAULT + "'", "const fam = own || 'sans-serif'"), measOk],
    ['模板弹幕字体退回裸 sans-serif（丢掉出厂默认）', templateHtml, (s) => s.replace("var fam = own || '" + DM_DEFAULT + "'", "var fam = own || 'sans-serif'"), templateMeasuresByFamily],
    ['预览又改回"跟随字幕"（预览与成片不一致的老病）', engineJs, (s) => s.replace("const fam = own || '" + DM_DEFAULT + "'", 'const fam = own || (cfg.style && cfg.style.subtitle && cfg.style.subtitle.font)'), measOk],
    ['转译器退回 `Sans`（成片与预览分叉、且不报错）', translator, (s) => s.replace('font: dmStyle.font || DEFAULT_DANMAKU_FONT', "font: dmStyle.font ?? 'Sans'"), translatorMatches],
    ['转译器改回不填默认（空值一直传到 libass）', translator, (s) => s.replace('fontFamilyFor(dmStyle.font || DEFAULT_DANMAKU_FONT)', 'fontFamilyFor(dmStyle.font)'), translatorMatches],
    ['弹幕显示开关摘掉', polishSettings, (s) => s.replace("@change=\"emit('toggle-lane', 'danmaku')\"", ''), dmToggleInPanel],
  ]
  for (const [what, src2, mutate, still] of MUT18) {
    const m = mutate(src2)
    check('[变异] ⑱ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ⑱ ' + what + ' → 判据翻面', still(m), false)
  }
}


// ── ⑨ 「打开输出目录」= 只在本机渲染 + 交给服务端弹文件管理器（S5 改写：旧 PolishView → PolishExportMode）──
{
  const gated = (s) => s.includes('v-if="isLocal"')
  const wired = (s) => s.includes('await openPath(props.dir)')
  const noCopy = (s) => !s.includes('copyOutDir')
  const health = (s) => s.includes("import { localNoAuthKnown } from '../../stores/health'")
    && s.includes('const isLocal = localNoAuthKnown()')
  check('⑨ 按钮按 isLocal 门控（server 模式不渲染）', gated(polishExportMode), true)
  check('⑨ 点击走 openPath（不是复制路径）', wired(polishExportMode) && noCopy(polishExportMode), true)
  check('⑨ isLocal 取自 health store（与路由守卫同一份缓存）', health(polishExportMode), true)
  const MUT9 = [
    ['摘掉 isLocal 门控（server 模式也显示）', (s) => s.replace('v-if="isLocal"', 'v-if="true"')],
    ['退回"复制路径"（不弹文件夹）', (s) => s.replace('await openPath(props.dir)', 'await navigator.clipboard.writeText(props.dir)')],
    ['门控改成永远为真（自算 live 判定）', (s) => s.replace('const isLocal = localNoAuthKnown()', 'const isLocal = true')],
  ]
  for (const [what, mutate] of MUT9) {
    const m = mutate(polishExportMode)
    check('[变异] ⑨ ' + what + ' → 源码确实被改了', m !== polishExportMode, true)
    check('[变异] ⑨ ' + what + ' → 判据翻面', gated(m) && wired(m) && noCopy(m) && health(m), false)
  }
}


// ── ⑩ 面板快捷键不许在输入框里抢键（S5 改写：预处理旧页 → usePrepareWorkbench）──
{
  const hit = utilsJs.match(/export function isEditableKeyEvent\(e\) \{[^]*?\n\}/)
  check('⑩ 能从 utils.js 抽出 isEditableKeyEvent', hit !== null, true)
  if (hit !== null) {
    const fn = new Function(`${hit[0].replace('export function', 'function')}\nreturn isEditableKeyEvent`)()
    const cases = [
      ['文本框', { target: { tagName: 'TEXTAREA' } }, true],
      ['输入框', { target: { tagName: 'INPUT' } }, true],
      ['下拉框', { target: { tagName: 'select' } }, true],
      ['富文本', { target: { tagName: 'DIV', isContentEditable: true } }, true],
      ['输入法合成中', { isComposing: true, target: { tagName: 'DIV' } }, true],
      ['普通面板/画布', { target: { tagName: 'DIV' } }, false],
      ['没有 target', { }, false],
    ]
    for (const [what, ev, want] of cases) check('⑩ ' + what + ' ⇒ 归控件？', fn(ev), want)
    const noInput = hit[0].replace("tag === 'INPUT' || ", '')
    check('[变异] ⑩ 删掉 INPUT 分支的替换命中了源码', noInput !== hit[0], true)
    const fnNoInput = new Function(`${noInput.replace('export function', 'function')}\nreturn isEditableKeyEvent`)()
    check('[变异] ⑩ 输入框不再算可编辑 ⇒ 行为判据翻面', fnNoInput({ target: { tagName: 'INPUT' } }), false)
  }
  const passes = (src2) => /isEditableKeyEvent\(e\)/.test(src2)
  check('⑩ 封面设计器接管快捷键前先过它（bug 本体）', passes(coverDesigner), true)
  check('⑩ 时间轴编辑器的 Space 也过它', passes(timelineEditor), true)
  check('⑩ 预处理页的 Space 也过它（usePrepareWorkbench）', passes(prepareWorkbenchJs), true)
  check('⑩ 切片页的 Space/方向键也过它', passes(clipsSection), true)
  const MUT10 = [
    ['封面设计器摘掉那道闸', coverDesigner],
    ['时间轴编辑器的守卫整行删掉', timelineEditor],
  ]
  for (const [what, src2] of MUT10) {
    const m = src2.replace('if (isEditableKeyEvent(e)) return', '/* no guard */')
    check('[变异] ⑩ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ⑩ ' + what + ' → 判据翻面', passes(m), false)
  }
}


// ── ⑪ 动图「已加载/已失败」必须绑引擎代（否则热重载后贴纸消失，只能靠 F5 回来）──
// 事实链：底座 `dhampir_project_open` 成功即 `clear_animations()`（跨仓，见 Dhampir 的
// `crates/dhampir-wasm/src/timeline_host.rs`）⇒ 引擎手上没有动图了；而宿主 `animLoaded` 按 uri
// 继承 + `dhampirLoadAnimations` 短路 ⇒ 不再交字节 ⇒ 贴纸不画。每次编辑都会热重载一次，
// 所以这是**必然**而不是偶发。判据与变异**共用同一份** `ok11`（否则变异只翻一半）。
{
  const declRe = /let dhampirAnimGen = 0/
  const loadedSkip = /if \(st\.animLoaded && st\.animUri === a\.uri && st\.animGen === dhampirAnimGen\) continue/
  const errorSkip = /if \(st\.animError && !st\.animPendingAttach && st\.animGen === dhampirAnimGen\) continue/
  // **每个** open()/attach() 之后都要 +1：引擎在这两处都会把动图缓存清空
  const bumpsAfter = (t, needle, window) => {
    let at = t.indexOf(needle)
    let n = 0
    while (at >= 0) {
      n += 1
      if (!t.slice(at, at + window).includes('dhampirAnimGen += 1')) return -1
      at = t.indexOf(needle, at + 1)
    }
    return n
  }
  const ok11 = (t) => declRe.test(t) && loadedSkip.test(t) && errorSkip.test(t)
    && bumpsAfter(t, 'dhampirEngine.open(project)', 520) > 0
    && bumpsAfter(t, 'await dhampirEngine.attach(canvas.id)', 420) === 1
  check('⑪ 整条不变式在（声明 + 两项短路带代际 + 每个 open/attach 都 +1）', ok11(previewVue), true)
  check('⑪ 声明了引擎代 dhampirAnimGen', declRe.test(previewVue), true)
  check('⑪ 「已加载」的短路绑代际', loadedSkip.test(previewVue), true)
  check('⑪ 「已失败」的短路也绑代际（瞬时失败不该黏住）', errorSkip.test(previewVue), true)
  check('⑪ 每个 open() 之后都 +1（open 成功即清空动图）',
    bumpsAfter(previewVue, 'dhampirEngine.open(project)', 520) > 0, true)
  check('⑪ attach 之后也 +1（新引擎的动图缓存是空的）',
    bumpsAfter(previewVue, 'await dhampirEngine.attach(canvas.id)', 420), 1)
  const MUT11 = [
    ['「已加载」短路丢掉代际判据', (t) => t.replace(' && st.animGen === dhampirAnimGen) continue', ') continue')],
    ['open() 之后不再 +1', (t) => t.replace('dhampirAnimGen += 1', '/* no bump */')],
    ['引擎代声明被删', (t) => t.replace('let dhampirAnimGen = 0', 'let ANIM_GEN_REMOVED = 0')],
    ['attach 之后不再 +1', (t) => {
      const at = t.indexOf('await dhampirEngine.attach(canvas.id)')
      if (at < 0) return t
      const seg = t.slice(at, at + 420)
      return t.slice(0, at) + seg.replace('dhampirAnimGen += 1', '/* no bump */') + t.slice(at + 420)
    }],
  ]
  for (const [what, mutate] of MUT11) {
    const m = mutate(previewVue)
    check(`[变异] ⑪ ${what} → 源码确实被改了`, m !== previewVue, true)
    check(`[变异] ⑪ ${what} → 判据翻面`, ok11(m), false)
  }
}

// ── ⑫ 剪切按钮的文案按「这一条」而不是「这个项目」（用户报：切一条，所有卡片都显示排队）──
{
  const labelOk = /cutLabel\(it\.ev\)/
  const oldBad = /\{\{ cutBusy \? '排队中' : '剪切' \}\}/
  const stateOk = /function cutState\(ev\)/
  const keyOk = /clipKey\(pid\.value, dir\)/
  const kindOk = /j\.kind === 'cut_one'/
  const runningFirst = /if \(mine\.some\(\(j\) => j\.status === 'running'\)\) return 'running'/
  const wordsOk = /'running' \? '剪切中' : s === 'queued' \? '排队中' : '剪切'/
  const ok12 = (t) => labelOk.test(t) && !oldBad.test(t) && stateOk.test(t)
    && keyOk.test(t) && kindOk.test(t) && runningFirst.test(t) && wordsOk.test(t)
  check('⑫ 剪切按钮文案走每片段判据（不是项目级 cutBusy）', ok12(clipsSection), true)
  check('⑫ 每片段判据存在且按 clipKey 查', stateOk.test(clipsSection) && keyOk.test(clipsSection), true)
  const MUT12 = [
    ['退回项目级 cutBusy 当文案', (t) => t.replace("{{ cutLabel(it.ev) }}", "{{ cutBusy ? '排队中' : '剪切' }}")],
    ['去掉 cut_one 过滤（渲染/精修也算剪切中）', (t) => t.replace("j.kind === 'cut_one' && ", '')],
    ['去掉「在跑优先」那一句（在跑的反而不显示）', (t) => t.replace("  if (mine.some((j) => j.status === 'running')) return 'running'" + String.fromCharCode(10), '')],
  ]
  for (const [what, mutate] of MUT12) {
    const m = mutate(clipsSection)
    check(`[变异] ⑫ ${what} → 源码确实被改了`, m !== clipsSection, true)
    check(`[变异] ⑫ ${what} → 判据翻面`, ok12(m), false)
  }
}

// ── ⑬ `/api/jobs` 空闲降频，但空闲间隔必须 < SNAPSHOT_TTL_MS（门控靠快照新鲜度）──
{
  const num = (src, re) => {
    const m = src.match(re)
    return m ? Number(m[1]) : null
  }
  const busyMs = num(jobsStore, /const POLL_BUSY_MS = (\d+)/)
  const idleMs = num(jobsStore, /const POLL_IDLE_MS = (\d+)/)
  const ttlMs = num(jobsApiJs, /export const SNAPSHOT_TTL_MS = (\d+)/)
  check('⑬ 两个档位常量都在 useJobs 里', busyMs !== null && idleMs !== null, true)
  check('⑬ 快档就是原来的 3 秒（不偷偷改快的那一档）', busyMs, 3000)
  check('⑬ 空闲档比快档慢（真的降了）', idleMs !== null && busyMs !== null && idleMs > busyMs, true)
  check(
    '⑬ 空闲档 < 快照保鲜期（否则 busyOn 门控会一直 stale）',
    idleMs !== null && ttlMs !== null && idleMs < ttlMs,
    true,
  )
  check(
    '⑬ 间隔按「有在跑的任务 + 页面可见」来选',
    /function pollDelay\(/.test(jobsStore) && /status === 'running'/.test(jobsStore)
      && /visibilityState !== 'hidden'/.test(jobsStore),
    true,
  )
  check(
    '⑬ 定时器是 setTimeout 链（每轮重算间隔）而不是定死的 setInterval',
    /timer = setTimeout\(/.test(jobsStore) && /schedule\(\)/.test(jobsStore)
      && !/setInterval\(load/.test(jobsStore),
    true,
  )
  check(
    '⑬ 可见性监听在 stop 里摘掉（否则反复 start/stop 会攒一堆）',
    /removeEventListener\('visibilitychange'/.test(jobsStore),
    true,
  )
  const ok13 = (store, api) => {
    const b = store.match(/const POLL_BUSY_MS = (\d+)/)
    const i = store.match(/const POLL_IDLE_MS = (\d+)/)
    const t = api.match(/export const SNAPSHOT_TTL_MS = (\d+)/)
    if (!b || !i || !t) return false
    const [bv, iv, tv] = [Number(b[1]), Number(i[1]), Number(t[1])]
    return iv > bv && iv < tv
      && /function pollDelay\(/.test(store) && /timer = setTimeout\(/.test(store)
      && /removeEventListener\('visibilitychange'/.test(store)
  }
  const MUT13 = [
    ['空闲档改成 3 秒（等于快档，没降频）', (t) => t.replace('const POLL_IDLE_MS = 10000', 'const POLL_IDLE_MS = 3000')],
    ['空闲档改成 20 秒（超过快照保鲜期）', (t) => t.replace('const POLL_IDLE_MS = 10000', 'const POLL_IDLE_MS = 20000')],
    ['定时器退回定死的 setInterval', (t) => t.replace('  timer = setTimeout(async () => {', '  timer = setInterval(async () => {')],
  ]
  for (const [what, mutate] of MUT13) {
    const m = mutate(jobsStore)
    check(`[变异] ⑬ ${what} → 源码确实被改了`, m !== jobsStore, true)
    check(`[变异] ⑬ ${what} → 判据翻面`, ok13(m, jobsApiJs), false)
  }
}

// ── ⑲ 换片段**不重挂预览** + Dhampir 原地换片段（S5 改写：旧 PolishView → usePolishWorkbench）──
{
  const silentSwitch = (s) =>
    s.includes('load({ silent: hadEditor })') && s.includes('const hadEditor = ready.value')
  const resetClipState = (s) =>
    /function resetClipUiState\(\) \{[\s\S]{0,700}?selectRegion\.value = ''/.test(s)
      && /function resetClipUiState\(\) \{[\s\S]{0,700}?pointEdit\.value = false/.test(s)
  const dirWatcher = (s) =>
    /watch\(\(\) => props\.dir,[\s\S]{0,240}?switchDhampirClip\(\)/.test(s)
  const srcGen = (s) => s.includes("v.id = 'dhampir-src-' + gen + '-' + i")
  const buildBeforeResize = (s) => {
    const at = s.indexOf('async function switchDhampirClip')
    if (at < 0) return false
    const fn = s.slice(at, at + 6000)
    const build = fn.indexOf('await buildDhampirSources(project)')
    const resize = fn.indexOf('canvas.width = size.w')
    return build >= 0 && resize > build
  }
  const attachSelfHeal = (s) =>
    s.includes('window.__dhampirAttachedCanvas = canvas')
      && s.includes('window.__dhampirAttachedCanvas && window.__dhampirAttachedCanvas !== canvas')
      && s.includes('location.reload()') && s.includes("sessionStorage.setItem(RELOAD_KEY, '1')")
      && s.includes("sessionStorage.removeItem('yekitrim.dhampir.attachReload')")
  const pendingDrain = (s) =>
    /if \(dhampirSwitchPending && !dhampirSwitching\) \{[\s\S]{0,160}?switchDhampirClip\(\)/.test(s)
  const ok = (s) =>
    silentSwitch(s) && resetClipState(s) && dirWatcher(s) && srcGen(s) && buildBeforeResize(s)
      && attachSelfHeal(s) && pendingDrain(s)
  check('⑲ 切片段走静默加载（父级别卸载编辑器）', silentSwitch(polishWorkbenchJs), true)
  check('⑲ 片段级草稿自己清（框选态 + 贴纸落点草稿）', resetClipState(polishWorkbenchJs), true)
  check('⑲ 预览自己听 `props.dir` 换片段', dirWatcher(previewVue), true)
  check('⑲ 源元素 id 带代际（先建后拆不撞 id）', srcGen(previewVue), true)
  check('⑲ 换片段：先建源、最后才改画布尺寸/open', buildBeforeResize(previewVue), true)
  check('⑲ 重挂自救：自动刷新一次（带闸）+ attach 成功后清闸', attachSelfHeal(previewVue), true)
  check('⑲ 换片段待办有人消费（tick 开头补跑）', pendingDrain(previewVue), true)
  const MUT19 = [
    ['切片段退回非静默 load（编辑器被卸载 = 黑屏）', polishWorkbenchJs, (s) => s.replace('load({ silent: hadEditor })', 'load()'), silentSwitch],
    ['切片段不清贴纸落点草稿（会把上一个片段的坐标写进这个片段）', polishWorkbenchJs, (s) => s.replace("    openLane.value = ''\n    pointEdit.value = false\n    selectRegion.value = ''", "    openLane.value = ''\n    selectRegion.value = ''"), resetClipState],
    ['预览不再听 dir（换片段后画面停在上一个片段）', previewVue, (s) => s.replace('  switchDhampirClip()\n})', '})\n', 1), dirWatcher],
    ['源 id 退回不带代际（引擎绑到旧元素上）', previewVue, (s) => s.replace("v.id = 'dhampir-src-' + gen + '-' + i", "v.id = 'dhampir-src-' + i"), srcGen],
    ['先改画布尺寸再建源（黑窗撑到几百毫秒）', previewVue, (s) => s.replace(
      "    const previous = [...dhampirVideos, ...[...dhampirTwins.values()].map((t) => t.el)]\n    const { bindings, created } = await buildDhampirSources(project)",
      "    const previous = [...dhampirVideos, ...[...dhampirTwins.values()].map((t) => t.el)]\n    { const c0 = dhampirCanvasRef.value; if (c0) c0.width = 2 }\n    const { bindings, created } = await buildDhampirSources(project)"), (s) => buildBeforeResize(s) && !s.includes('c0.width = 2')],
    ['去掉重挂自救（第二块 canvas 从此永远黑）', previewVue, (s) => s.replace('  window.__dhampirAttachedCanvas = canvas', ''), attachSelfHeal],
    ['去掉换片段待办的消费点', previewVue, (s) => s.replace('    if (dhampirSwitchPending && !dhampirSwitching) {\n      dhampirSwitchPending = false\n      switchDhampirClip()\n    }\n', ''), pendingDrain],
  ]
  for (const [what, src2, mutate, still] of MUT19) {
    const m = mutate(src2)
    check('[变异] ⑲ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ⑲ ' + what + ' → 判据翻面', still(m), false)
  }
}

// ── ⑯ 每条**内容轨**一枚眼睛，结构轨（分段 / 屏蔽）没有（2026-10-06）──
{
  const LANE_KEYS = ['subtitles', 'camera', 'sticker', 'effects', 'sfx']
  const laneDefs = (s) => {
    const at = s.indexOf('const LANE_DEFS = [')
    if (at < 0) return ''
    // ⚠️ 块的注释里也有 `]`（`[stage.lanes]`）—— 不能用"第一个 `]`"当结尾，
    // 否则截出来的块永远少一半，判据会**假红**（我第一版就是这么挂的）。
    const end = s.indexOf('const lanes = LANE_DEFS', at)
    return end < 0 ? s.slice(at) : s.slice(at, end)
  }
  const everyLaneHasEye = (s) => {
    const b = laneDefs(s)
    return !!b && LANE_KEYS.every((k) => b.includes("lane: '" + k + "'"))
  }
  const structLaneHasNoEye = (s) => {
    const b = laneDefs(s)
    return !!b && !/type: 'segments'[^\n]*lane:/.test(b)
  }
  check('⑯ 五条内容轨都挂了开关名（眼睛）', everyLaneHasEye(timelineEditor), true)
  check('⑯ 结构轨（分段 / 屏蔽）没有眼睛', structLaneHasNoEye(timelineEditor), true)
  const MUT16 = [
    ['给结构轨也补一枚眼睛（假装有作用）', (s) => s.replace("type: 'segments', label: '分段 / 屏蔽'", "type: 'segments', label: '分段 / 屏蔽', lane: 'segments'")],
    ['摘掉运镜轨的开关名（这条轨道没有眼睛了）', (s) => s.replace("label: '运镜', lane: 'camera',", "label: '运镜',")],
  ]
  for (const [what, mutate] of MUT16) {
    const m = mutate(timelineEditor)
    check(`[变异] ⑯ ${what} → 源码确实被改了`, m !== timelineEditor, true)
    check(`[变异] ⑯ ${what} → 判据翻面`, everyLaneHasEye(m) && structLaneHasNoEye(m), false)
  }
}




// ── ⑮ 屏蔽区间的跳转必须用**素材帧率**换算源帧 + 段内换算必须**连续**（秒）──
//
// ① `source_in` 是**素材帧号**：宿主拿工程网格帧率去换算源帧 ⇒ "经过屏蔽时声音和视频全乱"。
// ② 段内换算若也按**素材帧**取整，工程帧只能落在 `round(src)×seqFps/srcFps` 的倍数上
//    —— 5fps 素材 + 30fps 网格 = **6 的倍数** ⇒ 一秒只有 5 个不同帧号 ⇒ `tick()` 里
//    `f === dhampirFrameShown` 把另外 5/6 帧全挡掉 ⇒ 读数 `5/30fps · 丢 30`，
//    而叠加层（字幕/弹幕/贴纸）也只动 5 次/秒 = **预览≠成片**（成片按 30fps 画）。
//    所以：段落**边界**按素材帧判（与 `source_in` 同单位），段内**换算走秒**。
{
  const has = (re) => re.test(previewVue)
  check('⑮ 源帧率从工程的视频素材取',
    has(/dhampirSourceFps = stb\.num > 0 && stb\.den > 0/), true)
  check('⑮ 源秒 → 源位置 用素材帧率（dhampirFrameAt）',
    has(/const srcPos = Math\.max\(0, \(seconds \|\| 0\) \* srcFps\)/), true)
  check('⑮ 段落长度要换算回素材帧再比',
    has(/const lenSrc = Math\.max\(1, Math\.round\(\(lenSeq \* srcFps\) \/ seqFps\)\)/), true)
  check('⑮ 跳转点也用素材帧率算秒（dhampirNextSourceStart）',
    has(/return next === undefined \? null : next \/ srcFps/), true)
  // ⚠️ 必须**按函数切片**判：`const src…` 这一行在 `dhampirFrameAt` 与 `dhampirNextSourceStart`
  // 里**各有一份**，全文匹配的话"源侧改用网格帧率"那条变异永远翻不了面（第二份还在）。
  // ⚠️ **花括号配平**取函数体（不是切到第一个换行+右花括号）：切片版少一个收尾花括号，
  // 拿它去 new Function(...) 直接语法错（这条行为判据第一版就是这么假红的）。
  // 拿它去 `new Function(...)` 直接语法错（这条行为判据第一版就是这么假红的）。
  const fnBody = (src, name) => {
    const i = src.indexOf('function ' + name)
    if (i < 0) return ''
    let depth = 0
    for (let k = i; k < src.length; k += 1) {
      if (src[k] === '{') depth += 1
      else if (src[k] === '}') {
        depth -= 1
        if (depth === 0) return src.slice(i, k + 1)
      }
    }
    return ''
  }
  // ⭐ **行为级**：把 `dhampirFrameAt` 抠出来，喂一份真形状的段落表（p4 那颗 5fps 素材的真实读数：
  // 网格 30 / 素材 5 / 三段 `(0,0) (485,109) (746,178)`），逐点对拍：
  //   ① **连续性**：邻帧步长只能是 0 或 1 —— 取整到素材帧时步长会变成 6（这条就是那个 bug）；
  //   ② 段落边界语义不变：10s→300、22.4s→503、40s→878、18s→null（落在被掐掉的区间里）。
  const frameAtOf = (t) => {
    const body = fnBody(t, 'dhampirFrameAt')
    if (!body) return null
    try {
      return new Function(
        'let dhampirFps={value:30},dhampirSourceFps=5;'
        + 'let dhampirSegments=[{frameStart:0,frameEnd:485,sourceIn:0},{frameStart:485,frameEnd:746,sourceIn:109},{frameStart:746,frameEnd:2787,sourceIn:178}];'
        + body + ';return dhampirFrameAt;',
      )()
    } catch (e) { return null }
  }
  const continuous = (f) => {
    if (typeof f !== 'function') return false
    let prev = -1
    for (let i = 0; i <= 600; i += 1) {
      const v = f(i / 600 * 10)          // 0~10s 扫 601 个点（含被掐掉的段落边界）
      if (v === null) { prev = -1; continue }   // null = 落在被掐掉的区间里：断开，重新起算
      if (v < prev) return false
      if (prev >= 0 && v - prev > 1) return false   // 步长 > 1 = 又把帧号钉回素材帧了
      prev = v
    }
    return true
  }
  const anchors = (f) => {
    if (typeof f !== 'function') return false
    return f(10) === 300 && f(22.4) === 503 && f(40) === 878 && f(18) === null
  }
  const frameAt = frameAtOf(previewVue)
  check('⑮ 段内换算**连续**（5fps 素材也 30 帧/秒：邻帧步长 ≤ 1）', continuous(frameAt), true)
  check('⑮ 段落边界语义不变（10s→300 / 22.4s→503 / 40s→878 / 18s→null）', anchors(frameAt), true)
  const ok14 = (t) => {
    const f = fnBody(t, 'dhampirFrameAt')
    const nextStart = fnBody(t, 'dhampirNextSourceStart')
    return /dhampirSourceFps = stb\.num > 0 && stb\.den > 0/.test(t)
      && /const srcPos = Math\.max\(0, \(seconds \|\| 0\) \* srcFps\)/.test(f)
      && /lenSeq \* srcFps\) \/ seqFps/.test(f)
      && /next \/ srcFps/.test(nextStart)
      && continuous(frameAtOf(t)) && anchors(frameAtOf(t))
  }
  const MUT14 = [
    ['源位置改用网格帧率（屏蔽后画面跳 6 倍远）', (t) => t.replace('const srcPos = Math.max(0, (seconds || 0) * srcFps)', 'const srcPos = Math.max(0, (seconds || 0) * seqFps)')],
    ['段落长度不换算回素材帧', (t) => t.replace('const lenSrc = Math.max(1, Math.round((lenSeq * srcFps) / seqFps))', 'const lenSrc = lenSeq')],
    ['跳转点用网格帧率算秒', (t) => t.replace('return next === undefined ? null : next / srcFps', 'return next === undefined ? null : next / seqFps')],
    ['段内换算退回素材帧（5fps 素材 ⇒ 工程帧只能是 6 的倍数 = 只画 5 帧/秒、`丢 30`）',
      // 复刻改造前那条式子：源位置**先取整到素材帧**，段内再按素材帧换算 —— 输出就只剩 6 的倍数
      (t) => t.replace('      const localSec = (seconds || 0) - seg.sourceIn / srcFps\n      return seg.frameStart + Math.round(localSec * seqFps)',
        '      const localSec = ((Math.round((seconds || 0) * srcFps) - seg.sourceIn) / srcFps)\n      return seg.frameStart + Math.round(localSec * seqFps)')],
  ]
  for (const [what, mutate] of MUT14) {
    const m = mutate(previewVue)
    check(`[变异] ⑮ ${what} → 源码确实被改了`, m !== previewVue, true)
    check(`[变异] ⑮ ${what} → 判据翻面`, ok14(m), false)
  }
}


// ── ⑳ 多段切片：切片页列表 → 服务端 → Cutter 一条链（S5 改写：旧 PrepareView → stages/slices/ManualSlice）──
// 用户口径不变；S2 把「手动切片 / 添加片段」从预处理搬进切片工作台，锚点换到 ManualSlice.vue。
console.log('\n⑳ 多段切片一条链（列表 → 载荷 → 服务端 → Cutter）')
{
  const projectDataApi = await read('crates/yekitrim-server/src/api/project_data')
  const cutter = await read('crates/yekitrim-core/src/cutting/mod.rs')
  const typesRs = await read('crates/yekitrim-core/src/types/mod.rs')

  const hasList = (s) =>
    s.includes('const sliceRows = ref(') && s.includes('function addSliceRow(')
      && /function removeSliceRow\(i\) \{[\s\S]{0,200}?length <= 1[\s\S]{0,80}?return/.test(s)
  const payloadCompat = (s) => /\.\.\.\(ranges && ranges\.length > 1 \? \{ ranges \} : \{\}\)/.test(s)
  const serverTakesRanges = (s) =>
    /ranges:\s*Vec<EventRangeBody>/.test(s) && /ranges\.len\(\) > 1/.test(s) && /ranges\.push\(/.test(s)
  const cutterMulti = (s) =>
    /fn cut_event\([\s\S]{0,700}?if ranges\.len\(\) <= 1 \{/.test(s)
      && /fn cut_parts_and_concat\(/.test(s) && /fn run_cut_part\(/.test(s)
      && /fn concat_parts_copy\(/.test(s) && /"mpegts"/.test(s)
  const emptyMeansSingle = (s) => {
    const i = s.indexOf('pub fn cut_ranges(&self)')
    if (i < 0) return false
    const body = s.slice(i, i + 700)
    return /if self\.ranges\.is_empty\(\) \{[\s\S]{0,200}?vec!\[EventRange::new\(/.test(body)
      && /self\.ranges\.clone\(\)/.test(body)
  }

  check('⑳ 界面有列表（加段/删段且**只剩一段不给删**）', hasList(manualSlice), true,
    '删成 0 段 = 没有要切的东西，按钮该禁用而不是静默变成别的语义')
  check('⑳ 载荷：多段才带 ranges（单段与老路径同形）', payloadCompat(manualSlice), true,
    '单段也塞 ranges 的话，老服务端/老脚本收到的是另一种形状')
  check('⑳ 服务端认 ranges（首段起、末段末，多段才写进事件）', serverTakesRanges(projectDataApi), true)
  check('⑳ Cutter 多段：逐段剪 ts + concat', cutterMulti(cutter), true)
  check('⑳ `cut_ranges()`：空 = 单段', emptyMeansSingle(typesRs), true)

  const MUT20 = [
    ['载荷一律带 ranges（单段线格式被改）', manualSlice, (s) => s.replace('...(ranges && ranges.length > 1 ? { ranges } : {})', '...(ranges ? { ranges } : {})'), payloadCompat],
    ['删段不再挡"只剩一段"', manualSlice, (s) => s.replace('  if (sliceRows.value.length <= 1) return\n', ''), hasList],
    ['服务端不再按多段处理 ranges', projectDataApi, (s) => s.replace('ranges.len() > 1', 'ranges.len() > 0'), serverTakesRanges],
    ['Cutter 不再逐段剪（多段退化成单段）', cutter, (s) => s.replace('    if ranges.len() <= 1 {', '    if true {'), cutterMulti],
    ['`cut_ranges()` 不再回退单段（空 ranges ⇒ 什么都不切）', typesRs, (s) => s.replace('        } else {\n            self.ranges.clone()\n        }', '        }'), emptyMeansSingle],
  ]
  for (const [what, src2, mutate, still] of MUT20) {
    const m = mutate(src2)
    check('[变异] ⑳ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ⑳ ' + what + ' → 判据翻面', still(m), false)
  }
}


// ── ㉑ 左侧项目列表：最新加入的在最上面（S5 未改锚点，原样恢复）──
console.log('\n㉑ 侧栏项目列表：最新加入的在上（且短标识不跟着顺序变）')
{
  const workbenchStore = await read('webui/src/stores/workbench.js')
  const sideNav = await read('webui/src/components/side/SideNav.vue')

  const newestFirst = (s) =>
    /export function sortProjectsNewestFirst\(list\)/.test(s)
      && /const ca = Number\(a\?\.created_at\) \|\| 0/.test(s)
      && /return cb - ca/.test(s)
      && /return \(Number\(b\?\.id\) \|\| 0\) - \(Number\(a\?\.id\) \|\| 0\)/.test(s)
  const wired = (s) => /return sortProjectsNewestFirst\(list\)/.test(s)
      && /const list = kw[\s\S]{0,400}?: wb\.projects/.test(s)
  const labelsStable = (s) =>
    /const projectLabels = computed\(\(\) => \{[\s\S]{0,600}?sort\(\(a, b\) => Number\(a\.id\) - Number\(b\.id\)\)/.test(s)

  check('㉑ 侧栏排序：created_at 降序（同秒按 id 降序兜底）', newestFirst(workbenchStore), true,
    '服务端是 id 升序；不自己翻就是"老的在最上面"')
  check('㉑ `filteredProjects` 真的走了这个排序（过滤分支也要走）', wired(workbenchStore), true)
  check('㉑ 短标识仍按 id 升序（不随列表顺序变）', labelsStable(sideNav), true)

  const MUT21 = [
    ['排序方向反了（又变成老的在最上面）', workbenchStore, (s) => s.replace('    if (ca !== cb) return cb - ca', '    if (ca !== cb) return ca - cb'), newestFirst],
    ['过滤分支绕过排序（有过滤词时顺序又变回服务端顺序）', workbenchStore, (s) => s.replace('  return sortProjectsNewestFirst(list)', '  return list'), wired],
    ['短标识改成跟着列表顺序算（"项目 3"会换人）', sideNav, (s) => s.replace('  const list = [...(wb.projects || [])].sort((a, b) => Number(a.id) - Number(b.id))', '  const list = [...(wb.projects || [])]'), labelsStable],
  ]
  for (const [what, src2, mutate, still] of MUT21) {
    const m = mutate(src2)
    check('[变异] ㉑ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ㉑ ' + what + ' → 判据翻面', still(m), false)
  }
}


// ── ㉒ 多段片段的「N 段」标记（S5 改写：旧 PolishView/FragmentList → usePolishWorkbench + PolishRail）──
console.log('\n㉒ 多段片段的「N 段」标记（四处卡片墙 + 索引带出 ranges）')
{
  const clipIndex = await read('crates/yekitrim-core/src/cutting/clip_index.rs')
  const cardWall = (s) =>
    /function clipRangeCount\(c\) \{\n  const n = Array\.isArray\(c\?\.meta\?\.ranges\) \? c\.meta\.ranges\.length : 0\n  return n > 1 \? n : 0\n\}/.test(s)
      && /function eventRangeCount\(ev\) \{\n  const n = Array\.isArray\(ev\?\.ranges\) \? ev\.ranges\.length : 0\n  return n > 1 \? n : 0\n\}/.test(s)
      && /v-if="clipRangeCount\(it\.view\.c\)"/.test(s)
      && /v-if="eventRangeCount\(it\.ev\)"/.test(s)
  const polishStrip = (s, rail) =>
    /const segs = Array\.isArray\(c\.meta\?\.ranges\) \? c\.meta\.ranges\.length : 0/.test(s)
      && /segments: segs > 1 \? segs : 0/.test(s)
      && /v-if="r\.segments > 1"/.test(rail)
  const overviewSegs = (s) =>
    /segments: \(Array\.isArray\(meta\.ranges\) \? meta\.ranges\.length : 0\) > 1 \? meta\.ranges\.length : 0/.test(s)
      && /v-if="it\.segments > 1"/.test(s)
  const indexCarries = (s) =>
    /pub ranges: Vec<crate::types::EventRange>,/.test(s)
      && /ranges: if event\.ranges\.len\(\) > 1 \{/.test(s)
      && /if parsed\.len\(\) > 1 \{\n                entry\.ranges = parsed;/.test(s)

  check('㉒ 切片页卡片墙：已剪 + 未剪两种卡片都带标记', cardWall(clipsSection), true)
  check('㉒ 精修 rail 片段行：clipRow 给 segments + 卡片渲染', polishStrip(polishWorkbenchJs, polishRail), true)
  check('㉒ 首页切片总览：条目带 segments + 卡片渲染', overviewSegs(overview), true)
  check('㉒ 索引/片段元数据真的带出 ranges（>1 才带）', indexCarries(clipIndex), true)

  const MUT22 = [
    ['判据放宽成 > 0（单段也会被打成「1 段」）', clipsSection, (s) => s.replace('  return n > 1 ? n : 0', '  return n', 1), cardWall],
    ['切片页少了一处渲染（未剪切事件看不出"将切 N 段"）', clipsSection, (s) => s.replace('v-if="eventRangeCount(it.ev)"', 'v-if="false"'), cardWall],
    ['精修片段条不再给 segments（那边看不出来）', polishWorkbenchJs, (s) => s.replace('      segments: segs > 1 ? segs : 0,\n', ''), (m) => polishStrip(m, polishRail)],
    ['片段卡不渲染标记', polishRail, (s) => s.replace('v-if="r.segments > 1"', 'v-if="false"'), (m) => polishStrip(polishWorkbenchJs, m)],
    ['首页总览不带 segments', overview, (s) => s.replace('        segments: (Array.isArray(meta.ranges) ? meta.ranges.length : 0) > 1 ? meta.ranges.length : 0,\n', ''), overviewSegs],
    ['索引条目丢掉 ranges（卡片无从得知）', clipIndex, (s) => s.replace('    pub ranges: Vec<crate::types::EventRange>,\n', ''), indexCarries],
  ]
  for (const [what, src2, mutate, still] of MUT22) {
    const m = mutate(src2)
    check('[变异] ㉒ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ㉒ ' + what + ' → 判据翻面', still(m), false)
  }
}


// ── ㉓ 字幕轨道的搜索（上一个/下一个）+ 滚轮缩放（用户口径 2026-10-06）──
//
// 用户原话：「预处理界面的字幕轨道增加一个搜索功能，可以进行下一个上一个的进行，方便找位置。
// 在字幕轨道用鼠标滚轮会缩小放大，当前是默认的为最大，这样好操控。」
//
// 两条各有一个**必须钉死**的点：
//   ① 搜索：命中表大小写不敏感、上下一个会循环、当前命中在轨道上真亮；
//   ② 滚轮：`@wheel` **不许是 `.passive`**（passive 监听器里 `preventDefault()` 无效，
//      浏览器照样把页面滚走 ⇒ 缩放与滚动打架），且必须 `preventDefault` + 以鼠标位置为锚
//      + `Shift+滚轮` 让路给滚动。
console.log('\n㉓ 字幕轨道：搜索（上一个/下一个）+ 滚轮缩放')
{
  const track = await read('webui/src/components/prepare/SubtitleTrack.vue')

  const searchUi = (s) =>
    /class="track-search"/.test(s)
      && /placeholder="搜索字幕内容/.test(s)
      && /@click="searchStep\(-1\)"/.test(s)
      && /@click="searchStep\(1\)"/.test(s)
      && /@keydown\.enter\.prevent="searchStep\(\$event\.shiftKey \? -1 : 1\)"/.test(s)
  const hitLogic = (s) =>
    /const hits = computed\(\(\) => \{[\s\S]{0,400}?toLowerCase\(\)/.test(s)
      && /\.toLowerCase\(\)\.includes\(q\)/.test(s)
      && /hit: hitSet\.value\.has\(i\)/.test(s)
      && /hitCur: hitPos\.value >= 0 && hits\.value\[hitPos\.value\] === i/.test(s)
      && /watch\(query, \(\) => \{ hitPos\.value = -1 \}\)/.test(s)
  const wheelZoom = (s) =>
    /@wheel="onWheel"/.test(s)
      && !/@wheel\.passive/.test(s)
      && /function onWheel\(e\) \{[\s\S]{0,700}?e\.preventDefault\(\)/.test(s)
      && /if \(e\.shiftKey\) return/.test(s)
      && /const anchorTime = \(el\.scrollLeft \+ cursorX\) \/ \(scale\.value \|\| 1\)/.test(s)
      && /Math\.max\(0, Math\.min\(scaleList\.value\.length - 1, scaleIdx\.value \+ \(e\.deltaY < 0 \? 1 : -1\)\)\)/.test(s)

  check('㉓ 搜索行在（输入框 + 上一个/下一个 + Enter/Shift+Enter）', searchUi(track), true)
  check('㉓ 命中表大小写不敏感 + 命中块高亮 + 改词清当前位置', hitLogic(track), true)
  check('㉓ 滚轮 = 缩放（非 passive + preventDefault + 鼠标锚点 + Shift 让路）', wheelZoom(track), true)

  const MUT23 = [
    ['滚轮监听改回 `.passive`（preventDefault 失效 ⇒ 缩放和滚动打架）', track,
      (s) => s.replace('@wheel="onWheel"', '@wheel.passive="onWheel"'), wheelZoom],
    ['滚轮不再 preventDefault（页面跟着滚）', track,
      (s) => s.replace('  e.preventDefault()\n', ''), wheelZoom],
    ['Shift+滚轮也让路没了（没法用滚轮滚动了）', track,
      (s) => s.replace('  if (e.shiftKey) return          // 留给浏览器横向滚\n', ''), wheelZoom],
    ['缩放不再以鼠标位置为锚（缩完跳到别处）', track,
      (s) => s.replace('const anchorTime = (el.scrollLeft + cursorX) / (scale.value || 1)', 'const anchorTime = 0'), wheelZoom],
    ['命中表不再忽略大小写（大写查询查不到）', track,
      (s) => s.replace('.toLowerCase().includes(q)', '.includes(q)'), hitLogic],
    ['命中块不再高亮（找不到位置）', track,
      (s) => s.replace('      hit: hitSet.value.has(i),', '      hit: false,'), hitLogic],
    ['「下一个」按钮摘掉（只剩键盘，鼠标党没法用）', track,
      (s) => s.replace('@click="searchStep(1)"', '@click="() => {}"'), searchUi],
  ]
  for (const [what, src, mutate, still] of MUT23) {
    const m = mutate(src)
    check(`[变异] ㉓ ${what} → 源码确实被改了`, m !== src, true)
    check(`[变异] ㉓ ${what} → 判据翻面`, still(m), false)
  }
}

// ── ㉔ 多段切片：选段（S5 改写：旧 PrepareView → stages/slices/ManualSlice）──
console.log('\n㉔ 多段切片：选段（入点/出点只作用于选中那段）')
{
  const rowSelectable = (s) =>
    /class="slice-row"[\s\S]{0,160}?:class="\{ on: i === activeRow \}"[\s\S]{0,300}?@click="activeRow = i"/.test(s)
      && !/v-model\.number="r\.start"\s*\n\s*:title="'第 '[\s\S]{0,120}?@click\.stop/.test(s)
      && /@focus="activeRow = i"/.test(s)
  const pickButton = (s) =>
    /class="seg-pick"[\s\S]{0,700}?@click\.stop="activeRow = i"/.test(s)
      && /\.seg-pick\.on \{/.test(s)
      && /\.slice-row\.on \{ background: var\(--chip-bg\); border-left-color:/.test(s)
  const autoNewest = (s) =>
    /function addSliceRow\(\) \{[\s\S]{0,400}?activeRow\.value = sliceRows\.value\.length - 1/.test(s)
  const showsWhich = (s) =>
    /function markHint\(which\)/.test(s)
      && /编辑中 <b class="seg-cur-num">\{\{ activeRow \+ 1 \}\}<\/b>/.test(s)
      && /const row = sliceRows\.value\[activeRow\.value\] \|\| sliceRows\.value\[0\]/.test(s)

  check('㉔ 整行/输入框都能换段（输入框不许 `@click.stop`）', rowSelectable(manualSlice), true)
  check('㉔ 有显式选段按钮 + 选中态一眼看得见（左侧色条）', pickButton(manualSlice), true)
  check('㉔ 新建段自动转到最新段', autoNewest(manualSlice), true)
  check('㉔ 界面写得出"编辑中第 N 段"、标记按钮 title 说出落点', showsWhich(manualSlice), true)

  const MUT24 = [
    ['输入框又挂回 `@click.stop`（改数字后换不了段 —— 就是这个 bug）', manualSlice,
      (s) => s.replace('              @focus="activeRow = i"', '              @click.stop'), rowSelectable],
    ['去掉输入框的 `@focus` 选段', manualSlice,
      (s) => s.replaceAll(' @focus="activeRow = i"', ''), rowSelectable],
    ['整行不再可点选', manualSlice,
      (s) => s.replace('            @click="activeRow = i"\n', ''), rowSelectable],
    ['选段按钮摘掉', manualSlice,
      (s) => s.replace(/<button\s+class="seg-pick"[\s\S]{0,900}?<\/button>/, ''), pickButton],
    ['新建段不再自动转到最新段', manualSlice,
      (s) => s.replace('  activeRow.value = sliceRows.value.length - 1\n', ''), autoNewest],
    ['界面上不再写"编辑中第 N 段"', manualSlice,
      (s) => s.replace(/<template v-if="sliceRows\.length > 1">[\s\S]{0,120}?<\/template>/, ''), showsWhich],
  ]
  for (const [what, src2, mutate, still] of MUT24) {
    const m = mutate(src2)
    check('[变异] ㉔ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ㉔ ' + what + ' → 判据翻面', still(m), false)
  }
}


// ── ㉕ 多段切片：每段都上色 + 缩放底线 = 全长度（S5 改写；S5c 在 ManualSlice 补回多段色带）──
// 旧 PrepareView 的 `:ranges="sliceRows"` / `:active-range="activeRow"` 随旧页删除；S5c 在新页
// ManualSlice 里加了 sliceBands（全部段各一条 + 同一套 segColor + 当前段高亮 + 可点选换段），
// 这里同时钉 SubtitleTrack 的旧轨道实现与 ManualSlice 的新接线。
console.log('\n㉕ 多段：每段上色 + 缩到底 = 全长度')
{
  const track = await read('webui/src/components/prepare/SubtitleTrack.vue')
  const utils = await read('webui/src/utils.js')

  const palette = (s) =>
    /export const SEG_COLORS = \[/.test(s) && /export function segColor\(i\)/.test(s)
      && (s.match(/line: 'rgba\(/g) || []).length >= 6
  const everyBand = (s) =>
    /ranges: \{ type: Array, default: \(\) => \[\] \}/.test(s)
      && /activeRange: \{ type: Number, default: 0 \}/.test(s)
      && /const list = \(props\.ranges \|\| \[\]\)\.length\n\s*\? props\.ranges\n\s*: \[\{ start: props\.markIn, end: props\.markOut \}\]/.test(s)
      && /const c = segColor\(i\)/.test(s)
      && /on: i === \(Number\(props\.activeRange\) \|\| 0\),/.test(s)
      && /v-for="b in bands"/.test(s)
  const dynamicFloor = (s) =>
    /const fitScale = computed\(\(\) => \{[\s\S]{0,220}?Math\.min\(SCALES\[0\], viewWidth\(\) \/ s\)/.test(s)
      && /const scaleList = computed\(\(\) => \[fitScale\.value, \.\.\.SCALES\.filter\(\(v\) => v > fitScale\.value\)\]/.test(s)
      && /const scale = computed\(\(\) => scaleList\.value\[/.test(s)
  const wired = (s) => /:style="\{ borderColor: segColor\(i\)\.line/.test(s)
  const sliceBandsWired = (s) =>
    /const sliceBands = computed\(/.test(s)
      && /const c = segColor\(i\)/.test(s)
      && /v-for="b in sliceBands"/.test(s)
      && /:class="\{ on: b\.on \}"/.test(s)
      && /fmtClock\(b\.start\)/.test(s)
      && /const on = i === activeRow\.value/.test(s)
      && /const sliceBandSpan = computed\(/.test(s)

  check('㉕ 共享调色板（≥6 色 + `segColor(i)`）', palette(utils), true)
  check('㉕ 轨道：每段一条色带（不是只标当前那段）', everyBand(track), true)
  check('㉕ 缩到底那一档是动态算的（可用宽度 / 总时长）', dynamicFloor(track), true)
  check('㉕ 列表段号用同一套色（ManualSlice 的 seg-pick 仍走 segColor）', wired(manualSlice), true)
  check('㉕ 新页 ManualSlice 接回多段色带（sliceBands：全部段 + segColor + 当前段高亮）', sliceBandsWired(manualSlice), true)

  const MUT25 = [
    ['轨道只画当前那段（回到用户反对的行为）', track,
      (s) => s.replace('    ? props.ranges\n', '    ? [props.ranges[Number(props.activeRange) || 0] || { start: 0, end: 0 }]\n'), everyBand],
    ['每段用同一个颜色（分不出第几段）', track,
      (s) => s.replace('    const c = segColor(i)', '    const c = segColor(0)'), everyBand],
    ['缩到底那一档写回固定 0.5（3 小时放不下）', track,
      (s) => s.replace('  return Math.min(SCALES[0], viewWidth() / s)', '  return SCALES[0]'), dynamicFloor],
    ['列表段号不再上色（与色带对不上）', manualSlice,
      (s) => s.replace(':style="{ borderColor: segColor(i).line, color: segColor(i).line,', ':style="{'), wired],
    ['色带只画当前那段（回到用户反对的行为）', manualSlice,
      (s) => s.replace('v-for="b in sliceBands"', 'v-for="b in sliceBands.slice(activeRow, activeRow + 1)"'), sliceBandsWired],
    ['新页色带每段用同一个颜色（分不出第几段）', manualSlice,
      (s) => s.replace('    const c = segColor(i)', '    const c = segColor(0)'), sliceBandsWired],
    ['新页色带当前段不再高亮', manualSlice,
      (s) => s.replace('    const on = i === activeRow.value', '    const on = false'), sliceBandsWired],
    ['调色板缩到 2 色', utils,
      (s) => s.replace(/export const SEG_COLORS = \[[\s\S]*?\n\]\n/, "export const SEG_COLORS = [\n  { line: 'rgba(1,1,1,.9)', fill: 'rgba(1,1,1,.2)' },\n]\n"), palette],
  ]
  for (const [what, src2, mutate, still] of MUT25) {
    const m = mutate(src2)
    check('[变异] ㉕ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ㉕ ' + what + ' → 判据翻面', still(m), false)
  }
}


// ── ㉖ 播放区时间读数必须同时给秒数（S5 改写：旧 PrepareView → PrepareWorkbench + usePrepareWorkbench）──
console.log('\n㉖ 播放区读数：时钟 + 总秒数')
{
  const secsUi = (s) =>
    /class="muted small mono cur-secs"[\s\S]{0,160}?\{\{ fmtSecs\(currentTime\) \}\}/.test(s)
  const secsFn = (s) => /function fmtSecs\(t\) \{[\s\S]{0,200}?toFixed\(1\) \+ 's'/.test(s)
  check('㉖ 预处理播放区同时显示时钟与总秒数', secsUi(prepareWorkbench) && secsFn(prepareWorkbenchJs), true,
    '只有 09:36.5 的话，填进点/出点时还得自己心算')
  check('㉖ 手动切片播放器也给秒数（ManualSlice 同口径）',
    /\{\{ fmtSecs\(currentTime\) \}\}/.test(manualSlice) && secsFn(manualSlice), true)
  const MUT26 = [
    ['秒数读数摘掉', prepareWorkbench,
      (s) => s.replace(/\s*<span class="muted small mono cur-secs"[^>]*>[^<]*<\/span>/, ''), secsUi],
    ['秒数不带单位/精度（填不进那两个框）', prepareWorkbenchJs,
      (s) => s.replace("return (Math.max(0, Number(t) || 0)).toFixed(1) + 's'", 'return Math.max(0, Number(t) || 0)'), secsFn],
  ]
  for (const [what, src2, mutate, still] of MUT26) {
    const m = mutate(src2)
    check('[变异] ㉖ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ㉖ ' + what + ' → 判据翻面', still(m), false)
  }
}


// ── ㉗ LLM 剪辑在右 dock 的「LLM 预设」页签（右栏两页签：画面与轨道 → LLM 预设）──
console.log('\n㉗ LLM 剪辑在右 dock「LLM 预设」页签')
{
  const llmTab = (s) => /dockTab === 'llm'/.test(s) && /<PolishLlmPreset/.test(s)
  const tabOrder = (s) => {
    const at = s.indexOf('<div class="dock-tabs">')
    if (at < 0) return false
    const end = s.indexOf('</div>', at)
    const b = s.slice(at, end)
    const si = b.indexOf("dockTab === 'settings'")
    const li = b.indexOf("dockTab === 'llm'")
    return si >= 0 && li >= 0 && si < li
  }
  const notInSettings = (s) => !/runLlm|runLlmJob|runLlmSegment/.test(s)
  const llmActions = (s) => /@click="runAll"/.test(s) && /function redoSeg\(/.test(s) && /@click="redoSeg\(i\)"/.test(s)
  check('㉗ 右 dock 有「LLM 预设」页签并渲染 PolishLlmPreset', llmTab(polishWorkbench), true)
  check('㉗ 页签顺序：画面与轨道 → LLM 预设（阶段设置里没有 LLM 剪辑）', tabOrder(polishWorkbench) && notInSettings(polishSettings), true)
  check('㉗ LLM 预设页签接全部重做 + 只重做本段（runAll / redoSeg）', llmActions(polishLlmPreset), true)
  const MUT27 = [
    ['dock 里的 LLM 页签摘掉（能力静默消失）', polishWorkbench,
      (s) => s.replaceAll("dockTab === 'llm'", "dockTab === 'llmX'"), llmTab],
    ['两页签顺序颠倒（LLM 排到画面与轨道前）', polishWorkbench,
      (s) => s.replace("dockTab === 'settings'", "dockTab === 'tmpSwap'").replaceAll("dockTab === 'llm'", "dockTab === 'settings'").replace("dockTab === 'tmpSwap'", "dockTab === 'llm'"), tabOrder],
    ['阶段设置里塞回 runLlm（两处入口）', polishSettings,
      (s) => s + '\nrunLlm(', notInSettings],
    ['智能剪辑按钮不再接 runAll（点不动）', polishLlmPreset,
      (s) => s.replace('@click="runAll"', '@click="() => {}"'), llmActions],
  ]
  for (const [what, src2, mutate, still] of MUT27) {
    const m = mutate(src2)
    check('[变异] ㉗ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ㉗ ' + what + ' → 判据翻面', still(m), false)
  }
}


// ── ㉘ 复合片段的「各段源区间」（S5 改写：旧 FragmentList → PolishRail；S5c 补回 rangesHint title）──
// 旧 FragmentList 的 `:title="rangesHint(r.ranges)"` 随旧页消失；S5c 在 PolishRail 的「N 段」chip 上
// 补回同一出口（clipRow 带 ranges）。这里同时钉 HomeClipsOverview 与 PolishRail。
console.log('\n㉘ 复合片段的「各段源区间」（可见 + 单一出口）')
{
  const utils = await read('webui/src/utils.js')
  const homeOverview = await read('webui/src/components/HomeClipsOverview.vue')
  const formatter = (s) =>
    s.includes('export function compoundRanges(src) {')
    && s.includes('  return out.length > 1 ? out : []')
    && s.includes('export function rangesGapSecs(src) {')
    && s.includes('export function rangesText(src) {')
    && s.includes('export function rangesHint(src) {')
    && s.includes('export function fmtSpan(sec) {')
    && s.includes('export function segMark(i) {')
  const cardRow = (s) =>
    (s.match(/class="range-line"/g) || []).length === 2
    && s.includes('ranges: compoundRanges(meta)')
    && s.includes('ranges: compoundRanges(ev)')
    && s.includes('gap: rangesGapSecs(meta)')
    && s.includes('v-for="(r, i) in it.ranges"')
    && s.includes('{{ fmtSpan(r.start) }}–{{ fmtSpan(r.end) }}')
    && s.includes('{{ segMark(i) }}')
  const titles = (ov) => (ov.match(/:title="rangesHint\(it\.ranges\)"/g) || []).length === 1
  const railTitle = (rail, wb) => /:title="rangesHint\(r\.ranges\)"/.test(rail) && /ranges: segs > 1 \? c\.meta\.ranges : \[\]/.test(wb)
  const gapSpan = (s) =>
    s.includes('const span = Math.max(...rs.map((r) => r.end)) - Math.min(...rs.map((r) => r.start))')
  check('㉘ 区间文案只有一个出口（utils 的六个函数齐备）', formatter(utils), true)
  check('㉘ 切片页两种卡片都有可见区间行（各段起–止 + 段号）', cardRow(clipsSection), true)
  check('㉘ 首页总览的 title 走同一个出口', titles(homeOverview), true)
  check('㉘ 精修 rail「N 段」chip 的 title 走 rangesHint（clipRow 带 ranges）', railTitle(polishRail, polishWorkbenchJs), true)
  check('㉘ 不再有手拼的区间文案（`**` 那种会原样显示的强调）',
    !/\*\*分段剪/.test(clipsSection + homeOverview), true)
  check('㉘ 空隙外沿取 max(end) − min(start)（重叠段不许少算）', gapSpan(utils), true)
  const MUT28 = [
    ['区间判据放宽（单段也当复合片段渲染）', utils,
      (s) => s.replace('  return out.length > 1 ? out : []', '  return out'), formatter],
    ['`rangesText` 被删（行内串没人拼得出来）', utils,
      (s) => s.replace('export function rangesText(src) {', 'function rangesTextGone(src) {'), formatter],
    ['切片页已剪卡片那行不渲染区间', clipsSection,
      (s) => s.replace('class="range-line"', 'class="range-line-gone"'), cardRow],
    ['未剪切事件卡片不再给 `ranges`（看不出"将切哪几段"）', clipsSection,
      (s) => s.replace('ranges: compoundRanges(ev),', ''), cardRow],
    ['首页总览退回只给段数（区间又看不见了）', homeOverview,
      (s) => s.replace(':title="rangesHint(it.ranges)"', ':title="it.segments + \' 段\'"'), titles],
    ['精修 rail 的「N 段」chip 丢掉 rangesHint title', polishRail,
      (s) => s.replace(' :title="rangesHint(r.ranges)"', ''), (m) => railTitle(m, polishWorkbenchJs)],
    ['clipRow 不再带 ranges（rail 的 title 无从拼）', polishWorkbenchJs,
      (s) => s.replace('      ranges: segs > 1 ? c.meta.ranges : [],\n', ''), (m) => railTitle(polishRail, m)],
    ['空隙外沿退回"最后一段的 end"（重叠段少算）', utils,
      (s) => s.replace('const span = Math.max(...rs.map((r) => r.end)) - Math.min(...rs.map((r) => r.start))',
        'const span = rs[rs.length - 1].end - rs[0].start'), gapSpan],
  ]
  for (const [what, src2, mutate, still] of MUT28) {
    const m = mutate(src2)
    check('[变异] ㉘ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ㉘ ' + what + ' → 判据翻面', still(m), false)
  }
}


// ── ㉙ 重叠的段必须并成一段（S5 改写：预处理页 → ManualSlice；core/写侧不变）──
console.log('\n㉙ 重叠的段并成一段（核心 + 写侧 + 切片页提示）')
{
  const coreTypes = await read('crates/yekitrim-core/src/types/mod.rs')
  const projectData = await read('crates/yekitrim-server/src/api/project_data')
  const coreMerge = (s) =>
    s.includes('pub fn merge_overlapping_ranges(ranges: &mut Vec<EventRange>) {')
    && s.includes('        merge_overlapping_ranges(&mut self.ranges);')
    && s.includes('Some(last) if r.start <= last.end + 1e-6 => {')
  const writeSide = (s) =>
    s.includes('yekitrim_core::types::merge_overlapping_ranges(&mut ranges);')
  const prepareUi = (s) =>
    s.includes('const sliceOverlaps = computed(() => {')
    && s.includes('if (rs[k].start <= rs[k - 1].end + 1e-6) out.push(rs[k].i + 1)')
    && s.includes('v-if="sliceOverlaps.length"')
    && s.includes('class="seg-overlap"')
    && s.includes('if (r.start <= lastEnd) {')
  check('㉙ core 只有一份并段逻辑（`normalize_ranges` 走它，只并相接/重叠）', coreMerge(coreTypes), true)
  check('㉙ 写侧 create-event 真的调了它（手工那条路不再落盘重叠）', writeSide(projectData), true)
  check('㉙ 切片页会提示重叠 + 总时长按并集算（ManualSlice）', prepareUi(manualSlice), true)
  const MUT29 = [
    ['并段判据放宽（把"有内容的空隙"也并了 —— 分段剪的语义没了）', coreTypes,
      (s) => s.replace('Some(last) if r.start <= last.end + 1e-6 => {',
        'Some(last) if r.start <= last.end + 60.0 => {'), coreMerge],
    ['`normalize_ranges` 不再走并段（分散合并/索引那条路又漏了）', coreTypes,
      (s) => s.replace('        merge_overlapping_ranges(&mut self.ranges);', ''), coreMerge],
    ['写侧不再并（手工标的重叠照旧剪两遍）', projectData,
      (s) => s.replace('    yekitrim_core::types::merge_overlapping_ranges(&mut ranges);', ''), writeSide],
    ['切片页不再提示重叠', manualSlice,
      (s) => s.replace('v-if="sliceOverlaps.length"', 'v-if="false"'), prepareUi],
    ['总时长退回"各段直接相加"（与剪出来的长度对不上）', manualSlice,
      (s) => s.replace('    if (r.start <= lastEnd) {', '    if (false) {'), prepareUi],
  ]
  for (const [what, src2, mutate, still] of MUT29) {
    const m = mutate(src2)
    check('[变异] ㉙ ' + what + ' → 源码确实被改了', m !== src2, true)
    check('[变异] ㉙ ' + what + ' → 判据翻面', still(m), false)
  }
}


console.log('\n㉚ 切片总览搜索（按需拉取 + 弹幕正文可读化）')
{
  const utils = await read('webui/src/utils.js')
  const ov = await read('webui/src/components/HomeClipsOverview.vue')

  // ① dmPlain：只此一份，且两条替换都在（`{...}` 覆写块 + `\N` 转义）
  const dmPlain = (s) =>
    /export function dmPlain\(s\)/.test(s)
    && /\.replace\(\/\\\{\[\^\}\]\*\\\}\/g, ''\)/.test(s)
    && /replace\(\/\\\\\[Nnh\]\/g/.test(s)
  // ② 总览里必须**真的用了**它（定义了但没接上 = 白搭）
  const usesDmPlain = (s) => /import \{[^}]*dmPlain[^}]*\} from '\.\.\/utils'/.test(s) && /\.map\(dmPlain\)/.test(s)
  // ③ 按需：只在 searchIn 变化 / 装载后调 ensureText，且带 want 门
  const onDemand = (s) =>
    /const wantSub = searchIn\.subtitle && b\.subs === null/.test(s)
    && /const wantDm = searchIn\.danmaku && b\.dm === null/.test(s)
    && /if \(\(!wantSub && !wantDm\) \|\| fetching\[pid\]\) continue/.test(s)
  // ④ 两桶一个接口（别退回两个接口 = 24 个请求）
  const oneEndpoint = (s) => /projectData\.searchText\(/.test(s) && !/projectData\.danmakuText\(/.test(s)

  check('㉚ `dmPlain` 只此一份（ASS 覆写块 + \\N 转义都摘）', dmPlain(utils), true)
  check('㉚ 总览真的接了 `dmPlain`（定义了不接等于白搭）', usesDmPlain(ov), true)
  check('㉚ 取字幕/弹幕走**按需 + 分桶门**（勾一个不连带拉另一个）', onDemand(ov), true)
  check('㉚ 两桶一个接口（`searchText`，不回退成两个接口）', oneEndpoint(ov), true)

  const MUT30 = [
    ['弹幕正文不摘 ASS 标签（卡片显示标签串、搜 move 命中全部）', ov,
      (s) => s.replace('.map(dmPlain)', '.map((x) => x)'), usesDmPlain],
    ['`dmPlain` 不摘覆写块（只处理 \\N）', utils,
      (s) => s.replace(".replace(/\\{[^}]*\\}/g, '')", '.replace(/(?:)/g, "")'), dmPlain],
    ['按需门退化成"勾了就全拉"（勾字幕连弹幕一起拉）', ov,
      (s) => s.replace('const wantDm = searchIn.danmaku && b.dm === null', 'const wantDm = true'), onDemand],
    ['退回两个接口（每项目两发 = 24 个请求）', ov,
      (s) => s.replace('projectData.searchText(', 'projectData.danmakuText('), oneEndpoint]
  ]
  for (const [what, src, mutate, still] of MUT30) {
    const m = mutate(src)
    check(`[变异] ㉚ ${what} → 源码确实被改了`, m !== src, true)
    check(`[变异] ㉚ ${what} → 判据翻面`, still(m), false)
  }
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// ㉛ **控件契约**（2026-10-15，P2）—— "加字段 = 改词汇表一行"这句话的判据
//
// 背景：`autoFields` 已经能从 `spec/effects.json` 的 `fields[]` 派生控件（P1，2026-10）。
// 但那条路**没有门禁**，于是它随时可能退化成"面板里手写控件 + 词汇表字段没人接"——
// 而那正是它被做出来要解决的那个问题（"加了字段但面板没有控件"，零报错）。
//
// 五条硬规矩，**每一条都对应一种静默失败**：
//  ① 字段只许来自词汇表（面板手写 `<input>` 绑事件字段 = 绕过 `fields[]`）
//  ② 专用块漏掉的字段必须自动补（兜底块被删 ⇒ 那一整类字段消失）
//  ③ 排除清单不许吃掉词汇表里的字段（两控件写同一字段 = 写回时后者赢）
//  ④ 每个 `ui` 类型必须真的有控件（认不出 ⇒ 静默退化成文本框）
//  ⑤ 空串写 `undefined`（写 `''` ⇒ serde 读成 `Some("")` ⇒ 解析报"无法识别"）
// ---------------------------------------------------------------------------
{
  console.log('\n㉛ 控件契约（加字段 = 改词汇表一行；每条带变异自证）')

  const spec = JSON.parse(await read('spec/effects.json'))
  const vocabFields = new Set()
  for (const e of spec.effects) for (const f of (e.fields || [])) vocabFields.add(f.name)

  const autoFieldsCalls = (timelineEditor.match(/autoFields\(/g) || []).length
  check('㉛ 属性面板有 >=4 处 autoFields（专用块 + 兜底），字段由词汇表派生', autoFieldsCalls >= 4, true)

  const hasCatchAll = /autoFields\(selItem\.type\)/.test(timelineEditor)
  check('㉛ 兜底块 autoFields(selItem.type) 存在（专用块没覆盖的字段靠它露出）', hasCatchAll, true)

  const dedMatch = timelineEditor.match(/const DEDICATED_FIELDS = new Set\(\[([\s\S]*?)\]\)/)
  const ded = dedMatch ? [...dedMatch[1].matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1]) : []
  // 「结构位」字段：它们**本来就该由专用块画**（不是被排除清单顺手吃掉的普通标量）。
  // ⚠️ 新增这类字段时**只加这一处**（同时加 `TimelineEditor` 的 DEDICATED_FIELDS）——
  //    `manual_pos`（2026-10-20 起在 spec 里声明）与 `x`/`y` 同一族：逐块落点，面板有专门那个「落点」块。
  const STRUCTURAL = new Set(['kind', 'text', 'sticker_tag', 'keyword', 'name', 'source', 'x', 'y', 'manual_pos', 'color', 'sfx', 'sfx_volume', 'intensity', 'manual', 'end', 'volume'])
  const overreach = ded.filter((f) => vocabFields.has(f) && !STRUCTURAL.has(f))
  check('㉛ DEDICATED_FIELDS 没有吃掉词汇表里的标量字段', overreach, [])

  // ⚠️ `ui` 有两个消费者，缺一不可：① 专用块（`DEDICATED_FIELDS`，如 color/intensity/volume）
  //    ② `autoFields` 的 `controlKind`（switch/select/number/text）。
  //    判据是"**至少被一个认领**"——只查 controlKind 会把专用块那批误判成缺陷。
  const uiValues = new Map()
  for (const e of spec.effects) for (const f of (e.fields || [])) if (f.ui) uiValues.set(f.ui, f.name)
  const knownUi = new Set(['switch', 'select', 'number', 'text'])
  // 专用块认领的 ui（它们由各专用块自己渲染，不走 controlKind）
  const dedicatedUi = new Set(['color', 'color_list', 'slider', 'intensity'])
  const unknownUi = [...uiValues.keys()].filter((u) => !knownUi.has(u) && !dedicatedUi.has(u))
  check('㉛ 词汇表每个 ui 都被某个消费者认领（专用块或 controlKind）', unknownUi, [])

  const nullishWrite = /props\.ev\[props\.f\.name\] = v === '' \? undefined : v/.test(timelineEditor)
  check('㉛ FieldControl 空串写 undefined（不写空串 —— serde 会读成 Some(空串)）', nullishWrite, true)

  const MUT31 = [
    ['专用块不再派生（字段名换成不存在的函数）', timelineEditor,
      (s) => s.replace(/autoFields\(/g, 'legacyFields('),
      (s) => (s.match(/autoFields\(/g) || []).length >= 4],
    // ⚠️ 这里原先变异的是 `autoFields(selItem.type)` 的**调用形态**；现在兜底块多了
    //    `hasDedicatedBranch` 那道门，把"新字段还能自动冒出来吗"表达成**门被拆掉**更准 ——
    //    门一拆，有专用支的类型就会重复渲染（症状是重复，不是"新字段不出现"）。
    ['兜底块的门被拆掉（有专用支的类型会每个字段出两遍）', timelineEditor,
      (s) => s.replace('v-if="!hasDedicatedBranch(selItem.type)"', 'v-if="true"'),
      (s) => /v-if="!hasDedicatedBranch\(selItem\.type\)"/.test(s)],
    ['DEDICATED_FIELDS 吃掉标量字段 opacity', timelineEditor,
      (s) => s.replace("'color', 'intensity'", "'color', 'intensity', 'opacity'"),
      (s) => {
        const m = s.match(/const DEDICATED_FIELDS = new Set\(\[([\s\S]*?)\]\)/)
        const d = m ? [...m[1].matchAll(/'([a-z_0-9]+)'/g)].map((x) => x[1]) : []
        return d.filter((f) => vocabFields.has(f) && !STRUCTURAL.has(f)).length === 0
      }],
    ['空串写回退化成空串（serde 读成 Some(空串)）', timelineEditor,
      (s) => s.replace("v === '' ? undefined : v", 'v'),
      (s) => /props\.ev\[props\.f\.name\] = v === '' \? undefined : v/.test(s)]
  ]
  for (const [what, src, mutate, still] of MUT31) {
    const m = mutate(src)
    check(`[变异] ㉛ ${what} → 源码确实被改了`, m !== src, true)
    check(`[变异] ㉛ ${what} → 判据翻面`, still(m), false)
  }
}

// ㉜ **一个字段只许出一个控件**（2026-10-15，用户报「一长串重复」）
//
// 背景：`element` 支既有**自己的** skip 表派生的控件（专用块那几行），
// 又会被**兜底块** `autoFields(selItem.type)` 再派生一遍 —— 于是
// `style / anim / style_anim / effect_anim / transition_anim / layout_angle_deg / pos`
// **每个都出两遍**，面板上看就是"一长串重复的属性"，而且**零报错**。
//
// 根因是兜底块的**存在理由**没被写下来：它服务的是"这个类型**没有**专用支"，
// 而 `element` **有**。⇒ 判据 = 兜底块必须显式跳过 element。
//
// ⚠️ 这条一旦退化，用户看到的是"每个属性都有两遍"，而构建、两条门禁、九条前端判据**全绿**。
// ---------------------------------------------------------------------------
{
  console.log('\n㉜ 属性面板不重复渲染（每条带变异自证）')

  // ⚠️ 兜底块必须**按"有没有专用支"门控**（2026-10-15 二次修）。
  //    第一版这里钉的是字面量 `!== 'element'` —— 那条判据**只保住了 element**，
  //    而 `camera` / `overlay` 照旧重复（用户贴图就是那次）。
  //    现在钉的是**机制**：`hasDedicatedBranch` + 那张表（表与模板的差集由 ㉞ 算）。
  const catchAllGuarded = /v-if="!hasDedicatedBranch\(selItem\.type\)"/.test(timelineEditor)
  check('㉜ 兜底块按 hasDedicatedBranch 门控（有专用支的一律跳过）', catchAllGuarded, true)

  // 真·重复检测：把两处 skip 表取出来求交集，交集必须为空。
  // ⚠️ 判据是**算出来的**，不是"某个字符串还在不在"—— 改 skip 表也能被抓到。
  // skip 表现在是具名常量 `ELEMENT_DEDICATED`（漏字段就是出两遍，所以它得能被机器读）。
  const elSkipMatch = timelineEditor.match(/const ELEMENT_DEDICATED = \[([\s\S]*?)\n\]/)
  const elSkip = elSkipMatch ? new Set([...elSkipMatch[1].matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1])) : null
  const dedMatch2 = timelineEditor.match(/const DEDICATED_FIELDS = new Set\(\[([\s\S]*?)\]\)/)
  const ded2 = dedMatch2 ? new Set([...dedMatch2[1].matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1])) : null
  check('㉜ 能取到 element 的 skip 表与 DEDICATED_FIELDS', !!(elSkip && ded2), true)
  // ⚠️ 常量必须**真的被用**：写了个常量却还在模板里内联旧数组 = 声明与实现分叉。
  check('㉜ element 支用 ELEMENT_DEDICATED（不是内联数组）',
    /autoFields\(selItem\.type, ELEMENT_DEDICATED\)/.test(timelineEditor), true)
  // ⚠️⚠️ **专用块真正渲染过的那四个必须都在表里** —— 这是本轮漏掉的那四个，
  //     逐个点名钉住：漏任一个，面板上就是"那个属性出两遍"。
  for (const must of ['style_anim', 'transition_anim', 'effect_anim', 'layout_angle_deg']) {
    check(`㉜ 专用块渲染的 ${must} 已在 skip 表里（否则出两遍）`, elSkip.has(must), true)
  }

  // element 的**词表字段**里，既没被专用块吃掉、也没被 element skip 点名的 = 真正会渲染的那些。
  const specEl = JSON.parse(await read('spec/effects.json')).effects.find((e) => e.id === 'element')
  const elFields = (specEl?.fields || []).map((f) => f.name)
  // 上一支实际渲染的 = 词表字段 − DEDICATED − elementSkip。
  const renderedByFirst = elFields.filter((f) => !ded2.has(f) && !elSkip.has(f))
  // 兜底块**只有当它没跳过 element 时**才会再渲染一遍 —— 判据必须**跟着那道门走**，
  // 否则它会一直报"重复"（因为算术上两块本来就覆盖同一批字段，是那道门在挡）。
  const catchAllAppliesToElement = !catchAllGuarded
  const renderedByCatchAll = catchAllAppliesToElement ? elFields.filter((f) => !ded2.has(f)) : []
  const dup = renderedByFirst.filter((f) => renderedByCatchAll.includes(f))
  check('㉜ element 字段在两支里的重复集合为空（算出来的，不是抄的）', dup, [])
  // 反向自证：把门去掉，**这套算术必须真的报出那 7 个重复字段** ——
  // 否则这条判据只是"恒过"，抓不到任何东西。
  // ⚠️ **[自证] 这套算术不能是恒空的**：去掉兜底块那道门之后，`dup` 必须真的报出
  //    "两支都会渲染"的那批 —— 它是 `element 词表 − DEDICATED − skip 表`（本波 = style/anim/pos）。
  //    算出来是空集的话，上面那条"重复集合为空"就什么都证明不了。
  const mutDup = elFields.filter((f) => !ded2.has(f) && !elSkip.has(f))
  check('㉜ [自证] 去掉兜底块的门后，算术必须报出非空重复集（否则判据恒过）', mutDup.length > 0, true)
  // ⚠️ 再钉一层：**skip 表里不能有 element 词表之外的字段**（写错了没人发现，
  //    而它会让上面那条自证的数字对不上 —— 本轮 `keyword` 就是这样多出来的）。
  check('㉜ skip 表里没有 element 词表之外的字段（错字会让判据数字对不上）',
    [...elSkip].filter((f) => !elFields.includes(f)), [])

  // XY 位置控件（用户口径：仅贴纸与文字层，保留一对）
  const hasPosRow = /\.pos-row\s*\{/.test(timelineEditor) && /function setElementPos/.test(timelineEditor)
  // ⚠️⚠️ **兜底块对 element 的产出必须是空集**（2026-10-15）：element 支自己声明了它渲染的
  //     每一个字段（`ELEMENT_DEDICATED`），所以自动派生**一个都不该再出**。
  //     非空 ⇒ 面板上多出一个没有专用控件、也没人声明过的字段（用户看到的"冗余参数"）。
  const leaked = elFields.filter(
    (f) => f && !ded2.has(f) && !elSkip.has(f) &&
      (specEl.fields.find((x) => x.name === f) || {}).panel !== false,
  )
  check('㉜ element 的自动派生产出为空（每个字段都有归属，没有漏网的）', leaked, [])

  // ⚠️⚠️ **全类型版**（2026-10-15 用户口径：「所有所有所有所有」）：不止 element，
  //    **每一个**类型的自动派生都必须为空 —— 面板上不该出现任何"没人认领、自己冒出来"的字段。
  //    非空 = 用户看到的那串没标签、没条件、不知道干什么的裸控件。
  //    ⇒ 留一个入口字段就得先在专用块里手写它的控件（并加进那张 skip 表）。
  const allSkips = {}
  for (const m of timelineEditor.matchAll(/autoFields\(([^)]*)\)/g)) {
    const c = m[1]
    const idm = c.match(/'([a-z_0-9]+)'\s*,/)
    const arr = c.match(/\[([^\]]*)\]/)
    if (idm) allSkips[idm[1]] = new Set(arr ? [...arr[1].matchAll(/'([a-z_0-9]+)'/g)].map((x) => x[1]) : [])
    else if (/ELEMENT_DEDICATED/.test(c)) allSkips.element = elSkip
  }
  const leakEverywhere = []
  const specAll = JSON.parse(await read('spec/effects.json')).effects
  for (const e of specAll) {
    const skip = allSkips[e.id] || new Set()
    for (const f of (e.fields || [])) {
      if (f.panel === false || ded2.has(f.name) || skip.has(f.name)) continue
      leakEverywhere.push(`${e.id}.${f.name}`)
    }
  }
  check('㉜ 所有类型的自动派生产出都为空（没有裸控件冒出来）', leakEverywhere, [])
  // ⚠️ [自证] 拿掉某个类型的 skip 表，这套算术必须**真的报出残留** ——
  //    否则"全类型为空"只是一句恒真的话（比如循环写错了、字段名字段名对不上）。
  check('㉜ [自证] camera 的 skip 表非空（自证要有东西可拿掉）',
    (allSkips.camera || new Set()).size > 0, true)
  const camLeakWithoutSkip = specAll
    .find((e) => e.id === 'camera').fields
    .filter((f) => f.panel !== false && !ded2.has(f.name)).map((f) => f.name)
  check('㉜ [自证] 去掉 camera 的 skip 表后，算术必须报出残留（否则判据恒过）',
    camLeakWithoutSkip.length > 0, true)

  check('㉜ 元素位置 X/Y 控件存在（贴纸 + 文字，可手动钉住单个事件）', hasPosRow, true)
  // ⚠️ 三态：清空必须写 undefined（写 0 就变成"钉在左上角"，与"没设"混为一谈）
  const posTriState = /selItem\.value\[axis\] = undefined/.test(timelineEditor)
  check('㉜ 位置清空写 undefined 而不是 0（三态：没设 / 钉住）', posTriState, true)

  const MUT32 = [
    ['兜底块不再按专用支门控（每个字段出两遍）', timelineEditor,
      (s) => s.replace(/v-if="!hasDedicatedBranch\(selItem\.type\)"/, 'v-if="true"'),
      (s) => /v-if="!hasDedicatedBranch\(selItem\.type\)"/.test(s)],
    ['位置清空退回写 0（丢掉"没设"这一态）', timelineEditor,
      (s) => s.replace(/selItem\.value\[axis\] = undefined/g, 'selItem.value[axis] = \'0%\''),
      (s) => /selItem\.value\[axis\] = undefined/.test(s)]
  ]
  for (const [what, src, mutate, still] of MUT32) {
    const m = mutate(src)
    check(`[变异] ㉜ ${what} → 源码确实被改了`, m !== src, true)
    check(`[变异] ㉜ ${what} → 判据翻面`, still(m), false)
  }
}

// ㉝ **冗余/无效字段不许进面板**（2026-10-15 用户报「一堆冗余参数，这些应该都是后处理
//   自动处理的或者不该有的」）
//
// 背景：面板控件由 `spec/effects.json` 的 `fields[]` **自动派生**（㉛）。
// 派生是对的，但词汇表里有两类字段**不该有入口**：
//   · `anim` —— **只读迁移**字段：转译器只在三根轴都空时读它，写回是 no-op。
//     给了控件 = 用户改完"看着生效"、成片一个字都不动（**静默无效控件**）。
//   · `pos`  —— 2026-10-12 用户口径已把「纵向位置」下架，默认 `Auto`。
//     重新暴露 = 把已撤销的能力偷偷带回来。
// ⇒ 口径 = 字段上标 `panel: false`，`autoFields` 一律不给控件。
//   ⚠️ 字段本身**仍留在词汇表**（转译器读、老工程写），删掉会砸老工程 —— 藏的是**入口**，不是字段。
// ---------------------------------------------------------------------------
{
  console.log('\n㉝ 冗余字段不进面板（每条带变异自证）')

  const spec2 = JSON.parse(await read('spec/effects.json'))
  const hidden = []
  for (const e of spec2.effects) for (const f of (e.fields || [])) if (f.panel === false) hidden.push(f.name)
  // 目前已知的两个：anim（只读迁移）与 pos（已下架）。多一个少一个都要有人说话。
  // `style` 是第三类：那套四档 2026-10-13 被用户否决、下拉已删，但字段还在词汇表里
  // （字幕层仍用它）。它同样只能靠 `panel:false` 挡住 —— 否则自动派生会把它挂回来，
  // 而代码注释里明写着"别把它加回来"。
  // `camera.origin` / `camera.to_origin` 是第四类：**后端算出来的结果坐标**，
  // `resolve_camera_anchors`（Step 2d）每跑一次 process 就覆写一遍（源码里 `*origin = o`）。
  // 给控件 = 用户改完下一次后处理就被冲掉（静默无效）。真正的输入是 `anchor`/`anchor_to`
  // —— 面板上那对「聚焦 / 移到」。
  check('㉝ 已知的冗余字段恰好是 anim / pos / style / camera.origin / camera.to_origin',
    hidden.sort(),
    ['anim', 'origin', 'pos', 'style', 'to_origin'])

  // 派生器必须真的认这个标记（否则标了也白标 —— 这正是"看着做了、实际没做"的形状）。
  const honorsPanel = /f\.panel !== false/.test(timelineEditor)
  check('㉝ autoFields 认 `panel:false`（标了就要真的不渲染）', honorsPanel, true)

  // ⚠️ 反向：被藏的字段**必须仍然是合法词汇表字段**（藏入口 ≠ 删字段）。
  const allNames = new Set()
  for (const e of spec2.effects) for (const f of (e.fields || [])) allNames.add(f.name)
  check('㉝ 被藏的字段仍在词汇表里（老工程与转译器还要用）', hidden.every((h) => allNames.has(h)), true)

  const MUT33 = [
    ['派生器不再认 panel:false（冗余字段全冒出来）', timelineEditor,
      (s) => s.replace(/f\.panel !== false && /, ''),
      (s) => /f\.panel !== false/.test(s)],
    // ⚠️ 变异必须**逐字符对上真实排版**（`enum` 夹在 `ui` 与 `panel` 之间）——
    //    对不上时 `replace` 是静默 no-op，这条判据就变成"永远绿"（本轮踩过）。
    // ⚠️ 用**正则**而不是字面串：字面串对不上排版时 `replace` 是静默 no-op，
    //    判据就变成"永远绿"（本轮先踩了一次）。正则对缩进/间距不敏感。
    ['pos 被重新标成可见（把下架的能力带回来）', JSON.stringify(spec2),
      // ⚠️ `JSON.stringify` 出来的串**冒号后没有空格**（`{"name":"pos"`）——
      //    照着源文件的排版写正则必然不匹配，`replace` 静默 no-op（本轮踩过两次）。
      (s) => s.replace(/("name":"pos"[^}]*?)"panel":false,/, '$1'),
      (s) => {
        const p = JSON.parse(s)
        const el = p.effects.find((e) => e.id === 'element')
        return (el.fields.find((f) => f.name === 'pos') || {}).panel === false
      }]
  ]
  for (const [what, src, mutate, still] of MUT33) {
    const m = mutate(src)
    check(`[变异] ㉝ ${what} → 源码确实被改了`, m !== src, true)
    check(`[变异] ㉝ ${what} → 判据翻面`, still(m), false)
  }
}

// ㉞ **兜底块只给"没有专用支"的类型兜底**（2026-10-15 二次修）
//
// 背景：面板字段由 `fields[]` **自动派生**（㉛）。派生器有两条路：
//   ① **专用支** —— 手写控件（运镜/元素/覆盖层/音效/贴纸各自一段）；
//   ② **兜底块** —— `autoFields(selItem.type)`，给**还没写专用支**的类型。
// 对一个**已经有专用支**的类型再跑②，就是**每个字段出两遍**。
//
// ⚠️⚠️ 这条判据是本轮的用户报障换来的：第一版只把 `element` 挡在兜底块外
//   （我当时正在改 element），而 `camera` / `overlay` **照旧重复** —— 用户贴出运镜面板，
//   手写的六个控件下面又原样列了一遍 `zoom / anchor / anchor_to / cut / handheld / speed / tilt`。
//   **"还有谁有专用支"没问，就只修了手头那一个。**
//
// ⇒ 判据必须**从模板算**，不是照抄一张人手维护的表：
//   模板里的分支 = 事实；`DEDICATED_BRANCH_TYPES` = 声明；两者**必须相等**。
// ---------------------------------------------------------------------------
{
  console.log('\n㉞ 兜底块不重复渲染有专用支的类型（从模板算差集）')

  const branchTypes = new Set()
  for (const m of timelineEditor.matchAll(/selItem\.type === '([a-z_0-9]+)'/g)) branchTypes.add(m[1])
  check('㉞ 模板里取到的专用支类型非空（否则这条判据恒过）', branchTypes.size > 0, true)

  const declMatch = timelineEditor.match(/const DEDICATED_BRANCH_TYPES = \[([^\]]*)\]/)
  const decl = declMatch ? [...declMatch[1].matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1]) : null
  check('㉞ 找得到 `DEDICATED_BRANCH_TYPES`（结构变了就要改本判据）', !!decl, true)

  const missing = [...branchTypes].filter((t) => !(decl || []).includes(t)).sort()
  const extra = (decl || []).filter((t) => !branchTypes.has(t)).sort()
  check('㉞ 有专用支的类型都登记进白名单（漏一个 ⇒ 它每个字段出两遍）', missing, [])
  check('㉞ 白名单里没有不存在的专用支（多一个 ⇒ 那个类型失去兜底）', extra, [])

  check('㉞ 兜底块用 hasDedicatedBranch 门控（不是内联长串）',
    /v-if="!hasDedicatedBranch\(selItem\.type\)"/.test(timelineEditor), true)

  const specBr = JSON.parse(await read('spec/effects.json')).effects
  // ⚠️ `ded2` 是 ㉜ 那个块里的局部量，这里要自己取一份（跨块引用会 ReferenceError）。
  const dedRows = (timelineEditor.match(/const DEDICATED_FIELDS = new Set\(\[([\s\S]*?)\]\)/) || [])[1] || ''
  const ded2 = new Set([...dedRows.matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1]))
  check('㉞ 取得到 DEDICATED_FIELDS（否则它下面的判据空转）', ded2.size > 0, true)
  const skipByType = {}
  for (const m of timelineEditor.matchAll(/autoFields\(([^)]*)\)/g)) {
    const c = m[1]
    const idm = c.match(/'([a-z_0-9]+)'\s*,/)
    const arr = c.match(/\[([^\]]*)\]/)
    if (idm) skipByType[idm[1]] = new Set(arr ? [...arr[1].matchAll(/'([a-z_0-9]+)'/g)].map((x) => x[1]) : [])
    else if (/ELEMENT_DEDICATED/.test(c)) {
      const em = timelineEditor.match(/const ELEMENT_DEDICATED = \[([\s\S]*?)\n\]/)
      skipByType.element = new Set([...em[1].matchAll(/'([a-z_0-9]+)'/g)].map((x) => x[1]))
    }
  }
  const dupEverywhere = []
  for (const t of branchTypes) {
    const e = specBr.find((x) => x.id === t)
    if (!e) continue
    const skip = skipByType[t] || new Set()
    for (const f of (e.fields || [])) {
      if (f.panel === false || ded2.has(f.name) || skip.has(f.name)) continue
      dupEverywhere.push(t + '.' + f.name)
    }
  }
  check('㉞ 有专用支的类型，兜底块一个字段都不再多渲染', dupEverywhere, [])

  // ⚠️ [自证] 模拟的是**兜底块真的跑了**那一态 —— 那时它渲染的是
  //    `该类型所有非 DEDICATED 字段`，**与专用支的 skip 表无关**
  //    （skip 表管的是**兜底块自己**要不要跳过，不是"专用支没渲染"）。
  //    ⚠️ 第一版自证又把 skip 表减了一遍 ⇒ 减掉的正是修复所做的事，
  //       两条自证**互相抵消**、永远恒过（本轮踩到）。
  const catchAllFields = (t) => {
    const e = specBr.find((x) => x.id === t)
    if (!e) return []
    return (e.fields || [])
      .filter((f) => f.panel !== false && !ded2.has(f.name))
      .map((f) => t + '.' + f.name)
  }
  // ① 无门控（= 每条有专用支的类型都跑兜底块）：必须报出重复。
  const noGuard = [...branchTypes].flatMap((t) => catchAllFields(t))
  check('㉞ [自证] 无门控时算术必须报出重复（否则判据恒过）', noGuard.length > 0, true)

  // ② 复现第一版"只排除 element"：必须报出**非 element** 的那批。
  const onlyElem = [...branchTypes].filter((t) => t !== 'element').flatMap((t) => catchAllFields(t))
  check('㉞ [自证] 第一版“只排除 element”必须报出非 element 的重复（用户报障的复现）',
    onlyElem.length > 0, true)
  check('㉞ [自证] 那批里必须含运镜（用户贴的就是它）',
    onlyElem.filter((k) => k.startsWith('camera.')).length > 0, true)
  check('㉞ [自证] 第一版“只排除 element”必须被抓到（用户报障的复现）', onlyElem.length, 12)
}


// ㊳ **字体库页的样例字必须真的用库里那支渲染**（2026-10-16，用户报「字体列表有点紊乱」）。
//
//    卡片上的 `fontFamily` 写的是**族名**（`it.stack`），而这一页**从未注册过 FontFace**
//    ⇒ 浏览器不认识那些族名 ⇒ **每张卡片都用系统字体画样例**（三张卡看着一模一样、
//    换样例文字也没区别）。构建绿、两条门禁绿、界面上"只是看着都差不多"，没有任何报错。
//
//    ⚠️ 注册名必须与样例的 `fontFamily` **同源**（都是内部族名）：注册库 id 而 CSS 用族名
//    等于没注册 —— 同一个坑在精修预览那边也踩过（DOM 用原值、FontFace 用真族名）。
{
  // S4：素材库从 components/MediaLibrary.vue 拆成 stages/polish/AssetLibrary.vue（首页入口已撤）。
  const ml = await read('webui/src/stages/polish/AssetLibrary.vue')
  check('㊳ 字体库页给库里每支注册 FontFace（否则样例全是系统字体）',
    /ensureFontFace\s*\(/.test(ml), true)
  check('㊳ 注册名与样例的 fontFamily 同源（族名），不是库 id',
    /const name = f\.family \|\| f\.id/.test(ml), true)
  check('㊳ 样例仍走 it.stack（这条判据的锚点）', /fontFamily: it\.stack/.test(ml), true)
  {
    // 变异：把注册那一句删掉 ⇒ 第一条必须翻面（不然这条判据是空转的）。
    const bad = ml.replace(/await ensureFontFace\(null, '', name[^\n]*\n/, '')
    check('㊳ [变异] 删掉注册 ⇒ 判据翻面', /ensureFontFace\s*\(/.test(bad), false)
  }
}


// ㊴ **字体注册名必须与 CSS 用的名字同源**（S5 改写：旧 PolishView → usePolishWorkbench）
//
//    精修页有两套名字：`[style.*].font` 存的是**库 id**、而 `.cap`/`.dm` 的 `font-family` 用的是
//    `fontFamilyFor` 换出来的**内部族名**。注册 FontFace 时用错名字 ⇒ 面名与 CSS 对不上 ⇒
//    浏览器**静默回退系统字体**（"换字体没反应"，字号/位置/颜色全对）。
//    旧页的两个锚点（换字体回调里的 faceName / 首屏 registerPreviewFonts）已随 PolishView 删除；
//    新页由 usePolishWorkbench 的 watch([fonts, subtitleFont, danmakuFont, fontEmoji]) 统一注册。
{
  const pv = polishWorkbenchJs
  check('㊴ 字体注册走 fontFamilyFor 映射后的族名（不是库 id）',
    /const fam = fontFamilyFor\(fonts\.value, v\)/.test(pv)
      && /await ensureFontFace\(pid\.value, dir\.value, fam,/.test(pv), true)
  check('㊴ 首屏也注册当前字幕/弹幕/emoji 字体（watch immediate）',
    /registerPreviewFonts\(\)/.test(pv)
      && /watch\(\[fonts, subtitleFont, danmakuFont, fontEmoji\], \(\) => \{ registerPreviewFonts\(\) \}, \{ immediate: true \}\)/.test(pv), true)
  {
    const bad = pv.replace('const fam = fontFamilyFor(fonts.value, v)', 'const fam = v')
    check('㊴ [变异] 注册名换回原值 ⇒ 判据翻面', /const fam = fontFamilyFor\(fonts\.value, v\)/.test(bad), false)
    const bad2 = pv.replace('watch([fonts, subtitleFont, danmakuFont, fontEmoji], () => { registerPreviewFonts() }, { immediate: true })', '')
    check('㊴ [变异] 首屏 watch 摘掉 ⇒ 判据翻面', /watch\(\[fonts, subtitleFont, danmakuFont, fontEmoji\]/.test(bad2), false)
  }
}

// ㊵ **量宽用的字体必须与绘制同一个族**（2026-10-16，与 ㊳/㊴ 同一类）。
//
//    两处量宽各自吃过一次亏：
//      · 字幕折行（`capFontSpec` → `wrapCaptionParts`）：用 `subStyle.font` **原值**（库 id）时
//        页面没有那个面 ⇒ canvas 按**回退字体**量 ⇒ 断行与成片不一致；
//      · 弹幕滚动时长（`buildIndex` → `measureDanmakuWidths`）：量宽走库 id、绘制走族名 ⇒
//        **量宽 ≠ 绘制** ⇒「弹幕没滚到边就消失」。
//    ⚠️ 变异锚点刻意**不含引号**（`+ (subFontFamily.value ?` 这种）：第一版拿一整段带引号的
//       源码当锚点，拼进 emitted JS 之后引号互相咬合、整个门禁**语法错误跑不起来**。
{
  const preview = await readPreview()
  const engineSrc = await read('webui/src/polish/engine.js')
  const capUsesMapped = preview.includes('+ (subFontFamily.value ?')
  const capHasSpec = preview.includes('const capFontSpec = computed(')
  check('㊵ 字幕折行量宽走映射后的族名（subFontFamily，不是原值）', capHasSpec && capUsesMapped, true)
  check('㊵ 弹幕量宽由调用方给映射后的族名（buildIndex 收 danmakuFontFamily）', + /danmakuFontFamily\b/.test(engineSrc) && engineSrc.includes(', dmFamily)') && /danmakuFontFamily: \(\) => fontFamilyFor\(props\.fonts, props\.config\?\.style\?\.danmaku\?\.font/.test(preview), true)
  {
    // 变异①：字幕量宽换回原值 ⇒ 第一条翻面。
    const badCap = preview.replace('+ (subFontFamily.value ?', '+ (subStyle.value.font ?')
    check('㊵ [变异] 字幕量宽换回原值 ⇒ 判据翻面', badCap.includes('+ (subFontFamily.value ?'), false)
    // 变异②：量宽改回读 cfg（库 id）⇒ 第二条翻面。
    const badDm = engineSrc.replace(', dmFamily)', ', dmFontFamily(cfg))')
    check('㊵ [变异] 弹幕量宽改回 dmFontFamily(cfg) ⇒ 判据翻面', badDm.includes(', dmFamily)'), false)
  }
}

// ㊶ **两层描边必须等宽**（2026-10-16，用户口径「第二层描边和第一层的宽度一致」）。
//
//    三处各吃过一次亏，共同形状是"第二层用了**别人**的宽度基准"：
//      · 文字元素（`.text-el`）：第二层曾复用**字幕**那份 `outerRing`（由 `[style.subtitle].stroke` 推），
//        而它的第一层是**元素自己的** `tx.style.strokePx` ⇒ 两个基准不同；
//      · 字幕行（`.cap`）：第一层是 `capStrokeW * c.fontScale`（**装不下时整行缩字号**，描边跟着缩），
//        而第二层挂在 `.captions` **容器**上、用的是**未缩放**的值 ⇒ 缩过的行两层必然不等；
//      · 底座/成片那两条腿：环的宽度由转译器按**同一个** stroke 值算出来（`stroke_ratio` 那一套），
//        本来就是同源的 —— 所以判据只需要钉住 DOM 这两处的**基准**。
//
//    `strokePx` / `stroke` 都是**全宽**（ASS 的 `Outline` 才是半宽，见 `check-text-style` ③）⇒
//    "等宽"判据就是：环的内宽参数必须与同一层的第一层内宽参数**同一个表达式**。
{
  const preview = await readPreview()
  check('㊶ 元素层的白环按元素自己的 strokePx 算（不许复用字幕那份 outerRing）',
    /outerRing: outerRingShadow\(subStyle\.value\.outer_stroke, e\.style\?\.strokePx/.test(preview) &&
    /\.\.\.\(tx\.outerRing \? \{ textShadow: tx\.outerRing \} : \{\}\)/.test(preview), true)
  check('㊶ 字幕的白环逐行算（用这一行的 fontScale），容器那份已去掉',
    /const ring = outerRingShadow\(subStyle\.value\.outer_stroke, capStrokeW\.value \* w\.scale\)/.test(preview) &&
    /\.\.\.\(c\.ring \? \{ textShadow: c\.ring \} : \{\}\)/.test(preview) &&
    !/outerRing\.value \? \{ textShadow: outerRing\.value \}/.test(preview), true)
  {
    // 变异①：元素层环换回字幕那份 ⇒ 第一条翻面。
    const badEl = preview.replace('outerRing: outerRingShadow(subStyle.value.outer_stroke, e.style?.strokePx', 'outerRing: outerRingShadow(subStyle.value.outer_stroke, subStyle.value.stroke')
    check('㊶ [变异] 元素层环改用字幕的 stroke ⇒ 判据翻面', /e\.style\?\.strokePx/.test(badEl.split('outerRing:')[1] || ''), false)
    // 变异②：字幕环用未缩放的 capStrokeW ⇒ 第二条翻面。
    const badRow = preview.replace('capStrokeW.value * w.scale)', 'capStrokeW.value)')
    check('㊶ [变异] 字幕环用未缩放的值 ⇒ 判据翻面', /const ring = outerRingShadow\(subStyle\.value\.outer_stroke, capStrokeW\.value \* w\.scale\)/.test(badRow), false)
  }
}
// ㊷ **模型配置页 = 左右列表**（2026-11-27 用户口径）：右栏是「接口设置（上）→ 模型清单（下）」，
//    接口设置**就在正文里、模型列表上面**（先做过弹窗，用户又改回"放外面"）。
//    同日还炸过一次：`LlmModelList.add()` 把探针的 **caps（能力面）** 写进了 `catalog`（清单形状）——
//    文件是合法 TOML，**反序列化才炸**（"invalid type: map, expected a sequence"），整份 llm.toml 被写通道拒收。
{
  const view = await read('webui/src/views/SettingsView.vue')
  const list = await read('webui/src/components/llm/LlmModelList.vue')
  const iConn = view.indexOf('<LlmEndpointCard')
  const iList = view.indexOf('<LlmModelList', iConn < 0 ? 0 : iConn)
  check('㊷ 接口设置在模型清单**上面**（同一页、连接卡先出现）', iConn >= 0 && iList > iConn, true)
  check('㊷ 加入清单不把探针 caps 写进 catalog（能力面 ≠ 清单形状）', /catalog:\s*m\.caps/.test(list), false)
  {
    // 变异①：连接卡挪到下面 / 消失 ⇒ 第一条翻面。
    const badOrder = view.replace('<LlmModelList', '<XModelList')
    const b1 = badOrder.indexOf('<LlmEndpointCard')
    check('㊷ [变异] 模型清单标记消失 ⇒ 顺序判据翻面',
      b1 >= 0 && badOrder.indexOf('<LlmModelList', b1 < 0 ? 0 : b1) > b1, false)
    // 变异②：catalog 换回 m.caps ⇒ 第二条翻面（这正是用户踩的那次）。
    const badCat = list + '\ncatalog: m.caps,\n'
    check('㊷ [变异] catalog 换回 m.caps ⇒ 形状判据翻面', /catalog:\s*m\.caps/.test(badCat), true)
  }
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过')
process.exit(failed ? 1 : 0)
