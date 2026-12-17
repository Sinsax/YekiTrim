<template>
  <div>
    <!-- 页头**只在还没进片段时**出现：「选择要出片的片段」老文案。
         进了片段后不渲染大标题 —— 顶栏面包屑尾部已经显示当前片段标题（用户 2026-11-22：
         「已经出现了一次标题，下方的大标题不显示了，删除」），省下的竖高给预览与时间轴。
         片段切换（‹ 1/3 ›）与「列表」按钮跟着搬进下面的片段条，别跟着页头一起消失。 -->
    <UiPageHeader v-if="!dir" title="选择要出片的片段" compact
                  description="从片段库选一个片段开始出片" />

    <!-- 切片列表读不到：**必须与"真的没有切片"分开**（以前失败被 catch 成空数组，
         页面显示"还没有可精修的切片"，看着像切片被删了） -->
    <div v-if="clipsError" class="error-banner">
      <Icon name="alert" :size="15" />
      <span>切片列表读取失败：{{ clipsError }}</span>
      <button class="mini-btn ml-auto" @click="load({ silent: true })">重试</button>
    </div>

    <!-- 无切片：空态引导（不报错不白屏）。用 v-else-if 接在错误条后面：读取失败时**只**出错
         —— 否则它会被下面的 v-else 当成"有内容"而把整个编辑器壳渲染出来 -->
    <div v-else-if="!clips.length && !loading" class="card card-blk" style="max-width:520px;margin:48px auto;text-align:center;padding:36px">
      <b style="font-size:15px">还没有可出片的片段</b>
      <p class="small muted" style="margin:8px 0 16px">先到「挑片段」页剪出片段，再回来出片</p>
      <router-link class="btn btn-primary" :to="`/p/${pid}/slices`">去挑片段</router-link>
    </div>

    <template v-else>
      <!-- 加载骨架：按编辑器真实结构铺（片段条 → 左预览 + 右设置 → 时间轴），
           加载完成时不从一小块占位突兀换形。⚠️ 结构类用 sk-*；
           不要占用 `.right-col` / `.side-tabs` 等 check-layout-invariants 的锚点类名。 -->
      <div v-if="loading" class="polish-skeleton" role="status" aria-label="正在加载精修编辑器">
        <div class="card sk-frag">
          <div class="sk-frag-row">
            <div v-for="i in 4" :key="i" class="sk-frag-card">
              <UiSkeleton variant="block" :height="36" />
            </div>
            <div class="sk-frag-side"><UiSkeleton variant="line" :height="22" /></div>
          </div>
        </div>

        <div class="grid cols-main edit-grid polish-grid mt-16">
          <div class="card sk-editor">
            <div class="sk-head"><UiSkeleton variant="line" :height="15" /></div>
            <div class="sk-preview">
              <div class="sk-props">
                <UiSkeleton variant="line" :count="4" :height="12" />
                <UiSkeleton variant="block" :height="72" />
              </div>
              <div class="sk-stage">
                <UiSkeleton variant="block" :height="260" />
                <UiSkeleton variant="line" :height="18" />
              </div>
            </div>
          </div>

          <div class="card sk-settings">
            <div class="sk-tabs">
              <div v-for="i in 3" :key="i" class="sk-tab"><UiSkeleton variant="line" :height="24" /></div>
            </div>
            <div class="sk-group">
              <UiSkeleton variant="line" :height="12" />
              <UiSkeleton variant="line" :count="2" :height="26" />
            </div>
            <div class="sk-group">
              <UiSkeleton variant="line" :height="12" />
              <UiSkeleton variant="line" :count="3" :height="22" />
            </div>
            <div class="sk-group">
              <UiSkeleton variant="line" :height="12" />
              <UiSkeleton variant="line" :count="2" :height="26" />
            </div>
          </div>
        </div>

        <div class="card sk-timeline mt-16">
          <div class="sk-head sk-timeline-head">
            <div class="sk-title"><UiSkeleton variant="line" :height="16" /></div>
            <div class="sk-meta"><UiSkeleton variant="line" :height="16" /></div>
          </div>
          <UiSkeleton variant="line" :count="7" :height="26" />
        </div>
      </div>

      <!-- 片段配置读不到、手上又**没有**可用数据 → 错误卡，**必须排在下一条「未初始化」前面**。
           以前读失败会让 ready 停在 false，渲染出来就是「未初始化精修项目」+ 一颗「初始化」按钮 ——
           用户会把一个已存在的工程当成没初始化、再点一次初始化。读取失败要用失败的样子出现。
           带 `!ready` 是因为：已经有数据时的读取失败（静默刷新）**不许卸载编辑器**
           （那样预览视频、选框与滚动位置全丢，见下一条分支里的横幅）。 -->
      <div v-else-if="cfgError && !ready" class="card card-blk" style="max-width:560px">
        <div class="error-banner">
          <Icon name="alert" :size="15" />
          <span>片段配置读取失败：{{ cfgError }}</span>
          <button class="mini-btn ml-auto" @click="load()">重试</button>
        </div>
        <p class="muted small m-0">工程文件可能还在，先重试，别点初始化。</p>
      </div>

      <!-- 列表模式：没有上次操作记录 → 只显示片段列表 + 空态，视频/编辑器不加载 -->
      <div v-else-if="!clipName" class="card card-blk">
        <div class="row spread mb-8">
          <h2 class="m-0 card-h2"><Icon name="list" :size="15" /> 片段（{{ clips.length }}）</h2>
          <span class="muted small">点击一个片段进入精修编辑器</span>
        </div>
        <FragmentList :rows="fragRows" :current="clipName" @goto="gotoClip" @init="initClipByName" />
        <div class="empty small mt-12">未选择片段 · 选中后才加载编辑器</div>
      </div>

      <!-- 未初始化：初始化卡 + 片段列表（否则无法切换/初始化其他片段） -->
      <div v-else-if="!ready" class="grid cols-main">
        <div class="card">
          <h2>未初始化精修项目</h2>
          <p class="muted small">解析字幕与弹幕，创建工程文件</p>
          <div class="row mt-8">
            <button class="btn btn-primary" :disabled="scopeBusy" :title="scopeBusy ? '该片段正在' + scopeBusyText : ''" @click="initProject">
              <Icon name="sparkles" :size="14" /> 初始化
            </button>
          </div>
        </div>
        <div class="card card-blk">
          <div class="row spread mb-8">
            <h2 class="m-0 card-h2"><Icon name="list" :size="15" /> 片段（{{ clips.length }}）</h2>
            <span class="muted small">点击切换，或在行内初始化</span>
          </div>
          <FragmentList :rows="fragRows" :current="clipName" @goto="gotoClip" @init="initClipByName" />
        </div>
      </div>

      <template v-else>
        <!-- 已经有数据时的读取失败（静默刷新 / 任务后重载）：**只加一条横幅，不卸载编辑器** ——
             换掉子树会丢预览播放位置、选框状态与滚动位置。数据仍是上一次成功读到的那份。 -->
        <div v-if="cfgError" class="error-banner">
          <Icon name="alert" :size="15" />
          <span>片段配置刷新失败，显示的是上一次的数据：{{ cfgError }}</span>
          <button class="mini-btn ml-auto" @click="load({ silent: true })">重试</button>
        </div>

        <!-- 片段卡（小卡，只做跳转）：**默认横排展开**；收起 = 整条折起、一个片段都不显示
             （用户 2026-11-22 口径）。原来的「1 行 ↔ 2 行」整条删除 —— 两行态是列方向填充
             （1/3、2/4 竖着排），读起来像顺序错了，还把整条撑高一大截。 -->
        <div class="card frag-strip" :class="{ 'frag-open': ui.fragOpen }">
          <!-- 收起态：**整条可点，点任意位置就展开**（用户 2026-11-22）。
               这时右侧那组按钮（‹ 1/3 › · 列表 · 收起）**整组不渲染** ——
               一条空条上挂着用不上的控件只会让人以为点不动。 -->
          <div v-if="!ui.fragOpen" class="frag-collapsed" role="button" tabindex="0"
               title="展开片段列表（横排）"
               @click="toggleFragOpen" @keydown.enter.prevent="toggleFragOpen"
               @keydown.space.prevent="toggleFragOpen">
            <span class="muted small">片段（{{ clips.length }}）· 已收起</span>
            <span class="muted small frag-expand-hint">点击展开</span>
          </div>
          <div v-else class="frag-strip-row">
            <FragmentList :rows="fragRows" :current="clipName"
                          @goto="gotoClip" @init="initClipByName" />
            <!-- 片段切换器 + 回列表：**搬到这里**（页头进了片段后不再渲染）。
                 ⚠️ 切换走 `gotoClip()`（named route + `c.name`），`router-view` 的 key 是 pid，
                 所以不会整块重挂（底座 canvas 安全）。 -->
            <div class="frag-strip-actions">
              <div v-if="clipPos.i >= 0 && clipPos.total > 1" class="clip-nav">
                <button type="button" class="mini-btn" :disabled="!clipPos.prev"
                        title="上一个片段" aria-label="上一个片段" @click="gotoClip(clipPos.prev)">
                  <Icon name="chevron-left" :size="13" />
                </button>
                <span class="clip-nav-pos" title="当前是第几个片段">{{ clipPos.i + 1 }} / {{ clipPos.total }}</span>
                <button type="button" class="mini-btn" :disabled="!clipPos.next"
                        title="下一个片段" aria-label="下一个片段" @click="gotoClip(clipPos.next)">
                  <Icon name="chevron-right" :size="13" />
                </button>
              </div>
              <router-link v-if="clipName" class="mini-btn"
                           :to="{ name: 'project-polish', params: { pid }, query: { list: '1' } }"
                           title="回到片段列表（不自动打开片段）">列表</router-link>
              <button class="mini-btn frag-more" title="收起整条片段列表" @click="toggleFragOpen">收起</button>
            </div>
          </div>
        </div>

        <!-- 左列 = 预览（属性面板在左、舞台在右）；右栏 = 生成与导出 -->
        <div class="grid cols-main mt-16 edit-grid polish-grid">
          <!-- 锚点①：视频编辑（预览 + 时间轴这一段）—— 右侧浮动栏跳这里 -->
          <div id="sec-video" class="card anchor-target">
            <div class="row spread">
              <h2 class="m-0 card-h2"><Icon name="video" :size="16" /> 视频预览（preview 效果）</h2>
              <span v-if="selectRegion" class="chip p">选框模式 · 运镜已暂停</span>
              <span v-else-if="pointEdit" class="chip p">点选落点 · 未保存</span>
              <span v-else class="muted small">字幕 · 贴纸 · 运镜 · 弹幕 · 音效</span>
            </div>
            <!-- 左：属性面板列（**一个**面板位置，两种内容：轨道设置 / 时间轴块的属性）
                 右：预览舞台
                 ⚠️ `#tl-props-host` 必须是**空容器**：TimelineEditor 用 Teleport 把块的属性面板
                 投进它（Teleport 直接往目标里插节点，跟页面自己的子节点混在一起会被 patch 顶掉）。
                 轨道设置那块由本页面渲染，两者用 `openLane` 互斥 —— 同一时刻只有一份面板。 -->
            <div class="preview-row">
              <!-- ⚠️ 轨道设置面板**已整块搬到右栏常驻**（用户 2026-10-06：「还是把轨道设置放在右侧常驻」）。
                   这里只剩时间轴块的属性面板挂载点 —— `#tl-props-host` 必须是**空容器**：
                   TimelineEditor 用 Teleport 直接往目标里插节点，与本页面子节点混在一起会被 patch 顶掉。 -->
              <!-- ⚠️ 属性面板是**精修专属**：快速模式里预览要占满整宽（用户口径：快速只留预览）。
                   判据 ⑰ 仍钉着 `#tl-props-host` 是**空容器**、且全页唯一。 -->
              <div class="props-host">
                <div id="tl-props-host"></div>
              </div>

              <div class="stage-col">
                <PolishPreview ref="previewRef" :key="previewKey" :pid="pid" :dir="dir" :config="cfg" :persisted-config="persistedCfg" :subtitles="subs" :persisted-subtitles="persistedSubs" :danmaku="dm" :karaoke-cues="karaokeCues" :meta-duration="cfg?.duration || 0" :font-fallback="fontFallback" :emoji-family="fontEmoji" :fonts="fonts" :select-mode="!!selectRegion" :select-rect="selRect" :select-label="selLabel" :point-mode="pointMode" :point="pointEdit ? draftPos : stickerPos" :point-label="'贴纸落点 · ' + (pointEdit ? draftPosPct : stickerPosPct)" @time="onPreviewTime" @playing="onPreviewPlaying" @update:select-rect="onSelectRect"  @update:point="onPointPick" />
                <div v-if="selectRegion" class="hint mt-8">拖框体平移 / 拖角缩放 / 空白重画</div>
                <div v-else-if="pointEdit" class="hint mt-8">点预览上的位置即可</div>
              </div>
            </div>
          </div>

          <!-- 快速出片（默认）：三步 + 封面 + 紧凑任务条（P2）。
               ⚠️ **必须在 `.right-col` 之外**：判据 ⑰ 数的是 `.right-col` 里的卡片数（= 1），
               快速卡塞进去就变成 2、`rightCardCount` 直接翻红。
               ⚠️ 它仍是 `.edit-grid` 的**第二个 grid 子节点**（走同一条 300px 轨道），
               不是另起一格 —— 多一个子节点会掉到下一行占满整宽。
               ⚠️ 快速模式已删（2026-11-13），这里只留精修侧的入口。 -->

          <!-- 右栏 = **一块卡片、两个页签**（用户 2026-10-06 第五轮口径，**这一版才对**）：
               「项目设置」= **轨道设置的全部内容 + LLM 剪辑 / 渲染导出 / 任务栏**（用户原话：
               「轨道设置内的东西和项目设置合并」—— 它们**是同一页**，不是一个叠一个）；
               「画面尺寸」= 横屏·竖屏 / 缩放比例 / 主画面位置 / 背景。
               ⚠️ **只有一块卡片**：之前拆成两三块独立卡片，右栏堆到 237 行，**把时间轴挤出首屏**
               （用户：「你分这么多区域，都把时间轴都挤走了」）。加内容前先看总高度。
               ⚠️ 页签**没有**「项目设置页 →」那种跳转链接（用户 2026-10-06：「删除，不需要这个」）。
               ⚠️ 必须全在**同一个 grid 子节点** `.right-col` 里：`.edit-grid` 是两列
               （`cols-main` = `1fr 300px`），摊成多个子节点时后面的会充当"第三列"
               **掉到下一行占满整宽**。判据 ⑰ 钉着。
               ⚠️ 快速模式已删（2026-11-13），右栏是**唯一**的出片界面。
               这里包一层 `<template>` 而**不是**给它加 `v-if`：判据 ⑰ 拿
               `.right-col` 这个类名当锚点切源码，锚点必须原样保留。 -->
          <div class="right-col">
            <div class="card">
              <!-- **三个页签独占最上面一行**（用户口径：「三个标签页放在最上面，删除最上面
                   项目设置这个大文字」）。原先标题与页签挤在同一行、还占掉一半宽度。
                   ⚠️ 那个 `<h2>项目设置</h2>` 已删 —— 页签名本身就说清了这是什么，
                      再挂一个大标题属于同一件事说两遍（本卡既有纪律）。
                   ⚠️ 用 `flex:1` 让三颗**等宽铺满**：右栏 300px 内容宽 266px，三颗各自
                      约 84px，中文四个字（12px×4=48px）+ padding 22px + 边框 2px = 72px
                      ⇒ 放得下，不会溢出。 -->
              <div class="side-tabs">
                <button class="mini-btn" data-cap="polish.track-settings" :class="{ selected: sideTab === 'project' }" @click="sideTab = 'project'">项目设置</button>
                <button class="mini-btn" data-cap="polish.canvas" :class="{ selected: sideTab === 'canvas' }" @click="sideTab = 'canvas'">画面尺寸</button>
                <button class="mini-btn" data-cap="polish.intro" :class="{ selected: sideTab === 'intro' }" @click="sideTab = 'intro'">片头片尾</button>
              </div>

              <template v-if="sideTab === 'project'">
  <!-- **所有轨道的设置都在这一个面板里**（用户 2026-10-06：点哪个轨道都是同一个面板）。
       点轨道名 = 打开面板 + 滚到那一段 + 标题高亮。
       ⚠️ **只留控件**（用户 2026-10-06 第二轮：解释文字全删、能删的都删了）：
       不要 `hint` 行、不要「· 说明」后缀、不要计数行 —— 需要解释就写进 `title`（悬停可见）。
       ⚠️ 也不许写成按 `openLane` 条件渲染的链（判据 ⑰ 钉着这一条，带变异自证）。 -->

  <!-- ⚠️ 「分段 / 屏蔽」那条**纯信息**的分组已删（用户 2026-10-06：仅信息展示的内容删除）。
       它只显示两个计数（分段 N / 屏蔽 N），没有任何控件 —— 段数在时间轴泳道上直接数得出来，
       两个数字放在设置面板里既不能改也不指向任何操作。**别再捡回来。** -->

<!-- ── 三组**并排成三列**（用户 2026-10-06 第六轮：「三个区域放在同一行」）──
     顺序 = 字幕 / 弹幕 · 贴纸 · 区域（贴纸排在「区域」上面）。
     ⚠️ 右栏只有 300px，三列各约 92px：**列内控件都必须能窄到不溢出**（`min-width:0` +
     `flex-wrap`）。改动后要跑 CDP 探针量横向溢出（水平 scrollWidth > clientWidth 即算坏）。
     ⚠️ 组的 `:ref` 仍按**轨道名**挂（`camera` 与 `danmaku_area` 共用「区域」那组）。 -->
  <div class="lane-group" :class="{ on: openLane === 'subtitles' }"
       :ref="(el) => (laneGroupEls.subtitles = el)">
    <div class="lane-group-h">字幕 / 弹幕</div>
    <!-- **「字幕字体」那一行 + 两颗重置按钮**。
         ⚠️⚠️ 用户口径（2026-10-13）：「重置大小这两个按钮…放在 **字幕字体**
            的后方也就是**同一行**，将重置改为**符号**，精简一点」。
         ⇒ 两颗按钮与「字幕字体」**同一行**（不再单独占一行），文案改成符号。

         ⚠️ **这两颗按钮的历史**（别照着旧注释再改回去）：它们曾经叫
            「位置→默认 / 大小→默认」，2026-10-12 改名成「重置位置 / 重置大小」
            并**搬到 `.ss-grid` 之后**（当时口径："按钮要紧挨着它复位的东西"）。
            2026-10-13 用户改口径：**回到字体那一行**、**只留符号 + 一个字**。
            ⇒ 两次口径都是用户定的，以**当前**这条为准。

         ⚠️ `select` 必须**仍然独占一行**：它带 `fld-input`（`width:100%`），
            塞进 flex 行会被压到几乎看不见（同下面「弹幕设置」那段注释的理由）。
            ⇒ 拆成两行：第 1 行 = 标签 + 两颗符号按钮；第 2 行 = 字体 `select`。

         ⚠️ 符号（用户 2026-10-13 选定）：`↺ 位置` / `⟳ 大小` —— **图标 + 一个字**。
            ⚠️ 两枚必须**看得出区别**：只用两个一模一样的 `↺` 等于让用户靠猜
            （触屏上连悬停都没有）。`title` 里写全语义。 -->
    <div class="row ss-font-row">
      <span class="small muted flex-none">字幕字体</span>
      <span class="flex-1"></span>
      <button class="mini-btn jc-center" :disabled="styleWriteBlocked || !ready || !subtitlePosSet"
              :title="subtitlePosSet ? '重置位置：清除位置设置，回到历史落点公式' : '位置当前就是未设置'"
              aria-label="重置位置"
              @click="restoreSubtitlePos">↺ 位置</button>
      <button class="mini-btn jc-center" :disabled="styleWriteBlocked || !ready || !subtitleSizeSet"
              :title="subtitleSizeSet ? '重置大小：清除字号设置，回到默认 72' : '字号当前就是未设置'"
              aria-label="重置大小"
              @click="restoreSubtitleSize">⟳ 大小</button>
    </div>
    <select class="fld-input" :value="subtitleFont" :disabled="fontSaving || !ready" @change="onSubtitleFontChange">
      <option v-for="o in fontOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
    </select>
    <div v-if="fontsError" class="row small mt-4 gap-6">
      <span class="muted">字体库读取失败：{{ fontsError }}</span>
      <button class="mini-btn" @click="loadFonts">重试</button>
    </div>

    <!-- ── 字幕样式（用户 2026-10 点名四项：颜色 / 描边 / 大小 / 位置）。
         ⚠️ 全在**本组内**（`docs/plan/next-version-subtitle-style.md` §3.2 方案 A）。
         ⚠️ **读配置失败 ⇒ 整块变成只读 + 错误条**（`styleWriteBlocked`）：
            这些控件的初值就是从 `cfg` 来的，而 `cfg` 读失败时为 null ——
            不断写盘等于"拿默认值把磁盘上的样式清成默认"（本仓"静默丢改动"的老根因）。
         ⚠️ 行内文案 ≤20 字，解释一律进 `title`（右栏卡片行内容宽只有 266px）。 -->
    <div v-if="styleReadError" class="row small mt-6 gap-6">
      <span class="muted">样式读取失败：{{ styleReadError }}</span>
      <button class="mini-btn" @click="load({ silent: true })">重试</button>
    </div>
    <div class="ss-grid" :class="{ off: styleWriteBlocked || !ready }">
      <!-- **两列两行**（用户口径：「改为两行的排版」）：
           第 1 行 = 两个**颜色**（字幕 / 描边），第 2 行 = 两个**数值**（描边宽度 / 大小）。
           按"控件同类"分组，而不是按语义配对 —— 颜色框与数字框宽度差很远，混排会参差不齐。
           ⚠️ 每行两列、每列 ~130px（行内容宽 266px）：标签 62px + 控件；
              颜色框 34px 够，数字框给 `flex:1` 吃掉剩余宽度。 -->
      <!-- 第 1 行 = 两个颜色 + **白边开关**（2026-11-14 用户口径：白边与两个颜色同一行；
           开关样式统一成「点标签切换」：亮 = 开（主色圆点），灰 = 关）。
           ⚠️ 白环三种落盘值：缺键 = 默认开且跟随（`auto #ffffff`）· 开 = 写 `auto #ffffff` ·
              关 = 写**空串**（显式关）—— 服务端那一支**允许空串**，与 `subtitle_stroke` 正好相反。 -->
      <div class="ss-row-2 cols-3">
        <div class="ss-row">
          <span class="ss-lbl">字幕颜色</span>
          <input type="color" class="ss-color" :value="subtitleColor"
                 :disabled="styleWriteBlocked || !ready" title="字幕正文颜色"
                 @change="onSubtitleColorChange">
        </div>
        <div class="ss-row" :title="strokeColorHint">
          <span class="ss-lbl">描边颜色</span>
          <input type="color" class="ss-color" :value="subtitleStrokeColor"
                 :disabled="!strokeEditable || !ready" title="字幕描边颜色"
                 @change="onSubtitleStrokeColorChange">
        </div>
        <!-- 白边（第二层白描边）：点这三个字就切换，粗细跟随第一层 -->
        <label class="sw-toggle flex-none" :class="{ off: !outerRingOn || styleWriteBlocked || !ready }"
               role="button" tabindex="0" :title="outerRingHint"
               @click.prevent="onOuterRingToggle(!outerRingOn)"
               @keydown.enter.prevent="onOuterRingToggle(!outerRingOn)"
               @keydown.space.prevent="onOuterRingToggle(!outerRingOn)">白边</label>
      </div>
      <div class="ss-row-2">
        <div class="ss-row" :title="strokeWidthHint">
          <!-- ⚠️ 原先这里挂着一个「近似」角标，**两列排版下放不下**（实测：文字 44px +
               角标 24px + 间距 3px = 71px，而列里只有 44px ⇒ 角标被裁掉一半）。
               而且 `strokeWidthHint` 的悬停提示里**本来就写着**「近似值：底座只有描边开/关…」
               —— 角标属于同一件事说两遍。删掉角标，保悬停提示。
               ⚠️ `.ss-tag` 的样式**留着**（别顺手删）：它是通用角标类，别处可能还在用。 -->
          <span class="ss-lbl">描边宽度</span>
          <input type="number" class="rv-input ss-num" inputmode="numeric" min="0" max="24" step="1"
                 :value="subtitleStrokeWidth" :disabled="!strokeEditable || !ready"
                 aria-label="字幕描边宽度（像素，近似）" @change="onSubtitleStrokeWidthChange">
          <span class="mono small flex-none">px</span>
        </div>
        <div class="ss-row" :title="'字幕字号（px）。默认 72'">
          <span class="ss-lbl">字幕大小</span>
          <input type="number" class="rv-input ss-num" inputmode="numeric" min="8" max="400" step="1"
                 :value="subtitleSize" :disabled="styleWriteBlocked || !ready"
                 aria-label="字幕大小（像素）" @change="onSubtitleSizeChange">
          <span class="mono small flex-none">px</span>
        </div>
      </div>

      <div class="ss-row full" :title="positionHint">
        <span class="ss-lbl">字幕位置</span>
        <input type="range" class="flex-1 ss-range" min="0" max="50" step="0.5"
               :value="subtitlePosPct" :disabled="styleWriteBlocked || !ready"
               :title="positionHint" @input="onSubtitlePosInput" @change="onSubtitlePosChange">
        <input type="number" class="rv-input" inputmode="decimal" min="0" max="50" step="0.5"
               :value="subtitlePosPct" :disabled="styleWriteBlocked || !ready"
               aria-label="字幕距底百分比" title="可直接填写（0 ~ 50）" @change="onSubtitlePosType">
        <span class="mono small flex-none">%</span>
      </div>
    </div>
    <!-- ⚠️ 两颗重置按钮**已按 2026-10-13 的用户口径**并进上面「字幕字体」那一行，
         并且**只留符号 + 一个字**。**不要在这里再加一份** —— 两处同时渲染
         就是四颗按钮（判据 ⑰ 钉着"全页各只出现一次"）。
         ⚠️ 复位语义一字未改：位置发 `null`（回到"没设过"），大小**只提示手改** ——
            serde 默认值与"用户显式写了 72"在前端**区分不了**，发回 72 就是撒谎。 -->

    <!-- ── 弹幕设置 ─────────────────────────────────────────────────────────
         用户口径（2026-10）：「显示弹幕放在 **弹幕设置** 同一行的后面」。
         ⚠️ 所以勾选框**跟标题同行**（不是跟字体下拉同行）：标题 `.small` 只有 12px，
            「弹幕设置」56px + 勾选框 ~74px = 130px，行内容宽 266px 绰绰有余。
         ⚠️ **别把它挪到任何一个下拉那一行**：`弹幕字体` / `字幕字体` 两个 `select` 都带
            `fld-input`（`width:100%`），跟它们同处一个 flex 行会被压扁到几乎看不见。
         ⚠️ `margin-bottom:0`：`.ck-row` 自带 `margin-top:8px`，不去掉的话勾选框会被顶得比
            标题低一截、看着不像同一行（对齐靠 `align-items:center`）。 -->
    <!-- 弹幕设置：标签本身就是开关（2026-11-14 用户口径：「显示弹幕并入弹幕设置」，
         与主播名同一套点法：亮 = 显示、灰 = 不显示；素材一个字都不动）。 -->
    <div class="row mt-6" style="gap:6px;align-items:center">
      <label class="sw-toggle flex-none" :class="{ off: lanesOn.danmaku !== true || !ready }"
             role="button" tabindex="0"
             :title="lanesOn.danmaku === true ? '弹幕设置 · 当前显示；点一下整条不渲染（素材一个字都不动）' : '弹幕设置 · 当前不显示；点一下恢复'"
             @click.prevent="toggleLane('danmaku')"
             @keydown.enter.prevent="toggleLane('danmaku')"
             @keydown.space.prevent="toggleLane('danmaku')">弹幕设置</label>
      <span class="flex-1"></span>
    </div>
    <select class="fld-input mt-6" :value="danmakuFont" :disabled="fontSaving || !ready" @change="onDanmakuFontChange">
      <option v-for="o in danmakuFontOptions" :key="o.value" :value="o.value">{{ o.label }}</option>
    </select>

    <div class="row mt-6" style="gap:6px;align-items:center">
      <span class="small muted flex-none">偏移</span>
      <input type="range" class="flex-1" min="-10" max="10" step="0.5" :value="dmOffset"
             :disabled="dmOffsetSaving || !ready" :title="'弹幕时间偏移：' + dmOffset + 's，负 = 提前出现，正 = 推后（默认 -3）'"
             @input="onDanmakuOffsetInput" @change="onDanmakuOffsetChange">
      <input class="rv-input" type="number" inputmode="decimal" min="-10" max="10" step="0.5"
             :value="dmOffset" :disabled="dmOffsetSaving || !ready" aria-label="弹幕时间偏移（秒）"
             title="可直接填写（-10 ~ 10），手填的值不吸附滑块步进" @change="onDanmakuOffsetType($event)">
      <span class="mono small flex-none">s</span>
    </div>

    <!-- ── 文字动效（`[elements]`）**整块已按用户口径删除**（2026-10-13）
         用户口径：「文字动效 / 摇摆 / ° / 周期 / ms 这些内容删除」。
         ⇒ 界面上不再有「文字动效」分组（摇摆幅度/周期两条滑杆一并没了）。

         ⚠⚠ **能力一个字都没动**（与之前删 BGM 那栏同一条口径）：
            · 后端 `ElementsConfig`（打字机 / 弹入 / 抖动 / 底衬 / 摇摆）全在；
            · 转译器的 `swayCfg` / `motionFields` 全在；
            · `PUT /api/polish/project` 的 `elements` 白名单分支也还在。
            ⇒ 要出摇摆照样能在 `polish.toml` 里手写 `[elements] sway_deg = ...`。
            「暂且用不到」≠ 删功能；**别顺手把后端那侧一起拆掉**。

         ⚠️ 前端接线代码（`patchElements` / `swayDeg` / `swayMs` 等 computed）**按用户意思保留**：
            以后若要加回控件，接线还在。判据不要因为"没人调用"而报未使用。

         ⚠️ 删除后上下残留的空行一并清掉（否则右栏会多一段无名空白）。 -->
    <!-- ── §23 节奏报告（**显示已按用户口径删除**，2026-10-13）──
         用户口径：「节奏 / 6 段静止，最长 37.2s …这些内容删除」。

         ⚠️ **只删了这一行显示** —— `process` 还在扫 >6s 的静止区间、
            还在落 `data/pacing.json`，接口也还在。下次想看就把这一行加回来。

         ⚠⚠ **别在这里加"一键补上运镜"按钮**（原注释就写着）：
            规格（`editing-techniques-catalog.md` §23）强调「留白是'没有说话'，不是'画面死着'」——
            自动往安静叙述切片上补运镜是**改观感**的行为。那份 JSON 里 `applied: false`
            就是给读它的人的交代。 -->

    <!-- ── BGM（§11）**整段已按用户口径删除**（2026-10：「将项目设置的这一栏删除，暂且用不到
         bgm，背景音乐」）⇒ 界面上不再有「背景音乐」分组（开关 / 文件 / 音量 / 闪避）。
         ⚠️ **能力一个字都没动**：`render/bgm.rs`、`[bgm]` 配置段、`PUT /api/polish/project` 的
            `bgm` 白名单分支全都还在 —— 要出背景音乐**照样能在 `polish.toml` 里手写 `[bgm]`**。
            「暂且用不到」≠ 删功能；别顺手把后端那侧一起拆掉。 -->
  </div>
  <!-- ── **区域设置** = 贴纸来源 + 区域框选 + 落点模式（用户 2026-10-06 第八轮：
       「贴纸和区域合并，显示为区域设置」）。原来「贴纸」与「区域」是两组，改的是同一批东西
       （预览上的框与落点、以及贴纸落在哪儿），合并成一组。
       行结构（用户给的样子）：
         区域设置
         [emoji][ysyk][…]                      ← 贴纸来源（多选开关）
         [弹幕位置][人物位置][自动]              ← 三颗同一行；「自动」点一下切 自动/固定
       ⚠️ ref 同时挂给 `sticker` / `camera` / `danmaku_area` 三个轨道名：点时间轴上这几条轨道
       的名字都该滚到**这一组**（它们现在共用同一组控件）。 -->
  <div class="lane-group" :class="{ on: openLane === 'sticker' || openLane === 'camera' || openLane === 'danmaku' }"
       :ref="(el) => { laneGroupEls.sticker = el; laneGroupEls.camera = el; laneGroupEls.danmaku_area = el }">
    <div class="lane-group-h">区域设置</div>
    <div class="ss-options">
      <button v-for="src in allStickerOptions" :key="src.name" class="ss-opt"
              :class="{ on: stickerSource.includes(src.name) }"
              :title="'贴纸来源：' + src.name + (src.tags?.length ? '（tags: ' + src.tags.join(' / ') + '）' : (src.description ? '（' + src.description + '）' : '')) + ' —— 点一下开/关'"
              @click="toggleStickerSource(src.name)">
        <b>{{ src.name }}<span v-if="src.missing" class="muted"> · 库里没有</span></b>
      </button>
      <div v-if="stickerSourcesError" class="row small gap-6">
        <span class="muted">读取失败：{{ stickerSourcesError }}</span>
        <button class="mini-btn" @click="loadStickerSources">重试</button>
      </div>
      <div v-else-if="!allStickerOptions.length" class="muted small">贴纸库为空：往 stickers/ 放贴纸包</div>
    </div>

    <!-- ⚠️ **三颗同一行**（用户 2026-10-06 第八轮）：弹幕位置 / 人物位置 / 自动。
         前两颗是预览上的自由选框（互斥，同一时刻只有一份），第三颗是贴纸落点模式开关。 -->
    <div class="row mt-6">
      <button class="mini-btn flex-1 jc-center" :class="{ selected: selectRegion === 'danmaku_area' }" :disabled="!ready"
              title="在预览上框选弹幕显示区域（供运镜参考，也是贴纸的避让障碍）" @click="toggleSelect('danmaku_area')">
        <Icon name="crop" :size="11" /> 弹幕位置
      </button>
      <button class="mini-btn flex-1 jc-center" :class="{ selected: selectRegion === 'liver' }" :disabled="!ready"
              title="在预览上框选主播人物：运镜聚焦到框中心，也是贴纸的避让障碍（改完要重跑一次「重新后处理」才落到事件上）" @click="toggleSelect('liver')">
        <Icon name="crop" :size="11" /> 人物位置
      </button>
      <button class="mini-btn flex-1 jc-center"
              :class="{ selected: stickerCfg.position_mode === 'manual' }" :disabled="stickerBusy || !ready"
              :title="stickerCfg.position_mode === 'manual' ? '固定落点：全部贴纸都落在同一点，切到固定后在预览上点选' : '自动避让：按安全区算法逐条找位置'"
              @click="toggleStickerMode">
        <Icon name="pin" :size="11" /> {{ stickerCfg.position_mode === 'manual' ? '固定' : '自动' }}
      </button>
    </div>

    <!-- 运镜强度（总方案 §18-C）：**只暴露配置、不改默认**。
         三档的语义在 `[style.camera]` 里（中/近/画中画），这张表被四条渲染路径共用
         （render-core / 模板 canvas / engine.js / 转译器）⇒ 改了这里预览与成片**同时**变。
         ⚠️ 硬切（`cut`）与远景不受这个值影响 —— 它们是"不去"而不是"缩放"。 -->
    <template>
      <div class="mono small mt-6">运镜强度</div>
      <label v-for="z in zoomFields" :key="z.key" class="row gap-6 mt-4" style="align-items:center">
        <span class="small" style="width:52px">{{ z.label }}</span>
        <input type="range" class="flex-1" :min="z.min" :max="z.max" step="0.05"
               :value="zoomValue(z.key)" :disabled="styleSaving || !ready"
               :title="z.title"
               @input="onZoomInput(z.key, $event)"
               @change="onZoomCommit(z.key, $event)" />
        <span class="mono small" style="width:34px;text-align:right">{{ zoomValue(z.key).toFixed(2) }}</span>
      </label>
      <div class="muted small mt-4">越大越近；预览与成片同时生效</div>
    </template>

    <template v-if="selectRegion">
      <div class="mono small mt-4">{{ rectText }}</div>
      <div class="row mt-4 gap-6">
        <button class="mini-btn primary" @click="applySelect"><Icon name="check" :size="11" /> 保存选框</button>
        <button class="mini-btn" :disabled="!hasFreeRect" @click="clearSelect">清除</button>
      </div>
    </template>
    <!-- ⚠️ **不再要求"已经是固定模式"**（2026-10-16 用户口径「更简单的交互」）：
         按钮常显，点它就切模式 + 进点选 ⇒ 一步，而不是"先切固定、再点改落点"两步。 -->
    <template v-if="!selectRegion">
      <div class="row mt-4 gap-6">
        <button v-if="!pointEdit" class="mini-btn flex-1 jc-center"
                :disabled="stickerBusy || !ready" title="在预览上点选贴纸的新落点（草稿态，保存后才写 polish.toml）"
                @click="startManualPickOneStep">
          <Icon name="pin" :size="11" /> 改落点
        </button>
        <div class="mono small">{{ pointEdit ? draftPosPct : stickerPosPct }}</div>
      </div>
      <div v-if="pointEdit" class="row mt-4 gap-6">
        <button class="mini-btn primary" :disabled="stickerBusy" @click="savePointEdit"><Icon name="check" :size="11" /> 保存落点</button>
        <button class="mini-btn" :disabled="stickerBusy" @click="cancelPointEdit">取消</button>
      </div>
    </template>
  </div>

  <!-- ⚠️ 「音效」分组已整块删除（用户 2026-10-06：删除音效的音量设置）。
       它里面只有一条全局默认音量滑杆；事件自己的 `volume` / `sfx_volume` 优先，
       所以这条滑杆改的是"剩下那些没单独设过的事件"，用户看不出效果。
       ⚠️ **音效轨本身（眼睛 / `[stage.lanes].sfx`）没删** —— 删的只是这个面板分组。
       要改全局默认音量走 `polish.toml` 的 `[sfx] volume`。**别再把这组捡回来。** -->

                <div class="lane-sep"></div>
            <!-- 智能剪辑（原「LLM 剪辑」）：重新分段 + 重新生成全部事件。
                 失败的分段会在时间轴上标色、可单独重做那一段。 -->
            <div class="row" style="gap:6px">
              <button class="btn flex-1 jc-center" data-cap="polish.llm" :disabled="scopeBusy"
                      :title="scopeBusy ? '该片段正在' + scopeBusyText : '重新分段 + 重做全部事件；失败的段会在时间轴上标色，可单独重做'"
                      @click="runLlmJob"><Icon name="sparkles" :size="12" /> 智能剪辑</button>
            </div>

            <!-- 出片：底座未就绪时**不在这里置灰**（点开弹窗才看得到具体原因），
                 弹窗里的主按钮「开始渲染」由 `renderBlocked` 挡住；悬停 title 先提示一句。 -->
            <button class="btn btn-primary mt-auto w-full jc-center export-sticky"
                    data-cap="polish.export" :disabled="scopeBusy"
                    :title="renderBlockReason"
                    @click="openRenderModal"><Icon name="film" :size="13" /> 导出成片</button>

            <!-- 别人（别的视图/标签页）占用这个片段时也提示一句，别让按钮变灰得没头没脑 -->
            <div v-if="!jobRunning && scopeBusyJob" class="hint mt-8">
              该片段正在「{{ kindText(scopeBusyJob.kind) }}」，请稍候
            </div>

            <!-- 任务状态栏**已搬到时间轴编辑器右上角**（2026-10-18 用户要求）——
                 见下面 `<TimelineEditor>` 的 `#status` 槽。这里不再重复一份。 -->

              </template>

              <!-- ⚠️ **片头片尾是独立页签**（用户口径：「片头片尾放在一个单独的页面」）——
                   它原先挤在「项目设置」那一段的末尾，跟字幕样式/贴纸等混在一起。
                   现在与「项目设置 / 画面尺寸」并列成第三个页签，同一位置切换。
                   标记值用 `'intro'`（不是 `'introOutro'`）：与 `INTRO_OUTRO_SIDES` 的
                   `key` 无关，只是页签名。 -->
              <template v-else-if="sideTab === 'intro'">
                  <!-- ── 片头 / 片尾（`[intro_outro]`）────────────────────────────────────
       用户口径：「片头片尾在项目设置内可以选择是否开启，然后可以选择素材库内的视频内容」。
       每一侧 = 一个开关 + 一个素材下拉 + 入点/出点（可裁剪，缺省播完整段）。
       ⚠️ **"开"的判据就是"选没选素材"**（Rust `IntroOutroClip::is_enabled`）——
          不另设一个能和 `asset_id` 打架的 `enabled` 布尔：两个真源必然分叉。
       ⚠️ 素材库是**全局**的（`<程序目录>/stickers/videos/`），下拉开一次就复用（`videoLibrary`）。 -->
  <div class="lane-group" :class="{ on: openLane === 'intro' || openLane === 'outro' }">
    <div class="lane-group-h">片头 / 片尾</div>
    <template v-for="s in INTRO_OUTRO_SIDES" :key="s.key">
      <div class="io-row">
        <label class="io-head">
          <input type="checkbox" :checked="!!introOutro[s.key].asset_id"
                 :disabled="ioBusy || !ready"
                 @change="onIntroOutroToggle(s.key, $event.target.checked)" />
          <span>{{ s.label }}</span>
        </label>
        <template v-if="introOutro[s.key].asset_id">
          <select class="fld-input" :value="introOutro[s.key].asset_id"
                  :disabled="ioBusy || !ready"
                  @change="onIntroOutroAsset(s.key, $event.target.value)">
            <!-- ⚠️ 探不出时长的**照列但禁用**（别隐藏）：用户放进去了却在界面里找不到，
                 比"能用但报错"更难查 -->
            <option v-for="v in videoLibrary" :key="v.name" :value="v.name"
                    :disabled="v.duration == null">
              {{ v.name }}{{ v.duration == null ? '（读不出时长）' : '' }}
            </option>
          </select>
          <div class="io-trim">
            <span class="muted small">入</span>
            <input class="fld-input io-num" type="number" min="0" step="0.1"
                   :value="introOutro[s.key].in_sec" :disabled="ioBusy || !ready"
                   title="从素材的第几秒开始（0 = 从头）"
                   @change="onIntroOutroTrim(s.key, 'in_sec', $event.target.value)" />
            <span class="muted small">出</span>
            <input class="fld-input io-num" type="number" min="0" step="0.1"
                   :value="introOutro[s.key].out_sec" :disabled="ioBusy || !ready"
                   title="到素材的第几秒结束；0 = 播到素材结尾"
                   @change="onIntroOutroTrim(s.key, 'out_sec', $event.target.value)" />
            <span class="muted small io-dur">{{ introOutroSpan(s.key) }}</span>
          </div>
        </template>
        <p v-else class="muted small m-0">未启用</p>
      </div>
    </template>
    <p v-if="ioError" class="small m-0 mt-4 io-err">{{ ioError }}</p>
  </div>
              </template>

              <template v-else>
            <!-- 缩放比例 / 主画面位置（五档吸附）/ 背景（`[stage]`）。
                 值存 polish.toml 的 [canvas] / [stage]；出片与预览共用同一份推导
                 （Rust `resolve_stage` → `_canvas`），这里只做提交 + 重取，不在前端重算。 -->
            <div class="row mb-6 gap-6">
              <button v-for="o in orientationOptions" :key="o.value" class="mini-btn flex-1 jc-center"
                      :class="{ selected: (canvasCfg.orientation || 'landscape') === o.value }" :disabled="stageBusy || !ready"
                      @click="patchCanvas({ orientation: o.value })">{{ o.label }}</button>
            </div>

            <div class="row mb-6">
              <span class="small muted flex-none">缩放比例</span>
              <input type="range" class="flex-1" min="0.1" max="4" step="0.01" :value="stageScaleNum"
                     :disabled="stageBusy || !ready"
                     @change="patchStage({ scale: Number($event.target.value) })">
              <input type="number" class="mono small" style="width:4.4em" min="0.1" max="4" step="0.01"
                     :value="stageScaleNum" :disabled="stageBusy || !ready"
                     @change="patchStage({ scale: clampScale($event.target.value) })">
            </div>

            <!-- 主画面位置 = **两轴各一条五档**（0/25/50/75/100）。贴满的那条轴没有余量
                 （`free_*` = 0⁻），那条滑杆**置灰并写明原因** —— 否则用户拖了没反应只能猜。
                 同比铺满且没放大时整组隐藏（那时两条都无效），放大后自动出现。 -->
            <template v-if="showStageGeom">
              <div class="small muted mb-4"
                   title="两轴各自在可平移余量里五档吸附；放大（scale&gt;1）后同一条滑杆变成裁切取景">主画面位置</div>
              <template v-for="ax in positionAxes" :key="ax.key">
                <div class="row mb-4">
                  <span class="small muted flex-none" style="width:2.6em">{{ ax.label }}</span>
                  <input type="range" class="flex-1" min="0" max="100" step="25" :value="ax.pct"
                         :disabled="stageBusy || !ready || ax.inert" :title="ax.inert ? ax.hint : ''"
                         @change="patchStage({ [ax.key]: Number($event.target.value) })">
                  <span class="mono small" style="flex:none;width:3.2em">{{ ax.inert ? '—' : ax.text }}</span>
                </div>
                <div v-if="ax.inert" class="small muted mb-4">{{ ax.hint }}</div>
                </template>
              </template>
              </template>
            </div>
          </div>
        </div>
        <!-- 时间轴编辑器独占一整行（在预览/生成两栏之下）：横向空间全给刻度与泳道。
             标题/提示由 slot 交给组件，省掉独立卡片头；去静音只在这块，右侧不再重复。
             改动走「本地即时镜像 → 预览实时刷新 → 防抖落盘 → 防抖后处理」这条链。 -->
        <div class="card tl-card mt-16" data-cap="polish.timeline">
          <TimelineEditor ref="timelineRef" :key="'tl' + segKey" :dir="dir" :pid="pid" :current-time="currentTime" :playing="previewPlaying" :reprocess-busy="scopeBusy" :lane-open="openLane" :lanes-on="lanesOn" :src-fps="srcFps" @seek="seekTo" @toggle="togglePreviewPlay" @preview="onTimelinePreview" @saved="onEditSaved" @done="onEditDone" @reprocess="runProcessJob" @retried="onTimelineRetried" @redo-segment="redoSegment" @lane-open="onLaneOpen" @toggle-lane="toggleLane" :point-result="pointResult" @point-pick="onPointPickMode">
            <template #head>
              <b>时间轴编辑器</b>
              <span class="muted small" title="特效轨先选细分类型；改动立即保存，后处理在结束编辑时跑">拖动移动 / 边缘缩放 / 双击删除 / ＋ 在播放头添加</span>
            </template>
            <!-- 任务状态 = **时间轴右上角**（2026-10-18 用户要求从右栏搬来）。
                 ⚠️ 折叠态仍是一行（任务名 + chip），展开的详情是 `position:absolute` 浮层
                 （`.job-wrap` 自己 `position:relative` 当锚）⇒ 不占、不挤时间轴的泳道高度。 -->
            <template #status>
              <!-- 任务状态栏：**常驻**（不再用 `v-if` 按任务有无出现/消失），只报「谁在跑 + 状态 + 进度」。
                   同一件事不说三遍（jobLabel + chip + 「任务完成」），也不回显服务端日志（用户要求）。 -->
              <!-- 任务栏 = **可折叠**（用户 2026-10-06：「任务改成折叠的模式，默认折叠，只显示当前是什么
                   任务，展开显示详情，展开时不要挤占下方控件，是浮在上层的」）。
                   ① 默认折叠：**一行** = 任务名 + 状态 chip（就是"当前是什么任务"）；
                   ② 展开：`position:absolute` 浮在上层，**不参与布局** ⇒ 不挤占下方控件
                      （所以下面那块卡片要 `position:relative` 当定位锚）；
                   ③ 任务在跑时，折叠态也带进度条 —— 不然折叠了就看不到进展。 -->
              <div class="job-wrap">
                <button class="job-head" :class="{ open: jobOpen }" @click="jobOpen = !jobOpen">
                  <b class="flex-1 ellipsis">{{ job.kind ? jobLabel(job.kind) : '任务' }}</b>
                  <span class="chip" :class="jobChipClass">{{ jobStatusText }}</span>
                  <Icon name="chevron-down" :size="11" class="job-caret" />
                </button>
                <div v-if="jobOpen" class="row spread small mt-6">
                  <span v-if="jobRunning" class="muted small mono">{{ jobTimeText }}</span>
                  <button v-if="jobRunning" class="mini-btn danger" :disabled="canceling" @click="cancelJob"><Icon name="x" :size="10" /> 中断</button>
                  <span v-if="!jobRunning" class="muted small">空闲</span>
                </div>
                <div v-if="jobOpen && (job.error || (jobRunning && job.log))" class="muted small mt-6 mono job-log">{{ job.error || job.log }}</div>
                <!-- ⚠️ **失败原因常驻**（2026-10-15）：它不许被折叠态藏起来。
                     `webui/src/AGENTS.md` 写着"状态栏常驻…**唯一例外：失败原因必须显示**" ——
                     而这里原先 condition 是 `jobOpen && …`，`jobOpen` 默认 false ⇒
                     用户**只看到一枚红 chip「失败」**，必须手动展开才知道为什么失败。
                     失败是"我要不要重试/改参数"的决策点，藏在一次点击之后等于没有。
                     ⚠️ 只在**失败**时渲染这一条：成功/进行中不额外占高度（与"状态常驻"不冲突）。 -->
                <div v-if="job.status === 'failed' && job.error" class="muted small mt-6 mono job-log job-err">{{ job.error }}</div>
              </div>
            </template>
          </TimelineEditor>
        </div>

        <!-- 锚点②：封面设计 -->
        <div id="sec-cover" ref="coverCardEl" class="mt-16 anchor-target" data-cap="polish.cover"><CoverDesigner :key="'cv' + coverKey" :dir="dir" :pid="pid" @changed="refreshClipEntry(true)" /></div>

        <!-- 产物整行（**两种模式共用**）：成片 + 封面 + 输出目录。快速模式也要看得到产物。 -->
        <!-- 锚点③：产物（文件夹视图） -->
        <div id="sec-artifact" class="card mt-16 artifact-bar anchor-target" data-cap="polish.artifact">
          <div class="row spread">
            <div class="row">
              <b class="t m-0">产物</b>
              <!-- 文件名不在标题行复述：右半的左列就是**文件清单**（按产出先后），右侧是选中那份的预览 -->
              <span v-if="artifacts.length" class="muted small">{{ artifacts.length }} 个文件</span>
            </div>
            <div class="row">
              <!-- 下载 = **选中的那份**（清单里点哪一行就是哪一份）；没有产物就整颗不渲染 -->
              <a v-if="activeArtifact" class="mini-btn" :href="activeArtifactUrl" download
                 :title="'下载 ' + activeArtifact.name">
                <Icon name="download" :size="12" /> 下载
              </a>
              <!-- 打开输出目录：**只在本机（本地免登录）**渲染 —— 服务端模式下这个端点也不存在
                   （远端的人点一下、服务器上弹窗口是不可接受的）。 -->
              <button v-if="isLocal" class="mini-btn" @click="openOutDir">打开输出目录</button>
            </div>
          </div>
          <!-- 产物卡 = **左右两栏 + 固定高度**（用户 2026-11-14 口径：没产物时不许塌成一条，
               有产物时的高度才是常态）。左：发布标题三行（标题 / 主播名 / 完整标题）；
               右：**文件夹视图**（用户 2026-11-22 口径：「类似文件夹的格式，左为列表、显示顺序先后，
               右侧为预览」）—— 左列 = 全部产物文件（每个版本都在），右列 = 选中那份的预览。
               空态照旧是虚线占位框，高度不塌。
               标题写的是 `output/publish_config.json` 的 `clips[].title`（投稿链路读那份），**不是**
               `clip.json` 的标题 —— 后者是片段身份（重新检测靠它匹配目录，见 `clip_title_put_impl`）。
               ⚠️ 复制别只靠 `navigator.clipboard`：它只在安全上下文（https / localhost）里存在，
               内网 `http://<ip>:26320` 下是 undefined ⇒ 必须有 execCommand 兜底。 -->
          <div class="art-body">
            <div class="art-left">
              <!-- ① 标题（**没有**开关：标题永远在；字号/字重比主播名重一档，两行一眼分得开） -->
              <div class="art-field art-field-title">
                <label class="muted small" for="pub-title-in">标题</label>
                <!-- 「同步」放输入框**前面**（用户口径 2026-11-28）：封面标题在封面设计器里
                     （`[cover] title_lines`，LLM 生成标题**只有那一处**有这个能力），而发布标题
                     在产物卡这边只能手打 —— 这个按钮把那份标题拼成一行填进来。 -->
                <div class="title-cell">
                  <button type="button" class="mini-btn title-sync"
                          :disabled="titleSyncing"
                          title="把封面设计器里的标题（LLM 生成的那份）同步到这里"
                          @click="syncTitleFromCover">{{ titleSyncing ? '同步中…' : '同步' }}</button>
                  <input id="pub-title-in" v-model="titleBase" placeholder="标题"
                         @change="savePublishTitle" @keydown.enter.prevent="savePublishTitle">
                </div>
              </div>
              <!-- ② 主播名（2026-11-22）：**位置固定在后**（`标题【名】`），不再有前/后。
                   三级取值：片段覆盖 > 本项目「写回本项目」那个值 > 程序默认。
                   · 开关 = 这条片段用不用名字（关 ⇒ 落盘 `streamer_name: ""`，锁定为不用）；
                   · 输入框空 = **跟随本项目**（占位符显示当前跟随到的名字），填了 = 锁定成这个；
                   · 「写回本项目」= 把当前值设成整个项目的默认（此后跟随的片段一起变）。
                   ⚠️ 名字只进**产物标题**，不参与切片/检测/目录命名（见 core 的 naming 卡）。 -->
              <div class="art-field art-field-name" :class="{ off: !useName }">
                <label class="small name-toggle" role="button" tabindex="0"
                       :title="useName ? '这条片段会带主播名 · 点一下关掉' : '这条片段不带主播名 · 点一下打开'"
                       @click.prevent="toggleName" @keydown.enter.prevent="toggleName" @keydown.space.prevent="toggleName">主播名</label>
                <div class="name-cell">
                  <input id="pub-name-in" v-model="pubName" :placeholder="namePlaceholder"
                         :title="'主播名：空 = 跟随本项目；填了 = 只影响这条片段'"
                         @change="savePublishTitle">
                  <button type="button" class="mini-btn name-to-project" :disabled="!nameHint"
                          :title="'把当前主播名写成本项目默认（跟随本项目的片段一起生效）'"
                          @click="saveNameToProject">写回本项目</button>
                </div>
              </div>
              <!-- ③ 完整标题：**纯文本、单击即复制**（没有按钮、没有「完整」标签）。
                   它和上面两行共用同一套栅格 ⇒ 左边缘与输入框严格对齐；
                   右下角常驻「单击复制」小字（复制成功就地变「已复制」，不靠 tooltip）。 -->
              <div class="art-final-row">
                <div class="pub-final" :class="{ empty: !finalTitle.trim() }"
                     role="button" tabindex="0"
                     @click="copyPublishTitle" @keydown.enter.prevent="copyPublishTitle">
                  <span class="pub-final-text">{{ finalTitle.trim() || (publishTitleLoaded ? '（开关都关掉了 · 上面填标题或主播名）' : '读不到片段标题') }}</span>
                  <span v-if="titleSaving" class="copy-hint">保存中…</span>
                  <span v-else class="copy-hint" :class="{ ok: !!titleFlash }">{{ titleFlash || '单击复制' }}</span>
                </div>
              </div>
              <div v-if="titleErr" class="muted small warn">{{ titleErr }}</div>
            </div>
            <div class="art-sep" aria-hidden="true"></div>
            <!-- 右半 = **文件夹**：左列是**全部**产物文件、按**产出先后**排（成片的每个版本
                 `vtuber-clip_1.mp4`、封面的每个版本 `cover_1.jpg` 都在；排序与"哪些算产物"
                 全由服务端 `api/polish.rs::artifact_files_of` 判，前端不再从目录推一份）：
                 点一行 → 右侧换成那份的预览（视频可播 / 封面可看），标题行的「下载」跟着换。 -->
            <div class="art-folder">
              <div ref="artFilesEl" class="art-files" role="listbox" aria-label="产物文件（按产出先后）">
                <button v-for="f in artifacts" :key="f.name" type="button" class="art-file"
                        :class="{ on: f.name === activeArtifactName }" role="option"
                        :aria-selected="f.name === activeArtifactName"
                        :title="f.name + '（' + artifactMeta(f) + ' · 点击预览）'"
                        @click="pickArtifact(f.name)">
                  <Icon class="art-file-ico" :name="f.kind === 'video' ? 'film' : 'image'" :size="11" />
                  <span class="art-file-name">{{ f.name }}</span>
                  <span class="art-file-time">{{ artifactWhen(f) }}</span>
                </button>
                <p v-if="!artifacts.length" class="art-files-empty">还没有产物</p>
              </div>
              <div class="art-sep" aria-hidden="true"></div>
              <div class="art-preview">
                <video v-if="activeArtifact && activeArtifact.kind === 'video' && !previewFailed"
                       :key="'a' + activeArtifact.name" :src="activeArtifactUrl" controls playsinline
                       :title="activeArtifact.name" @error="previewFailed = true"></video>
                <img v-else-if="activeArtifact && activeArtifact.kind === 'image' && !previewFailed"
                     :key="'a' + activeArtifact.name" :src="activeArtifactUrl" :alt="activeArtifact.name"
                     :title="activeArtifact.name" @error="previewFailed = true">
                <div v-else class="art-box empty">
                  <span>{{ activeArtifact ? '预览失败' : '未渲染' }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 右侧浮动锚点栏（用户 2026-11-22）：快速跳到 视频编辑 / 封面设计 / 产出。
             固定贴在视口右缘（`.main` 的滚动条之外那一圈留白里），窄屏直接不渲染 ——
             它只是导航，不承载任何功能。 -->
        <nav class="page-anchors" aria-label="页面锚点">
          <button v-for="a in anchors" :key="a.id" type="button" class="anchor-dot"
                  :class="{ on: activeAnchor === a.id }" :aria-label="a.label" :title="a.label"
                  @click="jumpTo(a.id)">
            <Icon :name="a.icon" :size="13" />
            <span class="anchor-label">{{ a.label }}</span>
          </button>
        </nav>
      </template>
    </template>

    <!-- 渲染导出弹窗 -->
    <AppModal :show="renderModal" title="导出成片" @close="renderModal = false">
      <label>输出文件（项目内相对路径，留空用默认）</label>
      <!-- ⚠️ 示例用**真实默认名**（`vtuber-clip.mp4`，见 `project/config.rs::default_output`）。
           以前写的是 `export.mp4` —— 那只是文档里的举例，实际产物叫 vtuber-clip，
           用户照着示例找文件会**找不到**（2026-10-18 实际问过一次「为什么有好几版本」）。 -->
      <input v-model="renderOutput" placeholder="vtuber-clip.mp4">
      <p class="hint mt-6">
        只接受项目内相对路径<span class="muted">（同名自动改名）</span> <span class="mono">名字_1.mp4</span>。
      </p>
      <!-- ⚠️ 「版本数」下拉**已删除**（2026-10-18 用户口径：「为什么要一次渲染多个同样的视频？
           没有理由吧，版本号 _n 是之前就完成的，这个没有意义」）。
           多版本成片（§9）与「同名不覆盖 ⇒ 自动加 _n」是**两件事**：后者保留（它才是留历史的手段），
           前者整条移除（CLI --versions、后端字段、候选算法一起删）。 -->
      <!-- 出片通道下拉已删：出片只有底座一条腿（本仓那条 headless Chrome 兜底腿 2026-10-01
           整条删除），留一个只有一个选项的下拉只会让人以为"还有得选、只是我没选对"。 -->
      <!-- 就绪位（M3）：底座不可用时**在点渲染之前**就说明白，而不是任务跑到一半才失败。
           只报"能不能用 + 什么原因"，列出的路径挂在 title 里（不占行内宽度）。 -->
      <p v-if="dhampirStatus && !dhampirStatus.ready" class="hint mt-6 warn">
        底座当前不可用：{{ dhampirProblems }}
      </p>
      <p v-else-if="dhampirStatus && dhampirStatus.ready" class="hint mt-6" :title="dhampirDetail">
        底座就绪 ✓（画面归它、音轨仍由本仓混）
      </p>
      <p v-else class="hint mt-6" title="出片走独立的 Dhampir 底座（本机 GPU + ffmpeg，画面归它、音轨仍由本仓混）；底座不可用会明确报错，不静默换路">
        底座未就绪
      </p>
      <template #footer>
        <button class="btn btn-primary" :disabled="scopeBusy || renderBlocked"
                :title="renderBlockReason"
                @click="doRender">开始渲染</button>
        <button class="btn" @click="renderModal = false">取消</button>
      </template>
    </AppModal>
  </div>
</template>

<script setup>
import { ref, computed, reactive, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from '../stores/toast'
import { confirmDialog } from '../stores/dialog'
import { ui, toggleFragOpen, setCrumbTail } from '../stores/ui'
import Icon from '../components/Icon.vue'
import UiPageHeader from '../components/ui/UiPageHeader.vue'
import UiSkeleton from '../components/ui/UiSkeleton.vue'

import AppModal from '../components/AppModal.vue'
import PolishPreview from '../components/PolishPreview.vue'
import TimelineEditor from '../components/TimelineEditor.vue'
import FragmentList from '../components/polish/FragmentList.vue'
import CoverDesigner from '../components/CoverDesigner.vue'
import { clipMediaUrl } from '../utils'
import { humanBytes } from '../stores/project'
import { api } from '../api/client'
import { addClient } from '../stores/log'
import { projectData } from '../api/projectData'
import {
  fetchProject, fetchSubtitles, saveProjectPatch,
  initPolish, runLlm, runLlmSegment, runProcess, runRender, runCover,
  fetchDhampirStatus, fetchDhampirProject, fetchStickerSources, fetchFonts,
  fetchVideoLibrary,
  openPath, REGION_LABELS,
} from '../api/polish'
import { localNoAuthKnown } from '../stores/health'
// `/api/health` 的同一份缓存：P2 快速模式的「智能剪辑」能力位（别在这里再拉一次）。
import { healthPayload, refreshHealth } from '../stores/health'
import { ensureFontFace, findFontInLibrary, fontFamilyFor, fontLabelFor } from '../polish/fonts'
import { freeRect, regionRect } from '../polish/engine'
import { jobsApi, watchJob, busyOn, clipKey, kindText, KIND_ZH, QUEUED_HINT } from '../api/jobs'
import { useJobs } from '../composables/useJobs'

const route = useRoute()
const router = useRouter()
const routePid = route.params.pid || ''
const pid = ref(routePid)
const dir = ref('')
const clipName = computed(() => route.params.clip || '')
/** ⚠️ **出片页只有精修一种模式**（2026-11-13 用户口径：不留快速切片）。
 *  快速模式那一列（智能剪辑 / 画面 / 导出成片 / 封面）及其四颗能力锚点已整块删除；
 *  `?mode=pro` 一次性覆盖、`yekitrim.polish.mode` 持久化一并作废。 */
/** 当前已经加载完成的片段名：用于跳过 `load()` 自己 `router.replace` 触发的 watch。 */
const loadedClip = ref('')
// 记住最后操作过的片段：下次从侧栏进精修页自动回到它（每项目一个键）
const LAST_CLIP_KEY = computed(() => 'yekitrim.polish.last.' + pid.value)
watch(clipName, (name) => {
  if (name) { try { localStorage.setItem(LAST_CLIP_KEY.value, name) } catch {} }
  // 片段切换只改路由，必须在这里触发加载；但 `load()` 自己 replace 路由时不要再触发一次。
  if (name === loadedClip.value) return
  // ⚠️ **已经在编辑器里就别再走"骨架屏那一路"**（`load()` 非静默 ⇒ `loading=true` ⇒ 模板里那条
  // `v-if="loading"` 把整棵编辑器换成骨架屏并**卸载**它）。卸载的代价不只是滚动位置：
  // `PolishPreview` 里那块 `<canvas id="dhampir-canvas">` 一换节点就完了 —— 底座**一页只 attach
  // 一次、没有 detach** ⇒ 新 canvas 从没被 present 过 ⇒ **画面全黑，只能 F5**
  // （用户 2026-10-06 报的「在精修列表内切换精修视频，不会重载 Dhampir 导致黑屏」就是这个）。
  // 所以：编辑器已经在时**静默加载**，canvas 原地留着；Dhampir 那条腿由 `PolishPreview`
  // 自己 `watch(props.dir)` 换片段（见那边的 `switchDhampirClip`）。
  const hadEditor = ready.value
  if (hadEditor) resetClipUiState()
  load({ silent: hadEditor })
})

/** 切片段时**必须自己清掉**的那几件"按片段记账"的界面状态。
 *
 * ⚠️ 以前这些是**靠"整棵编辑器重挂"顺手清零**的；现在切片段不再重挂（上面那条），
 * 不清就会拿**上一个片段**的草稿去写**这个**片段 —— 最坏的是贴纸固定落点（点一下「保存落点」
 * 就把上个片段的坐标写进新片段）。
 *
 * 各组件各自的责任（**别在这里重复做**）：
 *   · `TimelineEditor`：自己 `watch(props.dir)` → `commitEdit` + `resetTimelineState` + `loadData`
 *     （所以**不能**靠 `segKey++` 重挂它 —— 那条路不会 `commitEdit`，会把没落盘的改动丢掉）；
 *   · `PolishPreview`：自己 `watch(props.dir)` 换片段（**绝不能**重挂 —— canvas！）；
 *   · `CoverDesigner`：**只能重挂** —— 它的配置只在 `onMounted` 读一次、没有 dir 监听，
 *     不重挂就是"看着上个片段的封面、一改就写进这个片段"（`coverKey++`）。
 * 任务状态栏（`job` / `jobClose`）**刻意不动**：那是全项目共享的队列显示，不是片段级草稿
 * （与改动前的行为一致）。 */
function resetClipUiState() {
  // ⚠️ **不要在这里 `coverKey++`**（2026-10-06 事故）：这一句发生在 `load()` 之前，而
  // `dir` 是 `doLoad` 里 `await loadClips()` **之后**才更新的 ⇒ 重挂出来的封面设计器
  // 挂载时拿到的还是**上一个片段的 dir**，读的是上一份 `[cover]`，而它的 600ms 防抖保存
  // 用的是更新后的 `props.dir` ⇒ **把上一个片段的整套封面配置写进这个片段**
  // （实测：两个片段的 `[cover]` 段 1073 字节逐字节相同、标题一模一样）。
  // 现在改由 `CoverDesigner` 自己 `watch(props.dir)` 换片段（见那边的说明）。
  selectRegion.value = ''
  pointEdit.value = false
  draftPos.value = { x: 50, y: 50 }
  renderModal.value = false
  renderOutput.value = ''
  canceling.value = false
  previewPlaying.value = false
  currentTime.value = 0
  openLane.value = ''
}
const title = ref('精修编辑器')
/**
 * 面包屑尾部 = **当前片段标题**（用户 2026-11-22）。
 *
 * 顶栏原来在「出片」后面跟着项目来源标签（「本机 · 耶斯yeki/<录播目录名>」），而项目名
 * 本身就是那个目录名 —— 录播名等于写了两遍。片段标题才是「我正在改哪一条」，放在那个位置。
 * 没进片段（列表空态 / 初始化卡）就交回 App.vue 的来源标签（那边还会挡掉与项目名重复的）。
 */
watch([() => title.value, () => dir.value], () => {
  const t = String(title.value || '').trim()
  setCrumbTail(dir.value && t && t !== '精修编辑器' ? t : '')
}, { immediate: true })
const loading = ref(false)
const ready = ref(false)
const cfg = ref(null)
const subs = ref([])
const dm = ref([])
/// §5 T5 真卡拉OK：`data/karaoke-cues.json` 的 `cues`（逐字时刻表，给预览画逐字推进）。
/// ⚠️ 空数组 = 不逐字（整条显示）—— 没开开关 / 没跑过 `process` 的工程都是这一档。
const karaokeCues = ref([])
const clips = ref([])
/** 切片列表读取失败的原因（非空 → 界面走错误条，**不进"还没有可精修的切片"那个空态**）。
 *  以前失败被 `catch { clips = [] }` 伪装成空态，用户会以为切片丢了。 */
const clipsError = ref('')
/** 字幕读取失败的原因（非 404 才算；404 = 还没转写，是空态）。
 *  非空时**保留旧 subs 与旧 persistedSubs**，只出一条可见错误条（见 `doLoad` 里的注释）。 */
const subsError = ref('')
/** 当前片段的配置读取失败的原因（非空 → 走错误条，**不落到「未初始化精修项目」**） */
const cfgError = ref('')
const clipEntry = ref(null)
/** 片段目录（规范化）→ `/api/project-data/polish` 行，供片段列表显示状态 */
const polishByDir = ref({})
const currentTime = ref(0)
const previewKey = ref(0)
/** 时间轴重挂载计数（仅当磁盘上的 segments/屏蔽轨道被服务端改写：LLM 剪辑 / 初始化 / 去静音）。
 *  静默刷新不再卸载编辑器，所以需要重挂载的组件自己带 key。 */
const segKey = ref(0)
/** 封面设计器重挂载计数（封面任务完成后重挂拉新图） */
const coverKey = ref(0)
const renderModal = ref(false)
const renderOutput = ref('')
// 出片通道这个选择项**已删除**（2026-10-01）：出片只剩底座一条腿，本仓那条 headless
// Chrome 兜底腿整条删掉了，留一个只有一个选项的下拉只会让人以为"还有得选、只是我没选对"。
/** 底座出片通道的就绪位（M3）：片段一就绪就**预取**，打开导出弹窗时再刷新一次；
 *  `null` = 还没问到（不显示任何提示、也不挡导出）。 */
const dhampirStatus = ref(null)
const dhampirProblems = computed(() =>
  (dhampirStatus.value?.problems ?? []).map((p) => String(p).split('（')[0]).join('；'),
)
const dhampirDetail = computed(() =>
  [
    dhampirStatus.value?.binary ? `二进制：${dhampirStatus.value.binary}` : '',
    dhampirStatus.value?.translator ? `转译器：${dhampirStatus.value.translator}` : '',
    dhampirStatus.value?.font ? `字体：${dhampirStatus.value.font}` : '',
    dhampirStatus.value?.font_bold
      ? `字体粗体：${dhampirStatus.value.font_bold}`
      : dhampirStatus.value?.font
        ? '字体粗体：没有（700/600 的字重会退回常规体，成片笔画会比预览细）'
        : '',
    dhampirStatus.value?.node_version ? `Node：${dhampirStatus.value.node_version}` : '',
    dhampirStatus.value?.contract_version ? `project_schema=${dhampirStatus.value.contract_version}` : '',
  ]
    .filter(Boolean)
    .join('\n'),
)
/** 这份就绪位是给哪个片段问的：换片段要清掉旧结论，别拿上一个片段的答案挡这个片段的导出。 */
let dhampirStatusDir = ''

/** `/api/health.llm === false`：快速出片的「智能剪辑」置灰并给去配置的入口。
 *
 *  ⚠️ **只挡智能剪辑，不挡导出**（没有 AI 也照样能出片）；读不到 health 时保持 `false`
 *  （= 不误报"没配"、也不误灰按钮）—— 与预处理页 `llmMissing` 同一条口径。
 *  ⚠️ 读的是 `stores/health.js` 的**唯一缓存**（首页 checklist 同源），别在这里再拉一次。 */
const llmMissing = ref(false)

async function loadLlmReady() {
  const h = healthPayload() || await refreshHealth()
  llmMissing.value = h?.llm === false
}

/**
 * 预取/刷新底座就绪位。
 *
 * 以前只在打开「导出成片」弹窗时问一次，于是**用户点开弹窗才发现不可用**；P1 把它提到
 * "片段加载完就问"（主按钮也能据此提前置灰）。失败不影响出片流程 —— 只是不显示提示，
 * 真正点「开始渲染」时该报的错照旧会报（`api()` 已记日志）。
 *
 * `force`：用户刚点开导出弹窗，重新问一次（底座可能刚装好/刚坏掉）。
 */
async function loadDhampirStatus(force = false) {
  const target = dir.value
  if (!target || !ready.value) return
  if (!force && dhampirStatusDir === target) return
  dhampirStatusDir = target
  try {
    dhampirStatus.value = await fetchDhampirStatus(pid.value, target)
  } catch {
    // 就绪位拿不到 = 不显示提示（点导出时该报的错照旧会报）
  }
}

// `dir` / `ready` 一就绪就预取（不再等点开弹窗）；换片段时先清旧结论。
watch([dir, ready], () => {
  if (!dir.value || !ready.value) return
  if (dhampirStatusDir === dir.value) return
  dhampirStatus.value = null
  loadDhampirStatus()
})

/** 打开"导出成片"时刷新一次底座就绪位（失败不影响出片流程）。 */
async function openRenderModal() {
  renderModal.value = true
  await loadDhampirStatus(true)
}
const timelineRef = ref(null)
const previewRef = ref(null)
/** 封面设计器那张卡的 DOM（快速模式「编辑封面」切到精修后滚过去）。 */
const coverCardEl = ref(null)

// ---- 源素材帧率（成片轨的帧号域分母）----
// ⚠️ **不是**工程网格帧率（`timeline.timebase`，转译器给它 30fps 下限）：电台那种 5fps 素材
// 的网格会被抬到 30fps，拿网格帧率去算 `edlOutStart` 就是 6 倍错位，而且**不报错**。
// 真源是转译工程里那条视频素材自己的 `timebase`（与 `PolishPreview` 的 `dhampirSourceFps`
// **同一个值**，回落链也逐级相同：素材时基 → 工程网格 → 30）。
const srcFps = ref(30)
/** 是否拿到了真的源帧率（没有 ⇒ 成片轨的帧号不可信，面板里要如实说一句） */
const srcFpsKnown = ref(false)
async function loadSrcFps() {
  try {
    const res = await fetchDhampirProject(pid.value, dir.value)
    const project = res && res.project
    if (!project) return
    const tb = project.timeline && project.timeline.timebase
    const seqFps = tb && tb.num > 0 && tb.den > 0 ? tb.num / tb.den : 30
    const asset = ((project.assets || []).find((a) => a.kind === 'video')) || {}
    const atb = asset.timebase || {}
    srcFps.value = atb.num > 0 && atb.den > 0 ? atb.num / atb.den : seqFps
    srcFpsKnown.value = true
  } catch (e) {
    // 静默回落会让成片轨的 out_start 整体错位 —— 必须留痕。**但不拦页**：转译要跑 node，
    // 底座没装好的机器上它本来就拿不到，而那时成片轨也还没开。
    srcFpsKnown.value = false
    addClient('debug', '源帧率取不到（成片轨按 30fps 显示）：' + (e && e.message ? e.message : e), 'polish')
  }
}

const job = reactive({ id: '', kind: '', status: '', current: 0, total: 0, log: '', error: '' })
let jobClose = null
let jobTimer = null
let canceling = ref(false)
const jobStartMs = ref(0)
const jobElapsed = ref(0)

const jobRunning = computed(() => job.status === 'running' || job.status === 'queued')

// ---- 作用域互斥（并行能力的关键）----
// 后端按「资源键」互斥：同片段的渲染/LLM/后处理/封面互斥，不同片段、不同项目、别的
// 项目正在转写……都不影响这一页。这里用同一套键判断"我这个片段忙不忙"，
// 只有自己片段被占用时才禁用按钮（以前是"任何地方有任务在跑就全灰"）。
const { jobs: allJobs, reload: reloadJobs } = useJobs()
const myKeys = computed(() =>
  dir.value && clipName.value ? [clipKey(pid.value, clipName.value)] : []
)
/** 占着这个片段的活动任务（可能是别处发起的，比如切片页的重切、另一个标签页） */
const scopeBusyJob = computed(() => busyOn(allJobs.value, myKeys.value))
const scopeBusy = computed(() => !!scopeBusyJob.value || jobRunning.value)
/** 谁在占用（按钮 title 与提示文案用） */
const scopeBusyText = computed(() => {
  if (jobRunning.value) return jobLabel(job.kind)
  return scopeBusyJob.value ? kindText(scopeBusyJob.value.kind) : ''
})
/** 底座**明确说不可用**时挡住导出（`null` = 还没问到 ⇒ 不挡；真点下去时该报的错照旧会报）。 */
const renderBlocked = computed(() => !!(dhampirStatus.value && !dhampirStatus.value.ready))
/** 导出按钮/弹窗主按钮被挡的原因（没被挡时为空串）—— 别让按钮灰得没头没脑。 */
const renderBlockReason = computed(() => {
  if (renderBlocked.value) return '底座未就绪：' + (dhampirProblems.value || '原因见导出弹窗里的提示')
  if (scopeBusy.value) return '该片段正在' + scopeBusyText.value
  return ''
})
const jobStatusText = computed(() => {
  if (!job.id) return '空闲' // 状态栏常驻：没任务时也要有状态，不许整块消失
  return { queued: '排队中', running: '运行中', succeeded: '完成', failed: '失败', cancelled: '已取消' }[job.status] || job.status
})
const jobChipClass = computed(() => {
  if (job.status === 'failed' || job.status === 'cancelled') return 'r'
  if (job.status === 'succeeded') return 'g'
  return jobRunning.value ? 'b' : 'n'
})
const jobTimeText = computed(() => {
  const sec = Math.max(0, Math.floor(jobElapsed.value))
  if (sec < 60) return sec + 's'
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m + 'm' + (s ? s + 's' : '')
})
// 贴纸配置 = polish.toml 顶层 sticker_source（LLM 生成时可选的贴图来源池）
const stickerSource = computed(() => cfg.value?.sticker_source || [])
const stickerSources = ref([]) // 全局可用来源（emoji + 贴纸库包）
/** 贴纸来源列表读取失败的原因（非空 → 不显示"贴纸库为空"这个假空态） */
const stickerSourcesError = ref('')
/** 实际渲染的选项 = 全局可用来源 + 已配置但当前库里没有的来源（后者仍能点掉）。 */
const allStickerOptions = computed(() => {
  const known = new Set(stickerSources.value.map((s) => s.name))
  const extra = stickerSource.value
    .filter((n) => !known.has(n))
    .map((n) => ({ name: n, builtin: false, missing: true, tags: [], description: '已配置，但当前贴纸库里没有这个来源' }))
  return [...stickerSources.value, ...extra]
})

// ---- 字幕字体（字体库 = <数据目录>/resources/fonts）----
// 值存 polish.toml 的 `[style.subtitle] font`，**逐片段**生效（每个片段一份 polish.toml）。
// 空串 = 回兜底字体栈；非空 = 字体库里的 id（文件名去扩展名）。
// 字体只影响预览与出片渲染 —— 不进任务、不触发 process（贴纸/运镜那些重算不读它）。
const fonts = ref([]) // 库里的字体（只读接口）
const fontsRoot = ref('') // 库目录（只有 admin 拿得到；非 admin 不显示那一行）
// 动态兜底字体栈（服务端算：首项随库里默认那支走）—— 透传给预览，`.cap` 栈与成片同源。
// 「设为默认」曾经对预览无效（预览写死 LXGW 开头的栈），就是这行的由来。
const fontFallback = ref('')
// emoji 补充槽位（服务端自动选，至多一支；库里没有就是空串）—— 透传给预览拼在栈尾。
const fontEmoji = ref('')
const fontsError = ref('')
const fontSaving = ref(false)
const subtitleFont = computed(() => cfg.value?.style?.subtitle?.font || '')
// 弹幕时间偏移（精修工程参数，[style.danmaku] offset_secs，默认 -3 = 整体提前 3 秒）。
// 老工程 / 手写 toml 缺这个键时按 serde 默认 -3 显示。
const dmOffset = computed(() => {
  const raw = cfg.value?.style?.danmaku?.offset_secs
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : -3
})
const dmOffsetSaving = ref(false)

// ── 文字动效（`[elements]`，2026-10-13）─────────────────────────────
// ⚠️ **读的是 `cfg.elements`（`polish.toml` 的 `[elements]` 段）**，不是 `style.*`：
//    这批动效参数是**工程级**的（打字机、抖动、底衬、摇摆），与按档的颜色/字体不同。
// ⚠️ 缺键 ⇒ `null`（= 关）。**不许回落到某个"看起来合理"的数** ——
//    回落后用户一按保存就会把那个数写进 toml，老工程凭空多出内容（R4）。
const elementsSaving = ref(false)
const swayDeg = computed(() => numOrNullValue(cfg.value?.elements?.sway_deg))
const swayMs = computed(() => numOrNullValue(cfg.value?.elements?.sway_ms))

// ── §23 节奏报告（**只读**；界面那一行已按用户口径撤下，接线保留）────────────
// ⚠️ 后端只在**扫出空档时**才落 `data/pacing.json` ⇒ 没有这个键 = 画面本来就很密。
//    **必须把这两种情况分开显示**：把"很密"显示成"0 段空档"是错的
//    （用户会以为算过、以为没问题），而显示成"没有数据"也是错的（其实正是好结果）。
// ⚠️ 这三件（`pacing` / `pacingText` / `pacingTitle`）**故意留着**（用户 2026-10-13 口径：
//    「只删界面、保留前端接线」，`webui/scripts/check-layout-invariants.mjs` ① 逐个钉着"定义必须存在"）。
//    下次要把那一行显示加回来，模板里直接用它 —— 别当成没人用的死代码删掉。
const pacing = computed(() => cfg.value?._pacing || null)

/** 一行摘要。⚠️ 行内文案 ≤20 字（右栏内容宽只有 266px）。 */
const pacingText = computed(() => {
  const p = pacing.value
  if (!p) return ''
  const n = Number(p.count) || 0
  if (n <= 0) return '画面够密'
  return `${n} 段静止，最长 ${(Number(p.longest_secs) || 0).toFixed(1)}s`
})

/** 详细信息进 `title`（行内放不下）。 */
const pacingTitle = computed(() => {
  const p = pacing.value
  if (!p) return ''
  const n = Number(p.count) || 0
  const base = `超过 ${Number(p.min_gap_secs) || 6}s 无画面变化算一段静止。`
  if (n <= 0) return base + '本片没有这样的区间。'
  const total = (Number(p.total_secs) || 0).toFixed(1)
  return base + `本片 ${n} 段，共 ${total}s。` +
    '这只是提示：留白是"没有说话"，不代表画面有问题，所以不会自动补运镜。'
})

/** 读一份"可能是 undefined / null / 脏值"的配置数 ⇒ 数字或 `null`（= 没配）。 */
function numOrNullValue(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** 表单原始值 → 写进配置的数；`<= floor` 一律当"关" ⇒ `null`（发出去就是删键）。 */
function toNullBelow(raw, floor) {
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= floor) return null
  return n
}

/** 滑块用的：`0` 表示关。 */
function rangeOrNull(e, floor) {
  return toNullBelow(e.target.value, floor)
}

/** 数字框用的：顺手夹在 `[floor, cap]`（手填的数字不吸附 step，但不能越界）。 */
function numOrNull(e, floor, cap) {
  const n = toNullBelow(e.target.value, floor)
  return n === null ? null : Math.min(n, cap)
}

/**
 * 保存 `[elements]` 的若干字段。
 *
 * ⚠️ **发 `null` 而不是 `0`**：服务端 `patch_config_file` 见到 `null` 会**删掉那个键**，
 * 于是"关掉"= 老工程原样（R4）；发 `0` 会写出 `sway_deg = 0`，虽然渲染上等价，
 * 但**文件变了**，老工程重存就多内容。
 *
 * ⚠️ 走 `cfg.value.elements` 的**乐观合并 + 失败回读**（与同页其它 patch 一致）：
 * 失败时若不回读，界面会留着用户刚改的值而磁盘没变（"看着保存了"）。
 */
async function patchElements(patch) {
  elementsSaving.value = true
  try {
    await saveProjectPatch(pid.value, dir.value, { elements: { ...(cfg.value?.elements || {}), ...patch } })
    const next = { ...(cfg.value?.elements || {}) }
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete next[k]
      else next[k] = v
    }
    cfg.value = { ...cfg.value, elements: next }
    // 已落盘 ⇒ 同步给 Dhampir 那条腿（它只读磁盘）。
    persistedCfg.value = cfg.value
    toast(patch.sway_deg !== undefined ? '摇摆幅度已保存' : '摇摆周期已保存')
  } catch (err) {
    toast(err.message, 'err')
    await load({ silent: true })
  } finally {
    elementsSaving.value = false
  }
}
/** 下拉选项：**只有库内字体**（2026-10-02 起不再有「（系统默认）」这一项）。
 *
 *  ⚠️ **为什么去掉「（系统默认）」**：自带字体已改成**内嵌**（首次启动就装好），库永远是"有字可用"的
 *  —— 再留一个"回到系统字体栈"的选项，等于给用户一个**必然更差**的选择（系统栈里的
 *  ⚠️ **默认位（`is_default`）的作用（2026-10-06 更正）**：原来这里写的是「默认字体只做
 *  **初始化设定**：老工程没显式选过字体时由它兜底」—— **那句两个方向都错**：
 *  ① 初始化当时**根本不读**它（`cmd_init` 写死 `Noto Sans SC`）⇒ 用户设了默认，新切出的片段照旧不是它；
 *  ② "老工程没显式选过字体"这种工程几乎不存在（init 总会显式写 `font`）。
 *  现在的事实：① `polish init` **会**把默认位写进新工程的 `[style.subtitle] font`；
 *  ② `font` 为空的工程，渲染栈首由它决定。两条判据都由 `fonts::default_text_family` 供给。
 *  ⚠️ **空值不再作为可选字体出现**（2026-10-02 用户要求「这里应该只显示已有的字体」）：
 *  老工程没选过字体时配置里就是空串，那是**合法状态**，但它是「初始化」的表达、不是一种字体，
 *  摆在列表里会让人以为「跟随默认」是第四种字体。它仍会通过**占位项**照实显示（见下面 `if (!cur)`），
 *  用户一旦选了具体字体就再也看不到它。
 *
 *  ⚠️ 只列**真能用**的：`.ttc`（浏览器 @font-face 不认）与没装的自带字体都不进下拉，
 *  否则就是"选得出来、用不了"。
 *  ⚠️ **emoji 字体不进这个下拉**（字体职责分离）：它管"表情"、由系统**自动补充**
 *  （服务端 `fonts::emoji_font` 选一支，经 `/api/polish/fonts` 的 `emoji_family` 透传给预览），
 *  用户不该把一支没有中文字形的字体选成正文 —— 那会让整条字幕变成豆腐块。
 *  服务端 `set_default` / `resolve_font_plan` 也各挡一道（配置是文本文件，用户能手改）。 */
/** 库里能进正文下拉的字体（排除 emoji / .ttc / 未安装），`value` = 库 id。
 *  ⚠️ 字幕与弹幕两个下拉**共用这一份底表**：以前弹幕那份是从 `fontOptions` 里二次过滤的，
 *  而 `fontOptions` 会为了"当前值能选中"把某条的 value 改写成族名 —— 于是弹幕下拉把那条
 *  （判据只认 id）**整个丢掉**（2026-11-19 实测：弹幕字体里没有 Noto Sans SC 了）。 */
const libraryFontOptions = computed(() => {
  const opts = []
  for (const f of fonts.value) {
    if (f.installed === false || /\.ttc$/i.test(f.file || '') || f.emoji) continue
    const base = f.family && f.family !== f.id ? `${f.family}（${f.id}）` : f.id
    opts.push({ value: f.id, label: f.is_default ? `${base}[默认]` : base })
  }
  return opts
})

const fontOptions = computed(() => {
  const opts = [...libraryFontOptions.value]
  const cur = subtitleFont.value
  // ⚠️ 空值只是**占位**、不是「一种可选字体」（老工程从没选过字体时就是它）：
  // 显示成「未指定 · 用默认文字字体」而非列表里的一档 —— 用户选任何具体字体后它自然消失。
  // 这样列表内容 = **库里已有的字体**，与用户口径一致。
  if (!cur) {
    opts.unshift({ value: '', label: '未指定 · 用默认文字字体', placeholder: true })
    return opts
  }
  // ⚠️ 认**三种名字**（2026-10-16）：配置里那串值可能是**库 id**（界面选的），
  //    也可能是**族名/显示名**（`default_font()` 写下的 `Noto Sans SC` 就是族名）。
  //    只认 id 的症状是「明明装了的字体被标成不在字体库」，而它其实一直能用。
  const hit = findFontInLibrary(fonts.value, cur)
  if (!hit) {
    opts.push({ value: cur, label: `${cur}（不在字体库）` })
    return opts
  }
  // ⚠️ 别名命中（值是族名）**不能直接再 push 一条**：那条与库里 id 那条的 label 逐字相同，
  //    用户看到的就是「同一个字体在下拉里出现两次」（2026-11-19 实测：`font = "Noto Sans SC"`
  //    时 id 选项 + 别名选项两份 `Noto Sans SC（NotoSansSC-Regular）`）。
  //    正确做法 = **把库里那条的 value 改写成配置里的写法**（让 `<select>` 选得中），选项仍只一条。
  if (opts.some((o) => o.value === cur)) return opts
  const i = opts.findIndex((o) => o.value === hit.id)
  if (i >= 0) opts[i] = { ...opts[i], value: cur }
  else opts.push({ value: cur, label: fontLabelFor(fonts.value, cur) })
  return opts
})

// ---- 布局框选（取代九宫格）：只有「人物」「弹幕区域」两个区域 ----
// 贴纸落点由 process 按 layout.sticker_area 计算，不在 UI 里框选（要改就手改 polish.toml）。
const FRAMEABLE = ['liver', 'danmaku_area']
/** 正在框选的区域；'' = 不在框选模式（一个 ref 同时表达"选谁"和"是否在框选"） */
const selectRegion = ref('')
/** 编辑中的选框（整帧百分比），仅在框选模式下随拖拽更新 */
const selRect = ref({ x0: 0, y0: 0, x1: 100, y1: 100 })
const curRegion = computed(() => (cfg.value?.layout || {})[selectRegion.value] || null)
/** 该区域是否已有自由选框（否则回退到九宫格 grid） */
const hasFreeRect = computed(() => !!freeRect(curRegion.value))
const selLabel = computed(() => REGION_LABELS[selectRegion.value] || selectRegion.value)
/** 展示用矩形：框选模式看编辑值，否则看已保存的选框 / 九宫格包围盒 */
const shownRect = computed(() => {
  if (selectRegion.value) return selRect.value
  return regionRect(curRegion.value) || { x0: 0, y0: 0, x1: 100, y1: 100 }
})
const rectText = computed(() => {
  const r = shownRect.value
  const f = (v) => (Math.round((Number(v) || 0) * 10) / 10) + '%'
  return `${f(r.x0)}, ${f(r.y0)} → ${f(r.x1)}, ${f(r.y1)}`
})

/** 当前区域的选框作为编辑初值（已是自由选框则用现值，否则取九宫格包围盒）。 */
function loadSelRect() {
  selRect.value = regionRect(curRegion.value) || { x0: 0, y0: 0, x1: 100, y1: 100 }
}

function onSelectRect(r) {
  selRect.value = r
}

/** 点区域按钮：同一个再点一次 = 退出框选；点另一个 = 切换区域。 */
function toggleSelect(region) {
  if (selectRegion.value === region) { selectRegion.value = ''; return }
  selectRegion.value = FRAMEABLE.includes(region) ? region : ''
  if (!selectRegion.value) return
  // 与贴纸点选互斥：框选优先，进框选就丢弃点选草稿（避免两层抢指针）
  cancelPointEdit()
  loadSelRect()
  // 定格当前帧，避免边播边框选
  previewRef.value?.pause?.()
}

const pctStr = (v) => (Math.round(Math.min(100, Math.max(0, Number(v) || 0)) * 100) / 100).toFixed(2) + '%'

/**
 * 落盘 layout 改动后重跑 process。
 *
 * 这两个框是 **process 的输入**，不是渲染的输入：Step 2b 按 `layout.liver` /
 * `layout.danmaku_area` 反选安全区、重写每个贴纸的 `x/y`；Step 2d 把 `anchor`
 * 解析成 `origin`/`to_origin`（每次运行都覆盖）。渲染侧只认这些结果坐标
 * （`index.html` 的 `ce.origin || liverOrigin` 里，读 layout 的只是"事件没写 origin"的兜底），
 * 所以不改框就跑渲染，画面还是旧焦点 —— 渲染内部虽然会先跑一次 process 兜底，
 * 但在那之前编辑器/预览显示的都是旧坐标，看着像"没生效"。
 *
 * process 无 LLM、幂等（每次都按当前 layout 全量重算），与时间轴保存走同一条路。
 */
function reprocessLayout() {
  if (scopeBusy.value) {
    // 选框已经存进 polish.toml 了（保存是同步加锁写，随时可存）；重算等片段空下来
    markPendingProcess('选框保存时该片段正忙')
    toast('选框已保存；该片段忙，稍后自动重算')
    return
  }
  toast('选框已保存，正在重算运镜与贴纸落点…')
  startJob('process', () => runProcess(pid.value, dir.value), { after: () => load({ silent: true }) })
}

/** 保存选框：写入 layout[区域].top_left/bottom_right（读取时优先于 grid），随后重算。 */
async function applySelect() {
  try {
    const lay = { ...(cfg.value?.layout || {}) }
    const region = { ...(lay[selectRegion.value] || {}) }
    const r = selRect.value
    region.top_left = { x: pctStr(Math.min(r.x0, r.x1)), y: pctStr(Math.min(r.y0, r.y1)) }
    region.bottom_right = { x: pctStr(Math.max(r.x0, r.x1)), y: pctStr(Math.max(r.y0, r.y1)) }
    lay[selectRegion.value] = region
    await saveProjectPatch(pid.value, dir.value, { layout: lay })
    cfg.value = { ...cfg.value, layout: lay }
    selectRegion.value = ''
    reprocessLayout()
  } catch (e) {
    toast(e.message, 'err')
  }
}

/** 清除选框：回到该区域的九宫格 grid（不动 grid 本身，可逆）。同样是布局改动 → 一并重算。 */
async function clearSelect() {
  try {
    const lay = { ...(cfg.value?.layout || {}) }
    const region = { ...(lay[selectRegion.value] || {}) }
    delete region.top_left
    delete region.bottom_right
    lay[selectRegion.value] = region
    await saveProjectPatch(pid.value, dir.value, { layout: lay })
    cfg.value = { ...cfg.value, layout: lay }
    loadSelRect()
    reprocessLayout()
  } catch (e) {
    toast(e.message, 'err')
  }
}

// 重新加载配置后同步选框（框选模式中不打断拖拽）
watch(() => cfg.value?.layout, () => { if (!selectRegion.value) loadSelRect() })
// 产物**只**用后端返回的实际文件名（含 _1/_2 版本）：没返回就是**还没渲染过**。
//
// ⚠️ 以前这里回退到一个固定名（`vtuber-clip.mp4`）—— 那个文件通常**不存在**，
// 于是页面挂上一个指向 404 的 `<video>`。而**媒体元素会无限重试**，
// 把浏览器对同一主机的连接数（HTTP/1.1 是 6 条）占住：
// 表现是**其它接口再也排不上队** —— `/api/jobs`（页面每 5~10s 轮询）稳定 10s 超时，
// `engine.js` 模块偶发载入失败，而**服务端日志显示它对每个请求都很快**（200/几十 ms）。
// 排查代价：重启服务、强刷新都无效（问题在浏览器侧），看起来像"服务端卡死"。
// 实测触发：`GET /api/media/2/output/clips/clip-25/vtuber-clip.mp4 → 404`，
// 同时 `/api/jobs → 请求超时（10000ms）` 连续出现。
const renderedFile = computed(() => clipEntry.value?.rendered_file || null)

// ---- 产物文件夹（列表 + 预览）：服务端 `GET /api/project-data/polish` 的 `artifacts` ----
// 用户 2026-11-22 口径：「精修的产物右侧改成类似文件夹的格式，左为列表，显示顺序先后，右侧为预览」。
// 以前右半是"最新成片 + 最新封面"两个框 —— 历史版本（同名不覆盖的 `_1`/`_2`）在界面上根本拿不到，
// 只能去资源管理器里翻。现在左列列全部产物、右侧预览选中的那份。
// ⚠️ **排序与"哪些算产物"只在服务端**（`api/polish.rs::artifact_files_of`）：片段目录里还躺着
// `clip.mp4`（源）、`_proxy_720.mp4`（预览代理）、`_thumb.jpg`、`_cover_bg.jpg`/`_cover_frame.jpg`
// （封面设计器的中间图）—— 前端若自己扫一遍目录，迟早把这些也列成"产物"。
const artifacts = computed(() => {
  const list = clipEntry.value?.artifacts
  if (Array.isArray(list) && list.length) return list
  // 老服务端没有这个字段 ⇒ 退回"最新成片 + 最新封面"两条（不让卡片变成空壳；正常不会走到）
  const out = []
  if (renderedFile.value) out.push({ name: renderedFile.value, kind: 'video', bytes: 0, mtime: 0 })
  const cover = clipEntry.value?.cover_file
  if (cover) out.push({ name: cover, kind: 'image', bytes: 0, mtime: 0 })
  return out
})
const activeArtifactName = ref('')
// 手动选过哪一行（与它所属的片段目录）：同一片段内产物刷新时**别抢回**默认项；
// 换片段即作废（新片段当然要按新片段的默认项来）。
let pickedByUser = false
let pickedForDir = null
const activeArtifact = computed(() =>
  artifacts.value.find((f) => f.name === activeArtifactName.value) || null)
const activeArtifactUrl = computed(() => (activeArtifact.value
  ? clipMediaUrl(pid.value, dir.value, activeArtifact.value.name)
  : ''))
/** 预览失败（文件坏了 / 被删了）：**只影响预览**，清单里那一行还在 —— 别让它退化成"没有产物"。 */
const previewFailed = ref(false)
const artFilesEl = ref(null)

/** 列表行的悬停说明：`成片 · 2.1 MB · 10-30 03:31`（行内只放文件名 + 时分，见 `artifactWhen`）。 */
function artifactMeta(f) {
  const kind = f.kind === 'video' ? '成片' : '封面'
  const size = f.bytes > 0 ? ' · ' + humanBytes(f.bytes) : ''
  return kind + size + (f.mtime > 0 ? ' · ' + fmtArtifactStamp(f.mtime) : '')
}
/** 行尾那个时刻 = **产出先后**的可读证据（列表本身就是按它排的）。只留时分，
 *  日期与大小在悬停里 —— 180px 高的列表里，一行的宽度要优先让给文件名。 */
function artifactWhen(f) {
  const ms = Number(f.mtime || 0) * 1000
  const d = new Date(ms)
  if (!ms || !Number.isFinite(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return p(d.getHours()) + ':' + p(d.getMinutes())
}
/** unix 秒 → `MM-DD HH:mm`（与 `TimelineEditor` / `WorkbenchView` 里那两处局部实现同形；
 *  本仓没有公共的日期格式化函数，为一处四行格式化不值得单独抽模块）。 */
function fmtArtifactStamp(sec) {
  const d = new Date(Number(sec) * 1000)
  if (!Number.isFinite(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
}

/** 用户手动点了一行：换预览、失败态清零（否则上一份的"预览失败"会粘在新文件上），
 *  并记下"这是人选的" —— 之后产物刷新（新出了一版）不许把默认项抢回去。
 *  滚动交给下面那个 `watch([loading, ready, activeArtifactName])`。 */
function pickArtifact(name) {
  if (name === activeArtifactName.value) return
  activeArtifactName.value = name
  previewFailed.value = false
  pickedByUser = true
  pickedForDir = dir.value
}

/** 把选中行滚进列表的可视区。**别用 `scrollIntoView`** —— 它会连带把整个页面滚一段，
 *  产物卡（在页面最底部）会被顶出视口。`.art-files` 是 `position:relative`，`offsetTop` 可靠。 */
function revealActiveArtifact() {
  const box = artFilesEl.value
  if (!box) return
  const row = box.querySelector('.art-file.on')
  if (!row) return
  const top = row.offsetTop
  const bottom = top + row.offsetHeight
  if (top < box.scrollTop) box.scrollTop = top
  else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight
}

/**
 * 换片段 / 产物刷新后重新挑默认项 = **最新那份成片**（与切片卡片「已导出」同口径：走
 * `rendered_file`，而不是"列表最后一行"—— mtime 与版本号在极端情况下会不一致）；
 * 没有成片就退到最近一份封面。已经在选的那份还在列表里就不动（别把用户选的历史版本抢回去）。
 */
watch([() => dir.value, artifacts], () => {
  const list = artifacts.value
  const keep = list.some((f) => f.name === activeArtifactName.value)
  // 用户在这个片段里手动选过、而那一份还在 ⇒ 不动（产物刷新 = 又多了一版，
  // 不该把人正在看的旧版本换掉）。其余情况（首次 / 换片段 / 选中的被删了）都重挑默认项。
  if (keep && pickedByUser && pickedForDir === dir.value) return
  previewFailed.value = false
  if (!list.length) { activeArtifactName.value = ''; return }
  const latestVideo = [...list].reverse().find((f) => f.kind === 'video')
  const cover = list.find((f) => f.name === clipEntry.value?.cover_file)
  const pick = list.find((f) => f.name === renderedFile.value) || latestVideo || cover || list[list.length - 1]
  activeArtifactName.value = pick.name
  pickedByUser = false
  pickedForDir = null
}, { immediate: true })

// 选中行滚进列表视口。⚠️ **必须等 DOM 真的在**：`loading` 期间是骨架屏、`!ready` 是占位卡，
// 那两种状态下整张产物卡都没渲染（`artFilesEl` 是 null）—— 而默认项在数据到达时就选好了，
// 只在"选中那一刻"滚会**永远滚不到**（实测：5 个版本时最后一行被截在框外）。
// 所以把两个"卡片可能刚挂上"的开关一起看，`flush:'post'` 保证 DOM 已经打完再量。
watch([loading, ready, activeArtifactName], () => revealActiveArtifact(), { flush: 'post' })


// ---- 发布标题（产物卡那一条）：可直接复制、也能改 ----
// 写的是 `output/publish_config.json` 的 `clips[].title`（投稿链路读那份），**不是** `clip.json`
// 的标题 —— 后者是片段身份，改了会让重新检测匹配不上、另开一个目录（见服务端
// `clip_title_put_impl` 的注释）。
// 版式（用户 2026-11-14 给的样稿）—— 一行四个开关 + 两个输入框，第二行是**拼出来的完整标题**（只读）：
//   主播名 [____] ☐开关 ｜ ☐前后 ☐标题 [____]
//   完整    [ （不可改动 · 自动拼接） ]
// · 开关 = 用不用主播名（以 `【名】` 形式出现）
// · 前后 = 勾上主播名放**前**，不勾放**后**
// · 标题 = 标题本身也拼进去（不勾就只剩主播名）
// ---- 主播名（2026-11-22 三级取值：片段覆盖 > 本项目 > 程序默认）--------------------------
// 与后端 `publish_config.json` 的 `clips[].streamer_name` 三态一一对应：
//   null = 跟随本项目；'' = 这条片段明确不用；'名' = 锁定成这个。
const pubName = ref('')            // 片段**覆盖**值（空 = 跟随，不是「没有名字」）
const useName = ref(true)          // 这条片段**用不用**名字（关 ⇒ 落 `''`）
const followName = ref(true)       // 是否跟随本项目（= 覆盖值为 null）
const projectStreamer = ref('')    // 本项目当前生效的名字（服务端 `streamer_name_effective`）
const nameHint = computed(() => (pubName.value.trim() || (followName.value ? projectStreamer.value : '')).trim())
const namePlaceholder = computed(() =>
  followName.value
    ? (projectStreamer.value ? `跟随本项目：${projectStreamer.value}` : '跟随本项目（未设置）')
    : '这条片段自己的主播名（清空 = 跟随本项目）')
const titleBase = ref('')          // 标题本身（可编辑；标题**没有**开关了，永远在）
const savedPublishTitle = ref('')  // 上一次落盘的**完整标题**（判断有没有改动）
const savedTitleCore = ref('')     // 上一次落盘的**纯标题**（落盘的就是它）
let savedStreamer = null           // 上一次落盘的主播名三态（null/''/'名'）
const publishTitleLoaded = ref(false)
const titleClip = ref('')
const titleSaving = ref(false)
const titleSyncing = ref(false)   // 「同步」按钮在一次请求里（防连点）
const titleErr = ref('')
const titleFlash = ref('')
let flashTimer = null

const nameTag = computed(() => (nameHint.value ? '【' + nameHint.value + '】' : ''))
/** 拼出来的**完整标题**：只读、也是「复制」的那一份。
 *  ⚠️ 规则必须与 `yekitrim_core::naming` 逐字一致：**名字永远在末尾**、空名不拼。
 *  真正落盘的是**纯标题**（`titleBase`），名字由服务端在读取/投稿时合成。 */
const finalTitle = computed(() => {
  const tag = useName.value ? nameTag.value : ''
  const body = titleBase.value.trim()
  if (!tag) return body
  return body + tag
})

/** 种子：服务端带回来的「投稿用的那句」优先（`publish_title`，来自 publish_config），
 *  没有才回落到 `clip.json` 的标题。切片段/任务后刷新都走这里。
 *  拆回三个开关 + 基名：开头/结尾的 `【名】` ⇒ 开关 + 前后，剩下的进「标题」框。
 *  ⚠️ **同一片段 + 有没保存的编辑时不许覆盖**：任务结束的静默刷新也会走到这里，
 *  正在打字的人会被冲掉半句（`@change` 才保存，输入中还没发请求）。换片段照常重置。 */
function seedPublishTitle(entry) {
  const name = String(entry?.name || '')
  const dirty = publishTitleLoaded.value && name === titleClip.value
    && finalTitle.value.trim() !== savedPublishTitle.value
  if (dirty) return
  titleClip.value = name
  savedPublishTitle.value = String(entry?.publish_title || '').trim()
  publishTitleLoaded.value = !!entry
  titleErr.value = ''
  // 服务端已经把三态算好了（`yekitrim_core::naming::resolve_streamer`）：
  //   `publish_title_core` = 纯标题（编辑框那份）；`streamer_name` = 覆盖（null = 跟随）；
  //   `streamer_name_effective` = 这一条实际生效的名字。
  titleBase.value = String(entry?.publish_title_core ?? entry?.meta?.title ?? '').trim()
  savedTitleCore.value = titleBase.value
  const override = entry?.streamer_name
  savedStreamer = override === undefined ? null : override
  followName.value = override === null || override === undefined
  pubName.value = followName.value ? '' : String(override)
  useName.value = !(override === '' ) && String(entry?.streamer_name_effective || '').trim() !== ''
  if (followName.value) projectStreamer.value = String(entry?.streamer_name_effective || '').trim()
}


/**
 * 「写回本项目」= 把当前主播名设成**整个项目的默认**（`[detection].vtuber_name`）。
 *
 * 只改项目那一份：跟随项目的片段会一起变；已经锁定过的片段**不受影响**（这就是
 * 「不覆盖」—— 与后端 `naming::resolve_streamer` 同一条语义）。
 * 改完把本条恢复成「跟随」，让用户立刻看到效果。
 */
async function saveNameToProject() {
  const v = nameHint.value
  if (!v) return
  try {
    await projectData.patchConfig(pid.value, { detection: { vtuber_name: v } })
    projectStreamer.value = v
    followName.value = true
    pubName.value = ''
    await savePublishTitle()
    flashTitle('已写回本项目')
  } catch (e) {
    titleErr.value = '写回本项目失败：' + (e?.message || String(e))
  }
}

/** 点「主播名」三个字 = 这条片段**用不用**名字（关 = 落 `streamer_name: ""`，锁定为不用）。 */
function toggleName() {
  useName.value = !useName.value
  savePublishTitle()
}
function flashTitle(msg) {
  titleFlash.value = msg
  if (flashTimer) clearTimeout(flashTimer)
  flashTimer = setTimeout(() => { titleFlash.value = '' }, 1600)
}

/** 保存（`@change` = 失焦 / 回车，不每敲一键发一次）。空串 = 清掉标题。 */
async function savePublishTitle() {
  if (!publishTitleLoaded.value || !clipName.value) return
  // **落盘的是纯标题**（名字不进切片产物）；主播名单独按三态发过去。
  const core = titleBase.value.trim()
  const streamer = !useName.value
    ? ''
    : (followName.value || !pubName.value.trim() ? null : pubName.value.trim())
  const composed = (useName.value ? (core + nameTag.value) : core).trim()
  if (core === savedTitleCore.value && streamer === savedStreamer) return
  titleSaving.value = true
  titleErr.value = ''
  try {
    await projectData.setClipTitle(pid.value, clipName.value, core, streamer)
    savedTitleCore.value = core
    savedStreamer = streamer
    savedPublishTitle.value = composed
    // 本地这份切片列表也跟上：切走再切回来不必等接口
    const row = clips.value.find((c) => c.name === clipName.value)
    if (row) {
      row.publish_title = composed
      row.publish_title_core = core
      row.streamer_name = streamer
      row.streamer_name_effective = nameHint.value
    }
    if (streamer === null && nameHint.value) projectStreamer.value = nameHint.value
    flashTitle('已保存')
  } catch (e) {
    titleErr.value = '保存失败：' + ((e && e.message) || e)
  } finally {
    titleSaving.value = false
  }
}

/**
 * **同步封面标题**（用户口径 2026-11-28）：LLM 生成标题只在封面设计器里（`[cover] title_lines`），
 * 发布标题在产物卡这边只能手打 —— 这个按钮把封面那几行拼成一行填进来，再走与手输同一条保存链。
 *
 * ⚠️ **现取一次工程配置**，不读内存里的 `cfg`：封面设计器的 `@changed` 只刷新切片列表条目
 * （`refreshClipEntry`），`cfg` 不会跟着更新 ⇒ 拿它同步会填进**上一版**标题。
 * ⚠️ 多行是**排版断行**、不是语义分段：中文直接相接，两侧都是拉丁字母/数字时才补一个空格
 * （否则 `Hello` + `World` 粘成 `HelloWorld`）。
 * ⚠️ 封面没有标题时**只提示、不写空串** —— 那等于把用户手打的发布标题清掉。
 */
async function syncTitleFromCover() {
  if (titleSyncing.value) return
  if (!publishTitleLoaded.value || !clipName.value) {
    flashTitle('标题还没加载完，稍后再试')
    return
  }
  titleSyncing.value = true
  titleErr.value = ''
  try {
    const c = await fetchProject(pid.value, dir.value)
    const lines = (c?.cover?.title_lines || [])
      .map((s) => String(s ?? '').trim())
      .filter(Boolean)
    if (!lines.length) {
      flashTitle('封面还没有标题 —— 先在封面设计器里生成或填写')
      return
    }
    titleBase.value = lines.reduce((acc, line) => {
      if (!acc) return line
      const gap = /[A-Za-z0-9]$/.test(acc) && /^[A-Za-z0-9]/.test(line) ? ' ' : ''
      return acc + gap + line
    }, '')
    await savePublishTitle() // 内容与已落盘那份相同时它会直接返回（不算失败）
    if (!titleErr.value) flashTitle('已同步封面标题')
  } catch (e) {
    titleErr.value = '同步失败：' + ((e && e.message) || e)
  } finally {
    titleSyncing.value = false
  }
}

/** 复制标题。
 *  ⚠️ `navigator.clipboard` **只在安全上下文**（https / localhost）里存在 —— 内网
 *  `http://<ip>:26320` 下它是 undefined，所以必须留 execCommand 那条兜底。 */
/** 选一段文本用 `execCommand('copy')` —— 剪贴板 API 不可用 / 被拒时的兜底。 */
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

async function copyPublishTitle() {
  const t = finalTitle.value.trim()
  if (!t) return
  // ⚠️ **只判 `navigator.clipboard` 在不在不够**：它在安全上下文里存在，但可能 **reject**
  //（页面没聚焦 / 权限被拒 / 部分浏览器策略）。那时必须退到 execCommand ——
  // 否则用户点「复制」什么都没发生，只觉得按钮坏了。
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(t)
      flashTitle('已复制')
      return
    } catch { /* 落到下面的兜底，别在这里就报错 */ }
  }
  try {
    if (!copyViaSelection(t)) throw new Error('浏览器拒绝了复制命令')
    flashTitle('已复制')
  } catch (e) {
    toast('复制失败，请手动选中文本复制：' + ((e && e.message) || e), 'err')
  }
}

/** 主播名：**合并后**的 `[detection].vtuber_name`（本工程写了就用本工程的）只作「主播名」框的初值；
 *  拉回来之后把当前片段重拆一次（此时 `finalTitle === saved`，dirty 守卫会放行）。 */
async function loadVtuberName() {
  try {
    const d = await projectData.config(pid.value, '读取工程配置')
    pubName.value = String(d?.config?.detection?.vtuber_name || '').trim()
  } catch {
    pubName.value = ''
  }
  const row = clips.value.find((c) => c.name === clipName.value)
  if (row) seedPublishTitle(row)
}

/** 本地 kind → 人话名字。
 *
 *  ⚠️⚠️ **不许在这里再手写一份映射表**（2026-10-15 修的真实上屏缺陷）。
 *
 *  本函数收的是 `startJob(kind, …)` 传进来的**本地简名**（`llm` / `llm_segment` /
 *  `process` / `init` / `render`），而服务端存的是**带前缀的全名**
 *  （`polish_spawn` 里 `format!("polish_{kind}")`，见 `api/polish.rs`）。
 *  原先这里是一张手写表 `{llm, render, process, init}` —— **`llm_segment` 漏了**，
 *  `|| kind` 就把它**原样吐给用户**：任务栏标题、toast、以及"该片段正在…"全都显示
 *  裸的 `llm_segment`。这正是"一份映射两份实现"的典型漂移（`KIND_ZH` 里那条是对的，
 *  所以任务抽屉正常、只有精修页这一处漏）。
 *
 *  ⇒ 现在**统一去查 `KIND_ZH`**（先查带前缀的全名，再查本地简名），
 *    加一个 kind 只改 `jobs.js` 一处。
 *  ⚠️ 认不出时**不要**退回裸 kind：`kindText` 会给「精修 · xxx」这类兜底，
 *    至少是中文。真认不出才落到 `'任务'`。 */
function jobLabel(kind) {
  if (!kind) return '任务'
  return KIND_ZH[kind] || KIND_ZH['polish_' + kind] || kindText(kind)
}

function onPreviewTime(t) {
  currentTime.value = Number(t) || 0
}
/** 预览是不是在播（时间轴的跟随只看这个：拖动/跳转不跟，用户要求） */
const previewPlaying = ref(false)
function onPreviewPlaying(v) {
  previewPlaying.value = !!v
}
function seekTo(t) {
  // 字幕行点击传的是字幕对象；时间轴/进度条传的是数字秒
  const raw = (t && typeof t === 'object') ? (t.start ?? t.end) : t
  const n = Number(raw)
  currentTime.value = Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
  previewRef.value?.seekTo(currentTime.value)
}
function togglePreviewPlay() {
  previewRef.value?.togglePlay()
}

/**
 * 加载当前片段。
 *
 * `silent`（任务完成后的刷新）= 不闪骨架屏、不卸载编辑器、不丢滚动位置，失败时保留旧数据；
 * 首次进入 / 切换片段仍走显式 loading（那本来就该换内容）。
 * 非 silent 时 `loading` 会把整个编辑器换成骨架屏（`v-if="loading"`），
 * 编辑器一旦被卸载，预览视频与滚动位置都会重置——看起来就像浏览器刷新了。
 */
let loadInflight = null
let loadQueued = null

/**
 * 「磁盘上那份配置」—— Dhampir 热重载只认它（见 `PolishPreview` 的 `persistedConfig`）。
 *
 * 与 `cfg` 的**唯一区别**是它保证已落盘。两条更新时机：
 *   ① 时间轴/面板真的把改动 PUT 上去了（`onEditSaved`，由 TimelineEditor 的 `@saved` 来）；
 *   ② 任务跑完 `load({silent:true})` 从盘上读回新配置（下面 `doLoad` 里同步）。
 * 拖动过程中的 `onTimelinePreview` **不碰它** —— 那时磁盘上还是旧内容，
 * 拿它去触发重载只会让画面闪回改动前的样子。
 */
const persistedCfg = ref(null)

/**
 * 「磁盘上那份**字幕**」——与 `persistedCfg` 同一个道理，但要单独有一个，因为
 * **字幕根本不在 `polish.toml` 里**（它住 `data/subtitles.json`）：只改字幕时
 * `persistedCfg` 的内容指纹**一个字节都不变**，Dhampir 热重载的判据于是认为"什么都没变"、
 * 直接 `return` —— 用户看到的就是「改完字幕预览不刷新」。
 *
 * 两条更新时机与 `persistedCfg` 一致：① 编辑器落盘完成（`onEditSaved`）；
 * ② 任务跑完从盘上读回（下面 `doLoad` 里同步）。拖动中的 `onTimelinePreview` 不碰它。
 * 存的是**深拷贝**：镜像数组会被编辑器就地改，直接存引用等于"没落盘的内容也进了指纹"。
 */
const persistedSubs = ref(null)

/** 单飞：并发调用合并成一次；完成后如果期间又有人请求，再按最后一次参数补跑一次。 */
function load(opts = {}) {
  if (loadInflight) {
    loadQueued = opts
    return loadInflight
  }
  loadInflight = doLoad(opts).finally(() => {
    loadInflight = null
    if (loadQueued) {
      const next = loadQueued
      loadQueued = null
      load(next)
    }
  })
  return loadInflight
}

async function doLoad(opts = {}) {
  const silent = !!(opts && opts.silent)
  // loading 只在这里拨一次（loadClips 不再自己开关），避免中间出现 editor↔骨架屏 的抖动
  if (!silent) loading.value = true
  try {
    await loadClips()
    if (!clips.value.length) {
      dir.value = ''
      loadedClip.value = ''
      ready.value = false
      cfg.value = null
      // 没有片段可开时，上一个片段的配置读取错误与这里无关 —— 别让错误卡顶掉"去切片"空态
      cfgError.value = ''
      return
    }
    // 无 :clip → 先回**上次操作过的**片段；没有记录（或已失效）→ 自动打开**第一个还没导出**
    // 的片段（P1：省掉"先进列表再挑一个"的一次点击）。
    // ⚠️ `?list=1` 是页头「列表」按钮回来的：**整段自动选片都跳过**（含"上次片段"那一档 ——
    //    否则刚从编辑器点「列表」，last clip 立刻又把编辑器打开，列表卡永远进不去）。
    let wanted = clipName.value
    const listMode = route.query.list === '1'
    if (!wanted && !listMode) {
      let last = null
      try { last = localStorage.getItem(LAST_CLIP_KEY.value) } catch {}
      if (last && clips.value.some((c) => c.name === last)) wanted = last
      if (!wanted) {
        const firstUnexported = clips.value.find((c) => !isExported(c))
        if (firstUnexported) wanted = firstUnexported.name
      }
    }
    const entry = wanted ? clips.value.find((c) => c.name === wanted) : null
    if (!entry) {
      if (clipName.value) toast(`片段 ${clipName.value} 不存在，请从列表重新选择`, 'err')
      dir.value = ''
      loadedClip.value = ''
      ready.value = false
      cfg.value = null
      // 列表模式下没有"当前片段"，上一个片段的读失败错误不许顶掉列表卡
      cfgError.value = ''
      return
    }
    dir.value = entry.dir || clipDirOf(wanted)
    loadedClip.value = wanted
    // 发布标题跟着片段走（`entry` 里带着服务端从 publish_config 取回的 `publish_title`）
    seedPublishTitle(entry)
    if (clipName.value !== wanted) {
      router.replace({ name: 'project-polish-clip', params: { pid: pid.value, clip: wanted } })
    }
    try {
      cfg.value = await fetchProject(pid.value, dir.value, true)
      // **这就是"磁盘上那份"**：刚从盘上读回来的，天然已落盘 ⇒ Dhampir 热重载的
      // 第二条触发时机（任务跑完 `after: load()`，含 `process` 的校准结果）。
      persistedCfg.value = cfg.value
      title.value = cfg.value?.project?.name || cfg.value?.source?.video || '精修编辑器'
      ready.value = true
      cfgError.value = ''
      // 源素材帧率（成片轨 `edlOutStart` 的分母）。**失败不拦页** —— 拿不到就用 30，
      // 但必须**记一条**（静默回落会让成片轨的帧号整体错位，而它不报错）。
      loadSrcFps()
    } catch (e) {
      // 静默刷新失败：保留旧画面但必须报出来，否则用户以为改动已生效
      // 非静默（首次进入/切片段）失败时 `ready=false` 会渲染成**「未初始化精修项目」** ——
      // 那是"读不到"，不是"没初始化"：用户会去点「初始化」把一个已存在的工程重做一遍。
      // 所以记下原因，模板优先显示错误条（见 `cfgError`）。
      cfgError.value = e.message || String(e)
      if (!silent) ready.value = false
      else toast('刷新失败：' + e.message, 'err')
    }
    if (dir.value) {
      // ⚠️ 字幕读失败要分三种形态（views/AGENTS.md「读失败」）：
      //    ① 成功 → 更新数组 + persistedSubs（"磁盘上那份"的判据）；
      //    ② **404 = 这个工程还没转写** → 正常空态，数组与 persistedSubs 都写空；
      //    ③ 其它失败（500/超时）→ **保留旧数组与旧 persistedSubs**、出可见错误条。
      // ③ 若也写空，会让 Dhampir 热重载以为"磁盘字幕就是空" ⇒ 预览里的字幕凭空消失，
      // 而磁盘上那份明明还在（以前就是这个 bug：整段 catch 成空数组）。
      try {
        subs.value = (await fetchSubtitles(pid.value, dir.value, '读取字幕')).segments || []
        subs.value.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0))
        subsError.value = ''
        // 刚从盘上读回来 ⇒ 这份字幕天然已落盘，交给预览当"磁盘版本"
        persistedSubs.value = subs.value.map((s) => ({ ...s }))
      } catch (e) {
        const code = Number(e?.status) || 0
        if (code === 404) {
          subs.value = []
          subsError.value = ''
          persistedSubs.value = []
        } else {
          subsError.value = '字幕读取失败：' + (e?.message || String(e))
        }
      }
      // **弹幕按需取**（2026-11-21，局域网提速）：`data/danmaku.json` 是精修页最大的单个 JSON
      // （几 MB 级），而「弹幕」轨眼睛关着时它**一个像素都不画**（模板/`engine.js` 的 `buildIndex`
      // 按 `lanes` 整类跳过）—— 关着还照拉就是纯浪费。点亮时由 `toggleLane` 补一次。
      //
      // ⚠️ `_lanes` 还没到手时是 `{}` ⇒ 按"开"处理（宁可多拉一次，也别让默认可见的弹幕消失）。
      // ⚠️ 开着时**每次 load 仍要请求**：`process` 会重写它，而它现在有 ETag/304，没变时只花 ~200 B。
      if (lanesOn.value.danmaku !== false) await fetchDanmaku(silent)
      // §5 T5 真卡拉OK：逐字时刻表（`data/karaoke-cues.json`，`process` 落的结论）。
      //
      // ⚠️ 只在工程真的开了 `karaoke` 时才读：没开的工程**一个请求都不发**
      //    （文件本来也不存在；省掉一次必然 404 的往返，也免得日志里刷一条没意义的 debug）。
      // ⚠️ 读失败**只记 debug、不打断** —— 与弹幕同规格：逐字只是增强，
      //    退化成整条字幕（`buildIndex` 那边有守卫）比让整页报错好。
      if (cfg.value?.elements?.karaoke === true) {
        try {
          const r = await fetch(clipMediaUrl(pid.value, dir.value, 'data/karaoke-cues.json'))
          karaokeCues.value = r.ok ? ((await r.json())?.cues || []) : []
        } catch (e) {
          addClient('debug', `读取卡拉OK结论失败（退化成整条字幕）：${e.message}`, 'polish')
          karaokeCues.value = []
        }
      } else {
        karaokeCues.value = []
      }
    }
    await refreshClipEntry()
  } finally {
    if (!silent) loading.value = false
  }
}

function thumbSrc(c) {
  const rank = String(c.name || '').replace('clip-', '')
  return projectData.thumbUrl(pid.value, rank)
}

function clipDirOf(name) {
  const hit = clips.value.find((c) => c.name === name)
  return hit?.dir || name
}

/**
 * 片段排序键：优先 `clip.json` 的 `rank`（新片段目录名是标题 slug，不能再解析 `clip-NN`），
 * 旧数据没有 rank 时才回退解析 `clip-NN`，都没有就排到最后。
 */
function rankOfClip(c) {
  const rank = Number(c?.meta?.rank)
  if (Number.isFinite(rank) && rank > 0) return rank
  const name = String(c?.name || '')
  if (!name.startsWith('clip-')) return Number.MAX_SAFE_INTEGER
  const n = Number(name.slice('clip-'.length))
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER
}

/** 片段列表 + 每片段的精修状态。loading 由调用方（load / 任务回调）自行管理，这里不动。 */
async function loadClips() {
  // ⚠️ 以前这里 `apiOr(…, [])` + `catch { clips = [] }`：读失败退化成空数组，界面上就是
  // "还没有可精修的切片" —— 和"真的一个切片都没有"长得一模一样，用户会以为切片没了。
  // 现在失败**保留上一次的列表**（别清空）+ 置错误条，空态卡也靠 clipsError 排除掉这种假空。
  try {
    if (!pid.value) { clips.value = []; clipsError.value = ''; return }
    const [list, polish] = await Promise.all([
      projectData.clips(pid.value, '读取切片列表'),
      projectData.polishMap(pid.value, '读取精修状态')
    ])
    clips.value = (Array.isArray(list) ? list : [])
      .filter((c) => c.video_exists)
      .sort((a, b) => rankOfClip(a) - rankOfClip(b))
    const m = {}
    ;(polish || []).forEach((p) => { m[String(p.dir || '').replace(/\\/g, '/').toLowerCase()] = p })
    polishByDir.value = m
    clipsError.value = ''
  } catch (e) {
    clipsError.value = e.message || String(e)
  }
}

/** 这份片段**是否已经导出** —— 出过成片或出过封面都算。
 *  与切片页二级筛选/卡片 chip **同一套判据**（`rendered || cover`），也是本页"自动选第一个
 *  未导出片段"的依据（见 `doLoad`）：别写成"进没进过精修"——剪切收尾就会 init，那个判据恒真。 */
function isExported(c) {
  const key = String(c?.dir || '').replace(/\\/g, '/').toLowerCase()
  const p = polishByDir.value[key] || null
  return !!(p?.rendered || p?.cover)
}

/** 片段列表行：`N · 标题` + 状态 chip（**只在有话可说时才有 chip**）。
 *  ⚠ 与切片页卡片上那枚 chip 同一套判据/用词（`isExported` = 出过片**或**出过封面）：
 *  **别在这里叫「已精修」**，也**别再挂「精修中」** —— 剪切收尾服务端就把工程建好了
 *  （`polish init`），于是每个片段一生下来都是"polish_ready 且没导出" ⇒ 那枚 chip **恒亮**、
 *  零信息量（用户 2026-10-30 报「三个片段都挂着精修中，误导」）。
 *  ⇒ 只有两种真的需要说：**已导出**（有产物）与**未初始化**（老片段要补一次 init）。 */
function clipRow(c) {
  const dir = String(c.dir || '').replace(/\\/g, '/').toLowerCase()
  const p = polishByDir.value[dir] || null
  const initialized = !!p?.polish_ready
  const exported = isExported(c)
  const state = exported ? '已导出' : (initialized ? '' : '未初始化')
  // **多段片段**的段数（`clip.json` 的 `ranges`）：卡片上打「N 段」标记（>1 才算）
  const segs = Array.isArray(c.meta?.ranges) ? c.meta.ranges.length : 0
  return {
    name: c.name,
    title: c.meta?.title || c.name,
    state,
    chip: state === '已导出' ? 'g' : 'n',
    segments: segs > 1 ? segs : 0,
    // 各段源区间（按时间）：卡片上的悬停 title 用 `rangesHint` 一次列全（>1 段才有）
    ranges: segs > 1 ? c.meta.ranges : [],
    initialized
  }
}

async function initClip(c) {
  // 绝对目录（服务端 scope 守卫校验归属），不要自己算相对前缀
  startJob('init', () => initPolish(pid.value, c.dir), { after: loadClips })
  toast('正在初始化 ' + c.name)
}

const fragRows = computed(() => clips.value.map((c) => ({ name: c.name, thumb: thumbSrc(c), ...clipRow(c) })))

/** 当前片段在列表里的位置（页头「上一个 / 下一个」用）。不在列表里时 i = -1，切换器整块不渲染。 */
const clipPos = computed(() => {
  const names = clips.value.map((c) => c.name)
  const i = names.indexOf(clipName.value)
  return {
    i,
    total: names.length,
    prev: i > 0 ? names[i - 1] : '',
    next: i >= 0 && i < names.length - 1 ? names[i + 1] : ''
  }
})

// ---- 右侧浮动锚点栏（视频编辑 / 封面设计 / 产出）----
/** 三段的 id 与图标：id 直接写在模板的目标卡片上（`scroll-margin-top` 让吸顶面包屑不盖住标题）。 */
const anchors = [
  { id: 'sec-video', label: '视频编辑', icon: 'video' },
  { id: 'sec-cover', label: '封面设计', icon: 'image' },
  { id: 'sec-artifact', label: '产出', icon: 'folder' }
]
const activeAnchor = ref('sec-video')
/** 点了就滚过去（`.main` 是滚动容器，`scrollIntoView` 会沿着滚动链一起滚）。 */
function jumpTo(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
/** 滚动时点亮当前所在的那一段：顶边越过「吸顶栏 + 一点余量」的最后一段就是当前段。
 *  ⚠️ 已滚到底要直接点亮**最后一段** —— 最后一块（产物）顶到视口顶部时页面早就见底了，
 *  按上面的判据它永远点不亮（实测：点「产出」滚到底，亮的是「封面设计」）。 */
function syncActiveAnchor() {
  const sc = anchorScroller
  if (sc && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4) {
    activeAnchor.value = anchors[anchors.length - 1].id
    return
  }
  let best = anchors[0].id
  for (const a of anchors) {
    const el = document.getElementById(a.id)
    if (el && el.getBoundingClientRect().top <= 140) best = a.id
  }
  activeAnchor.value = best
}
let anchorScroller = null
onMounted(() => {
  anchorScroller = document.querySelector('.main')
  anchorScroller?.addEventListener('scroll', syncActiveAnchor, { passive: true })
  syncActiveAnchor()
})
// 首屏 / 换片段后内容高度会变：还没渲染完时 scrollHeight ≈ clientHeight，会被误判成「已滚到底」
// 而那时最后一个锚点会一直亮着（实测：刚进页面点亮的不是「视频编辑」）。
watch([loading, ready, () => dir.value], () => nextTick(syncActiveAnchor))
onUnmounted(() => {
  anchorScroller?.removeEventListener('scroll', syncActiveAnchor)
  anchorScroller = null
})

function initClipByName(name) {
  const c = clips.value.find((x) => x.name === name)
  if (c) initClip(c)
}

function gotoClip(name) {
  router.push({ name: 'project-polish-clip', params: { pid: pid.value, clip: name } })
}

// ---- 时间轴编辑 → 预览 → 落盘 → 后处理 ----

/**
 * 本地改动**立刻**镜像进预览的输入（cfg.segments / subs / cfg.mute_ranges），
 * **不 bump previewKey、不重挂载** —— 视频保持播放位置，拖动时画面当场就变。
 */
/** 时间轴/面板「落盘完成」：把当前镜像当成磁盘版本交给预览。 */
function onEditSaved() {
  persistedCfg.value = cfg.value
  // 字幕走的是另一个文件（`data/subtitles.json`），所以要单独递一份 —— 不然
  // "只改字幕"这种编辑在指纹里看不出来（见 `persistedSubs` 的说明）。
  // 深拷贝：`subs` 是编辑器手里的镜像，不拷贝的话下一次未落盘的拖动会把它改掉。
  persistedSubs.value = subs.value.map((s) => ({ ...s }))
}

function onTimelinePreview(patch) {
  if (patch.segments && cfg.value) cfg.value = { ...cfg.value, segments: patch.segments }
  if (patch.subtitles) subs.value = patch.subtitles
  if (patch.mute_ranges && cfg.value) cfg.value = { ...cfg.value, mute_ranges: patch.mute_ranges }
  // 成片时间线（EDL）—— 与上面三条同一条链：**本地镜像、不落盘**。
  // 落盘由编辑器自己 debounce PUT 完成（`polish_project_put_locked` 的 `edl` 白名单支）。
  if (patch.edl && cfg.value) cfg.value = { ...cfg.value, edl: patch.edl }
}

let processTimer = null
let processPendingDir = ''
let processPendingReason = ''
/** 页面已卸载（离开精修页）：之后发起的后处理只发任务，不再往这个组件上挂轮询/刷新 */
let pageGone = false

/**
 * 时间轴「编辑完成」：跑一次后处理（贴纸落点 / 运镜锚点坐标 / 画中画守卫都是它算出来的）。
 *
 * **编辑过程中一律不跑** —— 编辑器只在"一次操作真的做完"时发 `done`（面板控件确定 /
 * 取消选中 / 切片段 / 离开页面）。以前是"落盘成功后 1.2s 自动跑"，于是你刚点「＋」加完贴纸、
 * 还在面板里填 keyword 的时候它就插进来了：半成品被当成成品处理，数量抽稀把新贴纸删掉，
 * 用户看到的是"我自己加的东西过两秒就没了"。
 */
function onEditDone(payload) {
  const target = (payload && payload.dir) || dir.value
  if (!target) return
  processPendingDir = target
  processPendingReason = (payload && payload.reason) || ''
  if (processTimer) clearTimeout(processTimer)
  // 合并防抖：连续几次"完成"（改一个字段 → 取消选中 → 又点回去）只跑一次
  processTimer = setTimeout(() => {
    processTimer = null
    const t = processPendingDir
    const why = processPendingReason
    processPendingDir = ''
    processPendingReason = ''
    runProcessFor(t, why)
  }, 1500)
}

/**
 * 给某个目录跑一次后处理。
 * `target` 已经**不是当前片段**（切走了 / 离开了页面）时：只把任务发出去，不占用当前页面的
 * 任务状态、也不刷新当前页面 —— 服务端按目录排队，跑完就完了（页面都卸载了，再挂轮询只会漏）。
 */
async function runProcessFor(target, reason) {
  if (!target) return
  if (pageGone || target !== dir.value) {
    addClient('debug', `编辑完成（${reason || ''}）：为上一个片段补跑一次后处理`, 'polish')
    runProcess(pid.value, target).catch((e) => addClient('warn', '补跑后处理失败：' + e.message, 'polish'))
    return
  }
  // 本片段忙（自己的任务、或别处发起/排队的任务）：不塞队列，只记 pending，
  // 等作用域空下来自动补跑一次（改动都在 polish.toml 里，那次 process 一并算进去）。
  if (scopeBusy.value) {
    // 兜底：本地可能停在"运行中"而服务端早就跑完了（订阅恰好错过终态）。
    // 直接问一次服务端；真结束了就放行，别让自动后处理从此静默失效。
    const done = await jobActuallyDone()
    if (!done || scopeBusy.value) {
      markPendingProcess(`编辑完成时该片段正忙（${reason || ''}）`)
      return
    }
  }
  startJob('process', () => runProcess(pid.value, target), {
    silent: true,
    keepPreview: true,
    after: async () => {
      if (pageGone) return
      await load({ silent: true })
      // 后处理会改写事件（贴纸吸附/落点、锚点解析、画中画守卫）——把结果同步回编辑器
      await timelineRef.value?.reload?.()
    }
  })
}

/** 本地以为在跑，去服务端核实一下；已完成则把本地任务状态收敛掉并返回 true。 */
async function jobActuallyDone() {
  if (!job.id) return true
  try {
    const j = await jobsApi.detail(job.id)
    if (['succeeded', 'failed', 'cancelled'].includes(j.status)) {
      job.status = j.status
      closeJobWatcher()
      stopJobTimer()
      return true
    }
    return false
  } catch {
    return false // 问不到就按"忙"处理，宁可跳过
  }
}

/**
 * 关掉当前任务的订阅。
 * ⚠️ `watchJob()` 返回的是 `{ close() }` **对象**，不是函数 ——
 * 当函数调会抛 `jobClose is not a function`（压缩后就是「ve is not a function」），
 * 而且 `startJob` 里那处就在 `jobClose = watchJob(...)` 上一行：抛错后新任务永远订阅不上，
 * 界面从此停在「运行中」（自动后处理也会被 jobRunning 挡掉）。别再写回 `jobClose?.()`。
 */
function closeJobWatcher() {
  if (!jobClose) return
  jobClose.close()
  jobClose = null
}

/**
 * 待补跑的后处理：本片段忙的时候不往队列里塞 process（一次编辑风暴会塞进十几条），
 * 只记一个标记，等它空下来自动跑一次 —— 那次 process 会读磁盘上最新的 polish.toml，
 * 期间所有改动一并生效。
 *
 * 存的是 **dir**（不是片段名）：切走之后欠的那次仍要跑到**原来那个片段**上。
 */
const pendingProcess = ref('')

function markPendingProcess(reason) {
  pendingProcess.value = dir.value
  addClient('debug', `后处理推迟到本片段空闲后自动补跑（${reason}）`, 'polish')
}

/** 片段空闲时补跑一次被推迟的后处理（silent：不重挂预览、不丢播放位置） */
function flushPendingProcess() {
  const target = pendingProcess.value
  if (!target) return
  if (target === dir.value && (scopeBusy.value || !ready.value)) return
  pendingProcess.value = ''
  runProcessFor(target, '空闲补跑')
}

// 作用域一空下来就补跑（job 列表由 /api/stream + 3 秒轮询刷新）
watch(scopeBusy, (v) => { if (!v) flushPendingProcess() })

/** 「重新后处理」按钮 */
function runProcessJob() {
  if (scopeBusy.value) { toast('该片段正在' + scopeBusyText.value + '，请稍候', 'err'); return }
  startJob('process', () => runProcess(pid.value, dir.value), {
    // keepPreview：只重算派生数据（贴纸落点/锚点坐标），预览不重挂载、播放位置不丢
    keepPreview: true,
    after: async () => { await load({ silent: true }); await timelineRef.value?.reload?.() }
  })
}

/**
 * 时间轴自己的「重试」成功了：它读的就是页面那条 `/api/polish/project`，所以页面上那条
 * 「显示的是上一次的数据」此刻已经过期 —— 不清掉它就成了"界面在说谎"（明明好了还挂着报错）。
 * 用 silent 重拉一次，不卸载编辑器。
 */
function onTimelineRetried() {
  if (cfgError.value) load({ silent: true })
}

async function refreshClipEntry(force = false) {
  // 产物刚重出过 ⇒ 预览失败态作废（文件换了一版，"上一份读不出来"不该继续挂着）
  previewFailed.value = false
  const norm = (p) => String(p || '').replace(/\\/g, '/').toLowerCase()
  const key = norm(dir.value)
  // `loadClips()` 刚拉过整张 polish 表；正常情况下直接用缓存，只有封面保存等确实需要
  // 刷新产物状态时才 force 重拉，避免每次 load 都多打一次 `/api/project-data/polish`。
  if (!force && polishByDir.value[key]) {
    clipEntry.value = polishByDir.value[key]
    return
  }
  // ⚠️ 读失败**不许伪装成"没渲染过"**：回退成 null 会让产物栏显示「未渲染 / 无封面」，
  // 而磁盘上那两个文件都在（用户会以为产物被删了）。失败保留上一次那份 + 留痕。
  try {
    const list = pid.value ? await api(projectData.paths.polishMap(pid.value), { label: '刷新片段状态' }) : []
    clipEntry.value = (list || []).find((p) => norm(p.dir) === key) || null
  } catch (e) {
    addClient('warn', '片段产物状态刷新失败（保留上一次的显示）：' + e.message, 'polish')
  }
}

// ---- 任务驱动 ----

function startJobTimer() {
  stopJobTimer()
  jobStartMs.value = Date.now()
  jobElapsed.value = 0
  jobTimer = setInterval(() => {
    if (!jobRunning.value) return
    jobElapsed.value = Math.floor((Date.now() - jobStartMs.value) / 1000)
  }, 1000)
}

function stopJobTimer() {
  if (jobTimer) {
    clearInterval(jobTimer)
    jobTimer = null
  }
  if (jobStartMs.value) {
    jobElapsed.value = Math.max(jobElapsed.value, Math.floor((Date.now() - jobStartMs.value) / 1000))
  }
}

async function cancelJob() {
  if (!job.id || !jobRunning.value) return
  canceling.value = true
  try {
    await api('/api/jobs/' + job.id + '/cancel', { method: 'POST' })
    // cancel 接口已同步把任务置为 cancelled；关掉订阅避免后台迟到的完成事件再把它改回成功
    closeJobWatcher()
    job.status = 'cancelled'
    stopJobTimer()
    toast('任务已中断')
  } catch (e) {
    toast(e.message, 'err')
  } finally {
    canceling.value = false
  }
}

function startJob(kind, call, { after, silent, keepPreview } = {}) {
  if (scopeBusy.value) { toast('该片段正在' + scopeBusyText.value + '，请稍候', 'err'); return Promise.resolve(false) }
  return call().then((r) => {
    Object.assign(job, { id: r.id, kind, status: r.queued ? 'queued' : 'running', current: 0, total: 0, log: '', error: '' })
    // 服务端作用域冲突或本档名额满时是**排队**而不是报错：告诉用户轮到时自动开始，
    // 具体排在第几位看任务抽屉（档位/名次由服务端给，前端不猜）
    if (r.queued && !silent) toast(QUEUED_HINT)
    startJobTimer()
    // ⚠️ 这里以前写的是 `jobClose?.()`（把 `{close}` 对象当函数调）——它会抛错，
    // 导致下面这行订阅根本不执行、任务永远停在「运行中」。见 closeJobWatcher 的注释。
    closeJobWatcher()
    jobClose = watchJob(r.id, {
      onEvent(e) {
        if (e.type === 'log') job.log = e.message
        else if (e.type === 'progress') { job.current = e.current; job.total = e.total }
        else if (e.type === 'failed') job.error = e.error
      },
      onSummary(s) {
        job.status = s.status
        job.current = s.current
        job.total = s.total
      },
      onDone(s) {
        job.status = s.status
        stopJobTimer()
        // 全局任务列表最多滞后 3 秒：立刻拉一次，作用域门控与侧栏徽标才能马上松开
        reloadJobs()
        if (s.status === 'succeeded') {
          if (!silent) toast(jobLabel(kind) + '完成')
          // ⚠️ **任务完成后绝不重挂预览**（2026-10-05 修「LLM 剪辑后黑屏」）。
          //
          // 底座的 `dhampir_project_attach()` 是**一页只接一次**的语义
          //（`dhampir-wasm/src/timeline_host.rs`：`PROJECT_HOST` 已存在就直接返回
          // `{"already":true}`，**没有 detach 导出**），而 wasm 实例是页面级单例
          //（`mod.default()` 是 wasm-bindgen 的幂等 init）。所以只要 `#dhampir-canvas`
          // 这个**元素被换掉**（`:key` 重挂），新 canvas 就再也没被 attach 过 ——
          // 引擎继续把帧画在**已卸载的旧 canvas** 上，新 canvas 露出自己的 CSS
          // `background:#000` ⇒ **整块黑**，而工具条 fps/帧号照涨、控制台无报错。
          // 刷整页能好，是因为那样才有新的 wasm 实例（`PROJECT_HOST = None`）。
          //
          // 任务跑完要刷新的东西由**就地表驱动**：`after` 里的 `load({silent:true})`
          // 换掉 `persistedCfg` ⇒ `PolishPreview` 就地热重载（`reloadDhampirProject`，
          // 它存在就是为了"改效果/挪事件时间不用刷新页面"）。顺带白拿"播放位置不丢"。
          // 需要重挂的只有"换片段/换工程"这种**媒体真的换了**的场合 —— 那条走路由/`ready`。
          after && after()
        } else if (s.status === 'failed') {
          toast(jobLabel(kind) + '失败：' + (job.error || s.message || '未知错误'), 'err')
          after && after()
        } else if (s.status === 'cancelled') {
          toast(jobLabel(kind) + '已取消')
          after && after()
        }
      }
    })
    return true
  }).catch((e) => { toast(e.message, 'err'); return false })
}

async function initProject() {
  const ok = await confirmDialog('将解析字幕/弹幕并创建 polish.toml', { title: '初始化精修项目？' })
  if (!ok) return
  startJob('init', () => initPolish(pid.value, dir.value), { after: () => { segKey.value++; load({ silent: true }) } })
}

/** 快速模式的「智能剪辑」：全部重做（不接导出）。
 *  ⚠️ 页头那颗专业按钮仍是 `@click="runLlmJob"`（判据 ㉗ 钉着这个字面量）。 */
function runLlmJob() {
  return runLlmAll(false)
}

/** 快速模式的「并导出」：**只有智能剪辑成功**才接着开导出弹窗（失败/取消不继续）。
 *  ⚠️ `startJob` 的 `after` 在成功/失败/取消三种终态都会跑，所以判据必须自己看 `job.status`。 */
function runLlmAndExport() {
  return runLlmAll(true)
}

/**
 * 「智能剪辑」= **全部重做**（用户要求）：清掉断点续传、重新分段、重新生成全部事件。
 */
async function runLlmAll(chainExport) {
  // 「LLM 剪辑」= **全部重做**（用户要求）：清掉断点续传、重新分段、重新生成全部事件。
  // 会覆盖当前的段与事件（含手工加的），所以先确认；失败的段会在时间轴上标琥珀色，
  // 想只补某一段就用分段属性里的「只重做本段事件」。
  const ok = await confirmDialog(
    '将重新分段并重做全部事件：当前的段与事件（含手工添加的贴纸/运镜）都会被替换。\n'
    + '失败的分段会在时间轴上标出来，可以之后单独重做那一段。',
    { title: 'LLM 剪辑（全部重做）？' }
  )
  if (!ok) return
  startJob('llm', () => runLlm(pid.value, dir.value, true), {
    after: async () => {
      segKey.value++
      await load({ silent: true })
      // 只有真的成功才接导出：失败/取消时开弹窗只会让人以为"方案好了、可以出了"
      if (chainExport && job.status === 'succeeded') openRenderModal()
    },
  })
}

/** 只重做某一段的事件（时间轴 → 选中分段 → 属性面板里的按钮）。
 *
 *  ⚠️ **要二次确认**（2026-10-15 补）：它虽比"全部重做"轻，但**照样会覆盖这一段现有的
 *  全部事件**（含用户手工加的贴纸/运镜），而它原先**没有**任何确认 ——
 *  属性面板那颗按钮紧挨着"只重做本段事件"的说明，误点一次就没了。
 *  与 `runLlmJob` 同一条口径：破坏性操作先问。
 *  ⚠️ 文案不要重复按钮的 title（那里已说清"其余分段不动"），这里只讲**会被替换什么**。 */
async function redoSegment(index) {
  if (index === undefined || index === null) return
  const ok = await confirmDialog(
    `将只重做第 ${Number(index) + 1} 段的事件：这一段现有的事件（含手工添加的贴纸/运镜）会被替换。\n`
    + '其余分段、筛选词与高亮词都不动。',
    { title: '只重做本段事件？', danger: true }
  )
  if (!ok) return
  startJob('llm_segment', () => runLlmSegment(pid.value, dir.value, index), {
    after: () => { segKey.value++; load({ silent: true }) }
  })
}

/** 快速模式「生成封面」：封面任务与渲染**解耦**（不重出成片，也不碰预览重挂）。
 *
 *  `after` 里刷新片段产物行（成片/封面链接来自 `/api/project-data/polish`）；
 *  `coverKey++` 是给专业模式的封面设计器用的（快速模式下它没挂载，自增无害）。 */
function generateCover() {
  if (!dir.value) return
  startJob('cover', () => runCover(pid.value, dir.value), {
    after: async () => {
      coverKey.value++
      await refreshClipEntry(true)
    },
  })
}

/** 是否**本机**（本地免登录模式）—— 路由守卫在任何视图挂载之前已经 await 过 `localNoAuth()`，
 *  所以这里同步拿得到（与 `WorkbenchView` 的默认来源同一套口径）。 */
const isLocal = localNoAuthKnown()

/** 打开输出目录：浏览器打不开本地目录，交给**与本机同进程服务端**去弹文件管理器。
 *  ⚠️ 服务端模式下这颗按钮不渲染（端点也 404）—— 这里不做"退化成复制路径"的分支，
 *  留一个"点了没反应"的按钮比没有更糟；打开失败时把路径贴进提示，用户还能手动复制。 */
async function openOutDir() {
  const p = dir.value || ''
  if (!p) return
  try {
    await openPath(p)
  } catch (e) {
    toast('打开目录失败：' + e.message + '（' + p + '）', 'err')
  }
}

function doRender() {
  renderModal.value = false
  // `output_file` 必须是**项目内相对路径**（服务端 jail 校验）；留空则用 polish.toml 里的 project.output
  // ⚠️ 渲染与封面已解耦（2026-10-02）：导出只出成片，不再自动重生成封面 ——
  // 所以这里**不碰 coverKey**（封面设计器/产物图保持用户上一版封面，要更新去点「生成封面」）
  // §9：`versions` 只在 >1 时才由 `runRender` 发出去（1 = 不传 = 老路）。
  startJob('render', () => runRender(pid.value, dir.value, renderOutput.value.trim()), { after: () => { load({ silent: true }) } })
}

// 时间轴的保存与后处理见上面「时间轴编辑 → 预览 → 落盘 → 后处理」（编辑器自己防抖落盘）

// 九宫格布局已由「布局框选」取代：区域矩形一律走 layout[region].top_left/bottom_right

// 添加字幕：开始 = 当前播放时间，结束 = +3s
// ---- 贴纸配置（sticker_source，直存 polish.toml）----
async function loadStickerSources() {
  // 同 loadClips：失败不能退化成"贴纸库为空"（那是个假空态，用户会去查库而不是查服务）
  try {
    stickerSources.value = (await fetchStickerSources(pid.value, dir.value, '读取贴纸来源')).sources || []
    stickerSourcesError.value = ''
  } catch (e) {
    stickerSourcesError.value = e.message || String(e)
  }
}


// ---- 字体库（字幕字体下拉）----
async function loadFonts() {
  try {
    const r = await fetchFonts('读取字体库')
    fonts.value = r.fonts || []
    fontsRoot.value = r.root || ''
    fontFallback.value = r.fallback_stack || ''
    fontEmoji.value = r.emoji_family || ''
    fontsError.value = ''
  } catch (e) {
    // 与贴纸来源同规矩：读不到就是读不到，别伪装成"库是空的"
    fontsError.value = e.message || String(e)
  }
}

/** 换字幕字体：只改 polish.toml 的一个字段，保存后重取配置让预览/时间轴跟着变。
 *  **不重挂载预览**（keepPreview 那套只在任务路径上有）—— cfg 变了 PolishPreview 就地重算。 */
async function onSubtitleFontChange(e) {
  const next = e.target.value
  const prev = subtitleFont.value
  if (next === prev) return
  fontSaving.value = true
  try {
    await saveProjectPatch(pid.value, dir.value, { subtitle_font: next })
    // 先让浏览器认得这个字体（DOM 预览靠它），再刷新配置
    // ⚠️ **注册名必须与 `.cap`/`.dm` 的 `font-family` 同源**（都是 `fontFamilyFor` 换出来的**族名**）：
    //    以前这里注册的是**库 id**，而 CSS 用族名 ⇒ 面名对不上 ⇒ 浏览器静默回退（"换字幕字体没反应"）。
    const faceName = fontFamilyFor(fonts.value, next)
    if (faceName) await ensureFontFace(pid.value, dir.value, faceName, { onDebug: (m) => addClient('debug', m, 'polish') })
    cfg.value = { ...cfg.value, style: { ...(cfg.value?.style || {}), subtitle: { ...(cfg.value?.style?.subtitle || {}), font: next } } }
    await load({ silent: true })
    toast(next ? `字幕字体已改为「${next}」` : '字幕字体已恢复为未指定（用默认文字字体）')
  } catch (err) {
    toast(err.message, 'err')
    // 保存失败要让下拉回到原值（否则界面在撒谎）
    await load({ silent: true })
  } finally {
    fontSaving.value = false
  }
}

// ---- 字幕样式（颜色 / 描边 / 大小 / 位置）----
// 落地全是 `polish.toml` 的 `[style.subtitle]`，**逐片段**生效（每个片段一份 polish.toml）。
// 这些字段**只影响渲染与预览**（process 的贴纸/运镜重算不读它们）⇒ 保存即生效、不用重跑任务。
//
// ⚠️ **为什么每一项都要"是否设过"的判据**：`size`/`color`/`stroke` 在配置里有 serde 默认值，
//    前端读回来的 72 / #dcbda0 / "12px #403c3b" **分不出**"用户显式写的就是它"与"从没写过"。
//    而 `position_pct` 是 `Option`：**不写 = 走历史那条写死的落点公式**、写了 = 走百分比，
//    两者在成片侧**语义不同**（`120/1080 = 11.11% ≠ 12%`）。
//    ⇒ 所以：**只有用户真的改过才发键**，没改一个键都不发 —— 老工程 polish.toml 逐字节不动。
//
// ⚠️ **读失败 ⇒ 暂停写入**（本仓"静默丢改动"的老根因）：`cfg` 读失败时为 null，
//    此时控件显示的会是兜底值、而任何一次写盘都会把磁盘上的样式清成默认。
//    闸门 = `styleWriteBlocked`（照 `TimelineEditor::loadError` 那套）。

/** 样式块的写入门闸：配置还没读到（或读到的是假空态）时**一个键都不许写**。 */
const styleWriteBlocked = computed(() => !!cfgError.value || !cfg.value)
/** 配置读取失败的原因（与 `cfgError` 同源，这里只是给样式块一条自己的可见错误条）。
 *  ⚠️ 不许伪装成正常：读不到就出错误条 + 重试，绝不拿默认值写回磁盘。 */
const styleReadError = computed(() => (styleWriteBlocked.value ? (cfgError.value || '尚未读到配置') : ''))

/** 字幕正文颜色。缺省 = 配置默认（`#dcbda0`），照实显示但**不算"用户设过"**。 */
const subtitleColor = computed(() => cfg.value?.style?.subtitle?.color || '#dcbda0')

/** `stroke` 是**一个字符串装两个值**（格式 `"{宽}px {颜色}"`，默认 `"12px #403c3b"`）。
 *  ⚠️ 拆/拼都要**容错**：手改坏的 toml 不该让整个面板报错，更不该被我们**写坏格式**。
 *  解析不出来 ⇒ 回退到默认（12px / #403c3b）+ `strokeParsed=false`，
 *  此时两个控件**只显示、不许写**（否则一写就把用户原来的怪格式覆盖掉了）。 */
const STROKE_DEFAULT_WIDTH = 12
const STROKE_DEFAULT_COLOR = '#403c3b'
/** `"{宽}px {颜色}"` → `{w, c}`；认不出返回 null（调用方回退默认）。
 *
 *  ⚠️ **颜色统一规整成 6 位**（`toSixHex`）：读盘时若手写的是 `12px #fff`，
 *  转译器那句 `match(/#[0-9a-fA-F]{6}/)` 匹配不到 → **静默用默认色**。
 *  这里展开成 `#ffffff` 后，用户一改宽度/颜色就会把它**写成转译器认得的形式**（顺手修好）。
 *  只读显示时也照实显示展开后的值（与成片一致），不留"看着是白、出片是灰"的错觉。 */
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
/** 当前 stroke 的解析结果；null = 格式认不出（→ 两个控件退化成只读回退显示）。 */
const subtitleStrokeParsed = computed(() => parseStroke(cfg.value?.style?.subtitle?.stroke))
const subtitleStrokeWidth = computed(() =>
  subtitleStrokeParsed.value ? subtitleStrokeParsed.value.w : STROKE_DEFAULT_WIDTH)
const subtitleStrokeColor = computed(() =>
  subtitleStrokeParsed.value ? subtitleStrokeParsed.value.c : STROKE_DEFAULT_COLOR)
/** 两个描边控件可否写：⚠️ 格式认不出 / 从没设过描边时**都不许写** ——
 *  写下去会用一个规整的新串覆盖掉用户原来的（可能是手写的）格式，而且不报错。 */
const strokeEditable = computed(() => !styleWriteBlocked.value && subtitleStrokeParsed.value !== null)
/** 描边那两项的悬停说明（`title`，解释走这里而不是行内文案）。 */
const strokeColorHint = computed(() => {
  if (!cfg.value?.style?.subtitle?.stroke) return '未设置描边（用默认 12px #403c3b）'
  if (!subtitleStrokeParsed.value) return '当前描边格式认不出，只读显示；要改请手改 polish.toml'
  return '字幕描边的颜色。颜色与宽度同存一个键（"{宽}px {颜色}"）'
})
const strokeWidthHint = computed(() => {
  if (!cfg.value?.style?.subtitle?.stroke) return '未设置描边（用默认 12px #403c3b）'
  if (!subtitleStrokeParsed.value) return '当前描边格式认不出，只读显示；要改请手改 polish.toml'
  return '近似值：底座只有描边开/关，成片侧可能不随宽度线性变化；预览侧是精确的'
})

/** 字幕字号（px）。默认 72。 */
const subtitleSize = computed(() => {
  const v = cfg.value?.style?.subtitle?.size
  return typeof v === 'number' && Number.isFinite(v) ? v : 72
})
/** `size` 是否被显式设过（同 color：区分不了就按"没设过"处理，避免凭空写键）。 */
const subtitleSizeSet = computed(() => typeof cfg.value?.style?.subtitle?.size === 'number')

/** 字幕垂直位置（距底百分比，0~50）。默认 12 —— 但**默认值不等于"设过"**：
 *  `position_pct` 缺省是 `null`（走历史公式），要区分开，否则一进页面就把它钉成 12。 */
const subtitlePosSet = computed(() => {
  const v = cfg.value?.style?.subtitle?.position_pct
  return typeof v === 'number' && Number.isFinite(v)
})
const subtitlePosPct = computed(() => (subtitlePosSet.value ? cfg.value.style.subtitle.position_pct : 12))
const positionHint = computed(() =>
  subtitlePosSet.value
    ? '字幕带底边距画布底边的百分比（0 ~ 50）；点「重置位置」可回到未设置'
    : '未设置：走历史落点公式（与 12% 略有差别）。拖动即改为按百分比')

const styleSaving = ref(false)

/** 提交样式 patch：成功后把镜像与 Dhampir 那条腿一起刷新，失败则回读磁盘（界面不许撒谎）。
 *  ⚠️ 写盘走 `PUT /api/polish/project`（服务端 `update_polish_toml` 的逐字段白名单），
 *     不做"开头 load、结尾整份写回"。 */
/** **第二层白描边（白环）开没开**：⚠️ **键缺席 = 开着**（默认 `auto #ffffff`，跟随第一层）。
 *  所以判据是"值非空"，不是"键存在" —— 写成后者会让没写过这个键的工程（绝大多数）
 *  在界面上显示成"关着"，而成片里白边明明在（预览与成片对不上的那种假象）。 */
const outerRingOn = computed(() => String(cfg.value?.style?.subtitle?.outer_stroke ?? 'auto #ffffff').trim() !== '')
/** 白环那一行的悬停说明（行内放不下的都在这儿）：口径 + 当前推导出来的厚度。 */
const outerRingHint = computed(() => {
  const w = subtitleStrokeParsed.value ? subtitleStrokeParsed.value.w : 12
  return outerRingOn.value
    ? `白边（第二层描边）：粗细**跟随第一层** —— 当前第一层 ${w}px ⇒ 白边在外侧再向外 ${(w / 2).toFixed(1)}px。取消勾选即关闭。`
    : '白边已关（outer_stroke = ""）。勾上写 `auto #ffffff`：粗细跟随第一层描边。'
})
/** 开关：勾 = `auto #ffffff`（跟随第一层）· 取消 = **空串**（显式关）。
 *  ⚠️ 空串是**合法值**（服务端那一支不做非空判断），与 `subtitle_stroke` 的"空串拒收"相反。 */
async function onOuterRingToggle(on) {
  const w = subtitleStrokeParsed.value ? subtitleStrokeParsed.value.w : 12
  await saveSubtitleStyle(
    { subtitle_outer_stroke: on ? 'auto #ffffff' : '' },
    on ? `白边已开（跟随第一层 ${w}px 描边）` : '白边已关',
  )
}

async function saveSubtitleStyle(patch, okMsg) {
  if (styleWriteBlocked.value) { toast('配置未读到，已暂停保存', 'err'); return }
  styleSaving.value = true
  try {
    await saveProjectPatch(pid.value, dir.value, patch)
    // 已落盘 ⇒ 同步给 Dhampir 那条腿（它只认磁盘，认的是 persistedConfig）+ 重取配置
    await load({ silent: true })
    persistedCfg.value = cfg.value
    if (okMsg) toast(okMsg)
  } catch (err) {
    toast(err.message, 'err')
    // 保存失败要让控件回到磁盘上的值（否则界面在撒谎）
    await load({ silent: true })
  } finally {
    styleSaving.value = false
  }
}

/** 把任意 hex 规整成 **6 位**（`#rrggbb`）。
 *
 *  ⚠️ **为什么必须补到 6 位**（2026-10 跨层核对发现，实测）：转译器的
 *  `tools/polish-to-dhampir.mjs::parseStroke` **只认 6 位** —— 它那句是
 *  `raw.match(/#[0-9a-fA-F]{6}/)`。而我们若把 `#fff` 原样写进 stroke，
 *  转译器**匹配不到颜色** → 静默回落到**默认色**（`#403c3b` 深灰）：
 *  用户选了白色描边，成片却是深灰、**不报错**。
 *  所以这里统一展开（`#abc` → `#aabbcc`、`#abcd` → 去 alpha 取 RGB），
 *  与 `hexColor()` 的展开口径一致。 */
function toSixHex(c) {
  const s = String(c || '').trim()
  const m = s.match(/^#?([0-9a-fA-F]{3,8})$/)
  if (!m) return null
  let h = m[1]
  if (h.length === 3 || h.length === 4) h = [...h].map((ch) => ch + ch).join('')
  if (h.length === 8) h = h.slice(0, 6) // 带 alpha 的取 RGB（stroke 只有一色，底色统一 alpha=255）
  if (h.length !== 6) return null
  return '#' + h.toLowerCase()
}

/** 把 `{w, c}` 拼回 stroke 那个字符串（格式 `"{宽}px {颜色}"`，与默认值同形）。
 *  ⚠️ 宽度取整 + clamp、颜色一律**规整成 6 位 hex** —— 这是**唯一**的写入口，
 *  别在别处再拼一次（拼歪了就是把用户的描边写坏，而且不报错）。 */
function composeStroke(w, c) {
  const raw = Number(w)
  const width = Number.isFinite(raw) ? Math.max(0, Math.min(24, Math.round(raw))) : STROKE_DEFAULT_WIDTH
  const color = toSixHex(c) || STROKE_DEFAULT_COLOR
  return `${width}px ${color}`
}

/** 字幕颜色。 */
async function onSubtitleColorChange(e) {
  const v = String(e.target.value || '').trim()
  if (!/^#[0-9a-fA-F]{3,8}$/.test(v) || v.toLowerCase() === subtitleColor.value.toLowerCase()) return
  await saveSubtitleStyle({ subtitle_color: v.toLowerCase() }, '字幕颜色已保存')
}

/** 描边颜色：只换 stroke 的**颜色部分**，宽度沿用当前解析值（认不出时不写）。 */
async function onSubtitleStrokeColorChange(e) {
  const cur = subtitleStrokeParsed.value
  if (!cur) { toast('当前描边格式认不出，已拒绝写入', 'err'); return }
  const v = String(e.target.value || '').trim()
  if (!/^#[0-9a-fA-F]{3,8}$/.test(v) || v.toLowerCase() === cur.c.toLowerCase()) return
  await saveSubtitleStyle({ subtitle_stroke: composeStroke(cur.w, v) }, '描边颜色已保存')
}

/** 描边宽度：只换 stroke 的**宽度部分**。⚠️ 成片侧是近似值（底座只有描边开/关）。 */
async function onSubtitleStrokeWidthChange(e) {
  const cur = subtitleStrokeParsed.value
  if (!cur) { toast('当前描边格式认不出，已拒绝写入', 'err'); return }
  const raw = String(e.target.value ?? '').trim()
  const n = Number(raw)
  if (raw === '' || !Number.isFinite(n)) { e.target.value = String(cur.w); return }
  const next = composeStroke(n, cur.c)
  e.target.value = String(Math.max(0, Math.min(24, Math.round(n))))
  if (next === composeStroke(cur.w, cur.c)) return
  await saveSubtitleStyle({ subtitle_stroke: next }, '描边宽度已保存（成片侧为近似）')
}

/** 字幕大小。⚠️ 清空 / 非数字一律还原显示、**不写盘**（否则退格清空的一瞬间就把值变成 8）。 */
async function onSubtitleSizeChange(e) {
  const raw = String(e.target.value ?? '').trim()
  const n = Number(raw)
  if (raw === '' || !Number.isFinite(n)) { e.target.value = String(subtitleSize.value); return }
  const next = Math.min(400, Math.max(8, Math.round(n)))
  e.target.value = String(next)
  if (subtitleSizeSet.value && next === cfg.value.style.subtitle.size) return
  await saveSubtitleStyle({ subtitle_size: next }, `字幕大小已保存（${next}px）`)
}

/** 位置滑杆：拖动只更新内存镜像（预览当场重算），松手才落盘。 */
function onSubtitlePosInput(e) {
  const n = Number(e.target.value)
  if (!Number.isFinite(n)) return
  const v = Math.min(50, Math.max(0, n))
  cfg.value = { ...cfg.value, style: { ...(cfg.value?.style || {}), subtitle: { ...(cfg.value?.style?.subtitle || {}), position_pct: v } } }
}

// ── 运镜强度（§18-C）───────────────────────────────────────────────
//
// 只暴露配置、**不改默认**。默认值就是 `[style.camera]` 里的历史值（中 1.3 / 近 1.5 /
// 画中画 0.55），没写过这个键的工程读出来还是这三个数 ⇒ 存量工程观感零变化（R4）。
//
// ⚠️ **夹取范围与后端 `api/polish.rs` 的 `camera` 分支必须一致**。两边不一致的症状是
// "滑块拖到 3.0、保存后弹回 2.5"（后端夹了、前端没夹）或反过来"前端夹了、后端存了 5.0"。
// 上下限的依据（露边 + 语义）见后端那段注释 —— 这里只镜像，别在别处再写一份。
const ZOOM_FIELDS = [
  { key: 'zoom_closeup', label: '特写', min: 1.0, max: 3.0, title: '特写缩放（camera zoom=特写）。默认 2.0，比近景更近一档' },
  { key: 'zoom_full', label: '全（原画）', min: 1.0, max: 3.0, title: '全：原画不缩放（camera zoom=全）。默认 1.0，是缺省景别' },
  { key: 'zoom_close', label: '近景', min: 1.0, max: 3.0, title: '近景特写缩放（camera zoom=近）。默认 1.5，越大越近' },
  { key: 'zoom_micro', label: '微（句读微推）', min: 1.0, max: 3.0, title: '微：句读级微推用的极轻一档（camera zoom=微）。默认 1.06，1080p 上约 57px' },
  { key: 'zoom_mid', label: '中景', min: 1.0, max: 3.0, title: '中景缩放（camera zoom=中）。默认 1.3' },
  { key: 'zoom_wide', label: '画中画', min: 0.05, max: 1.0, title: '画中画缩放（camera zoom=远），小于 1 时四周留黑边。默认 0.55' },
]
const zoomFields = ZOOM_FIELDS

/** 读当前生效值；没写过这个键就回落到历史默认（与后端同一批数）。 */
const ZOOM_DEFAULTS = { zoom_closeup: 2.0, zoom_full: 1.0, zoom_close: 1.5, zoom_micro: 1.06, zoom_mid: 1.3, zoom_wide: 0.55 }
function zoomValue(key) {
  const v = cfg.value?.style?.camera?.[key]
  if (Number.isFinite(v)) return v
  // ⚠️ **兜底必须返回有限数字**：`ZOOM_FIELDS` 加了新档而这里漏登记时，
  //    返回 `undefined` 会让模板里的 `.toFixed(2)` 抛错 ⇒ **整个精修页挂载失败**
  //    （2026-10-20 新增 `zoom_full` 时就这么崩过一次，被 `check-polish-page-loads` 抓到）。
  const d = ZOOM_DEFAULTS[key]
  return Number.isFinite(d) ? d : 1.0
}

/** 拖动只更新内存镜像（预览当场重算），松手才落盘 —— 与字幕位置滑杆同一套理由。 */
function onZoomInput(key, e) {
  const n = Number(e.target.value)
  if (!Number.isFinite(n)) return
  cfg.value = {
    ...cfg.value,
    style: { ...(cfg.value?.style || {}), camera: { ...(cfg.value?.style?.camera || {}), [key]: n } },
  }
}

/** 松手 → 落盘。三档一起提交（后端那个分支收整块 `camera`）。 */
async function onZoomCommit(key, e) {
  const n = Number(e.target.value)
  if (!Number.isFinite(n)) return
  const f = ZOOM_FIELDS.find((x) => x.key === key)
  const next = Math.min(f.max, Math.max(f.min, Math.round(n * 100) / 100))
  // ⚠️ **五档全带**：后端那个分支收整块 `camera`，少带一档 = 那档被重置回默认。
  //    用 `ZOOM_FIELDS` 派生，别再手写清单（加档时漏过两次：`zoom_full` 崩页、`zoom_closeup` 保存丢值）。
  const camera = Object.fromEntries(ZOOM_FIELDS.map((x) => [x.key, zoomValue(x.key)]))
  camera[key] = next
  if (next === zoomValue(key) && camera[key] === cfg.value?.style?.camera?.[key]) return
  await saveSubtitleStyle({ camera }, `${f.label}强度已保存（${next.toFixed(2)}）`)
}

/** 位置滑杆松手 → 落盘。 */
async function onSubtitlePosChange(e) {
  const n = Number(e.target.value)
  if (!Number.isFinite(n)) return
  const v = Math.min(50, Math.max(0, n))
  if (subtitlePosSet.value && v === cfg.value.style.subtitle.position_pct) return
  await saveSubtitleStyle({ subtitle_position_pct: v }, `字幕位置已保存（距底 ${v}%）`)
}

/** 位置数字框直填：清空 / 非数字还原、不写。 */
async function onSubtitlePosType(e) {
  const raw = String(e.target.value ?? '').trim()
  const n = Number(raw)
  if (raw === '' || !Number.isFinite(n)) { e.target.value = String(subtitlePosPct.value); return }
  const v = Math.min(50, Math.max(0, n))
  e.target.value = String(v)
  if (subtitlePosSet.value && v === cfg.value.style.subtitle.position_pct) return
  await saveSubtitleStyle({ subtitle_position_pct: v }, `字幕位置已保存（距底 ${v}%）`)
}

/** 「重置位置」：**发 `null` = 显式删除该键** ⇒ 回到历史落点公式（与"写 12"语义不同）。 */
async function restoreSubtitlePos() {
  if (!subtitlePosSet.value) return
  await saveSubtitleStyle({ subtitle_position_pct: null }, '字幕位置已恢复为未设置（走历史落点）')
}

/** 「重置大小」：⚠️ 配置里 **区分不了**"显式写了 72"与"从没写过"（serde 默认值就是 72），
 *  所以这里**不能发 72** —— 发出去就是把一个用户可能从没设过的值钉死成显式字段。
 *  诚实做法：提示手动改回，**不假装能精确回退**（比假装能回退更诚实）。 */
function restoreSubtitleSize() {
  toast('字号无法精确回退（72 是默认值，配置区分不了"没写过"与"写了 72"）；请手动改回 72')
}

/** 弹幕时间偏移（精修工程参数，[style.danmaku] offset_secs）。
 *  拖动（input）只更新内存镜像 cfg → DOM/GSAP 预览即时重算（不落盘、不触发 Dhampir 重载）；
 *  松手（change）才落盘 + 更新 persistedCfg 触发 Dhampir 那条腿重拉（贴纸来源那套流程）。 */
function onDanmakuOffsetInput(e) {
  const next = Number(e.target.value)
  if (!Number.isFinite(next) || next === dmOffset.value) return
  cfg.value = { ...cfg.value, style: { ...(cfg.value?.style || {}), danmaku: { ...(cfg.value?.style?.danmaku || {}), offset_secs: next } } }
}

/** 行尾数字框直填：只在 [-10, 10] 上夹、**不吸附滑块步进**（滑块才有栅格）；
 *  清空/非数字还原显示、不写模型（否则退格清空的一瞬间就把值变成 0）。
 *  夹回来的值可能等于原值（填 99 被夹到 10）→ 模型没变、Vue 不会回写 DOM，手动同步一次。 */
function onDanmakuOffsetType(e) {
  const raw = String(e.target.value ?? '').trim()
  const n = Number(raw)
  if (raw === '' || !Number.isFinite(n)) {
    e.target.value = String(dmOffset.value)
    return
  }
  const next = Math.min(10, Math.max(-10, n))
  e.target.value = String(next)
  cfg.value = { ...cfg.value, style: { ...(cfg.value?.style || {}), danmaku: { ...(cfg.value?.style?.danmaku || {}), offset_secs: next } } }
  saveDanmakuOffset(next)
}

/** 落盘 + 触发 Dhampir 腿重载（滑块 change 与直填框共用）。 */
async function saveDanmakuOffset(next) {
  dmOffsetSaving.value = true
  try {
    await saveProjectPatch(pid.value, dir.value, { danmaku_offset_secs: next })
    cfg.value = { ...cfg.value, style: { ...(cfg.value?.style || {}), danmaku: { ...(cfg.value?.style?.danmaku || {}), offset_secs: next } } }
    // 已落盘 ⇒ 同步给 Dhampir 那条腿（它只认磁盘，认的是 persistedConfig）。
    persistedCfg.value = cfg.value
    toast(`弹幕偏移已保存（${next}s）`)
  } catch (err) {
    toast(err.message, 'err')
    // 保存失败要让滑块/数字框回到磁盘上的值（否则界面在撒谎）
    await load({ silent: true })
  } finally {
    dmOffsetSaving.value = false
  }
}

/** 弹幕字体（`[style.danmaku] font`）：与字幕字体同一套取值 —— 写**字体库 id**。
 *  ⚠️ **空串 = 出厂默认文字字体**（`Noto Sans SC`），**不是"跟随字幕"**
 *  （2026-10 用户拍板；旧口径会让弹幕与字幕同字体，而真出片通道从不实现它 ⇒ 预览≠成片）。
 *  ⚠️ 它还决定弹幕的**丈量宽度**（滚动时长按宽度算）：预览 DOM、模板 canvas、转译器 ASS 三处
 *  都必须用同一个族，否则弹幕没滚到边就消失。 */
const danmakuFont = computed(() => cfg.value?.style?.danmaku?.font || '')
/** 与字幕字体共用一个库；首项「默认」= 空串（不写盘 ⇒ 走上面那条出厂默认，老工程零迁移）。 */
const danmakuFontOptions = computed(() => {
  // 底表与字幕下拉同一份（库里全部可用的正文字体），**不是**从 `fontOptions` 二次过滤 ——
  // 后者带着"当前字幕字体"的别名改写，会把那一档从弹幕列表里吞掉。
  const opts = [{ value: '', label: '默认 · Noto Sans SC' }, ...libraryFontOptions.value]
  const cur = danmakuFont.value
  if (!cur || opts.some((o) => o.value === cur)) return opts
  // ⚠️ **库里没有**要看三种名字（id / 族名 / 显示名），见 `fontInLibrary`；
  //    别名命中同样**不能补第二条同标签的选项**（与字幕字体那条同一个 bug）：
  //    库里 id 那条已经在列表里时，只把它的 value 改写成当前写法。
  const hit = findFontInLibrary(fonts.value, cur)
  if (!hit) {
    opts.push({ value: cur, label: `${cur}（不在字体库）` })
    return opts
  }
  const i = opts.findIndex((o) => o.value === hit.id)
  if (i >= 0) opts[i] = { ...opts[i], value: cur }
  else opts.push({ value: cur, label: fontLabelFor(fonts.value, cur) })
  return opts
})
/**
 * **预览（DOM 那条腿）要用的字体必须注册进页面** —— 注册名走 `fontFamilyFor`（库 id → 内部族名），
 * 与 `.cap` / `.dm` 的 `font-family` **同源**。
 *
 * ⚠️ 2026-10-16 补的两处（都属于"注册名与 CSS 用的名字对不上"这一类，症状都是**静默回退系统字体**）：
 *  ① 两个换字体回调里注册的是**库 id**，而 CSS 用的是**族名** ⇒ 手工切字体这条路上照样不生效；
 *  ② **首屏没人注册**：`PolishPreview::ensureProjectFonts` 只在**底座模式**下跑（它读转译产物），
 *     不开底座时库内字体在 DOM 预览里**从来就没装上过**。
 * ⚠️ 幂等：`ensureFontFace` 自己按「名字|dir」缓存，watch 触发多次不会重复取字节。
 */
// ⚠️⚠️ **这两块必须住在这里，不许往文件上面挪**（2026-10-16 一次真事故）：
//    上面那个 `watch(..., { immediate: true })` 会在 **setup 期同步求值**，
//    而 `danmakuFont` 声明在本文件**更靠后**的位置 ⇒ 提前就位就是 **TDZ**：
//    `ReferenceError: Cannot access 'X' before initialization` —— 组件 setup 直接抛，
//    **整个精修页只剩外壳、内容一片空白**（用户报「精修页面还是无法打开」）。
//    ⚠️ computed 里引用后面声明的东西是**安全**的（getter 是懒的），会炸的只有
//    **立即求值**的那些：watch 的依赖数组、顶层 const、`immediate` 回调。
async function registerPreviewFonts() {
  // ⚠️ **emoji 族也要注册**（2026-10-16）：`PolishPreview::capFallback` 会把库里的 emoji 族名
  //    追加在字体栈**末尾**，而此前**没有任何地方为它注册 FontFace** ⇒ 库里那支 emoji 字体
  //    在精修预览里从来用不上（一直靠系统 emoji 兜底）。封面那条链注册了（`CoverDesigner`），
  //    所以这个洞只在精修预览这一侧 —— 与"注册名 ≠ 用的名字"是同一类。
  for (const v of [subtitleFont.value, danmakuFont.value, fontEmoji.value]) {
    const fam = fontFamilyFor(fonts.value, v)
    if (!fam) continue
    await ensureFontFace(pid.value, dir.value, fam, { onDebug: (m) => addClient('debug', m, 'polish') })
  }
}
watch([fonts, subtitleFont, danmakuFont, fontEmoji], () => { registerPreviewFonts() }, { immediate: true })
async function onDanmakuFontChange(e) {
  const next = e.target.value
  if (next === danmakuFont.value) return
  fontSaving.value = true
  try {
    await saveProjectPatch(pid.value, dir.value, { danmaku_font: next })
    // ⚠️ **注册名必须与 `.cap`/`.dm` 的 `font-family` 同源**（都是 `fontFamilyFor` 换出来的**族名**）：
    //    以前这里注册的是**库 id**，而 CSS 用族名 ⇒ 面名对不上 ⇒ 浏览器静默回退（"换弹幕字体没反应"）。
    const faceName = fontFamilyFor(fonts.value, next)
    if (faceName) await ensureFontFace(pid.value, dir.value, faceName, { onDebug: (m) => addClient('debug', m, 'polish') })
    cfg.value = { ...cfg.value, style: { ...(cfg.value?.style || {}), danmaku: { ...(cfg.value?.style?.danmaku || {}), font: next } } }
    // 已落盘 ⇒ 同步给 Dhampir 那条腿（它只认磁盘）
    persistedCfg.value = cfg.value
    await load({ silent: true })
    toast(next ? `弹幕字体已改为「${next}」` : '弹幕字体已恢复为默认（Noto Sans SC）')
  } catch (err) {
    toast(err.message, 'err')
    await load({ silent: true })
  } finally {
    fontSaving.value = false
  }
}

// ⚠️ 「音效」那一段（`sfxCfg` / `sfxBusy` / `patchSfx`）已随那个面板分组一起删除
// （用户 2026-10-06：删除音效的音量设置）。全局默认音量仍在 `polish.toml` 的 `[sfx] volume`，
// 只是界面上不再有那条滑杆 —— 事件自己的 `volume` / `sfx_volume` 优先，这条滑杆本来就改不动它们。

async function onDanmakuOffsetChange(e) {
  // ⚠️ 这里**不能**拿 next 与 dmOffset.value 比较来去重：input 阶段已经把镜像
  // 更新成 next 了，那样比永远相等 ⇒ 永不落盘。change 本身只在值被改动后触发，
  // 偶发的原值 change 就是多一次幂等保存，无害。
  const next = Number(e.target.value)
  if (!Number.isFinite(next)) return
  await saveDanmakuOffset(next)
}

async function patchStickerSource(list) {
  try {
    await saveProjectPatch(pid.value, dir.value, { sticker_source: list })
    cfg.value = { ...cfg.value, sticker_source: list }
    // 已落盘 ⇒ 同步给 Dhampir 那条腿（它只认磁盘）。这里原先**只有** `cfg.value`，
    // 于是"贴纸来源"这类改动永远触不到引擎重载。
    persistedCfg.value = cfg.value
    toast('贴纸配置已保存')
  } catch (e) { toast(e.message, 'err') }
}

function toggleStickerSource(name) {
  if (stickerSource.value.includes(name)) patchStickerSource(stickerSource.value.filter((x) => x !== name))
  else patchStickerSource([...stickerSource.value, name])
}

// ---- 画面构成（[stage]：主画面位置 / 背景）----
// 值存 polish.toml；渲染侧由 Rust `ProjectFile::resolve_stage` 推导成 `_canvas.stage`，
// 这里**只做提交 + 重取**，不在前端重算 —— 否则又会多出一套推导，两边迟早不一致。
// 右栏**没有页签了**（2026-10-06）：原来「导出 / 画面构成」两半合并成一块面板，
// 而"导出"那一半的设置（字幕字体 / 弹幕字体与偏移 / 贴纸来源 / 区域与落点）全在**轨道设置**里。
const stageBusy = ref(false)
const stageCfg = computed(() => cfg.value?.stage || {
  bg_mode: 'blur', bg_color: '#000000', blur_scale: 1, scale: 1, padding: 0,
})

// ---- 主画面位置：**两轴各一条五档**（0/25/50/75/100），唯一权威是契约里的两轴百分比 ----
// 老工程的单值 `position_pct` / 老枚举 `position` 由 Rust `resolve_stage` 一次性折算到两轴
// （`auto` → 50 居中），所以这里只读 `_canvas.stage.position_x_pct` / `position_y_pct`。
const AXIS_LABELS = {
  position_x_pct: ['靠左', '偏左', '居中', '偏右', '靠右'],
  position_y_pct: ['靠上', '偏上', '居中', '偏下', '靠下'],
}
/** 两轴的**五档滑杆**。`free_x` / `free_y`（该轴可平移余量）由 Rust `resolve_stage` 算出来 ——
 *  界面**只读它**决定置灰，绝不自己按 `axis`/`scale` 再推一遍（那是第二份公式）。
 *  `free == 0` = 画面正好贴满那条轴 ⇒ 滑杆无效；置灰 + 行内写明原因（放大后才有效）。 */
const positionAxes = computed(() => ['position_x_pct', 'position_y_pct'].map((key) => {
  const st = cfg.value?._canvas?.stage || {}
  const pctRaw = Number(st[key])
  const pct = Number.isFinite(pctRaw) ? Math.max(0, Math.min(100, pctRaw)) : 50
  const free = Number(key === 'position_x_pct' ? st.free_x : st.free_y)
  const inert = Number.isFinite(free) && free === 0
  const i = Math.max(0, Math.min(4, Math.round(pct / 25)))
  const horizontal = key === 'position_x_pct'
  return {
    key,
    pct,
    inert,
    label: horizontal ? '水平' : '垂直',
    text: AXIS_LABELS[key][i],
    hint: (horizontal ? '横向' : '纵向') + '已贴满，放大后才能平移',
  }
}))
/** 源与画布**同比**（交叉相乘；与 Rust 推 axis 同一条判据）。读不到源尺寸 ⇒ 不算同比（照常显示）。 */
const sameRatio = computed(() => {
  const c = cfg.value?._canvas
  const s = c?.src
  if (!c || !s?.width || !s?.height) return false
  return s.width * c.height === s.height * c.width
})
/** 位置那组：同比且**没放大**时整组隐藏（铺满 ⇒ 两条滑杆都无效、调了看不出效果）；
 *  ⚠️ **放大后必须出现** —— 否则 `scale>1` 的裁切取景能力在这类工程里根本没有入口。
 *  缩放那条**不在这组里**（任何比例下都有用：>1 = 放大裁切），常驻。 */
const showStageGeom = computed(() => !sameRatio.value || stageScaleNum.value !== 1)
// 背景控件（纯色/模糊 + 取色）**已从界面撤下**：`[stage] bg_mode / bg_color` 一直有效，
// 只是没有入口了（改就改 polish.toml）。这里不再留 stageBgVisible/Display/Color 那三件死代码。
// ---- 轨道显示开关（`[stage.lanes]`：时间轴每条轨道前那枚眼睛）----
// 「哪一类渲不渲染」的**唯一判据在 Rust**（`ProjectFile::lane_enabled`）：显式开关优先，
// 缺字段时按 素材竖/画布竖 取默认（运镜与视觉特效默认关、音效跟画布、字幕弹幕贴纸恒开）。
// 所以这里读的是 Rust 注入的 **`_lanes`**（已解析），前端**不再自己推一遍默认值** ——
// 推第二遍就必然两边不一致，而且不报错（user 口径：竖屏素材默认关运镜/特效，但要看得见、点得开）。
const lanesOn = computed(() => cfg.value?._lanes || {})

// ── BGM（§11）**整段已删**（用户 2026-10：「将项目设置的这一栏删除，暂且用不到 bgm，背景音乐」）──
// ⚠️ 删掉的只有**入口**（`bgm` / `bgmSaving` / `bgmFilePath` 三个状态 + `saveBgm` / `onBgmToggle` /
//    `onBgmFileCommit` / `onBgmNum` 四个处理器 + 模板里那一组控件）。
// ⚠️ **后端一个字都没动**：`render/bgm.rs` 的配置与滤波链、`polish.toml` 的 `[bgm]` 段、
//    `PUT /api/polish/project` 的 `bgm` 白名单分支都还在 —— 要出背景音乐照样能手写 `polish.toml`。
//    「暂且用不到」= 收入口，不是删能力；**别顺手把 Rust 那侧一起拆掉**。
// ⚠️ 正因为读的是 `cfg.bgm`（GET 回整份 `ProjectFile`），删掉前端这一段**不改变任何落盘字节**：
//    老工程该有没有 `[bgm]` 段还是照旧（`BgmConfig::is_empty` + `skip_serializing_if` 只影响写盘）。
/**
 * 拉 `data/danmaku.json`。
 *
 * ⚠️ **只在「弹幕」轨的眼睛亮着时才该被调**（见 `load()` 里那段注释）：关着的时候这份 JSON
 * 一个像素都不参与渲染，而它是精修页最大的单个响应。
 */
async function fetchDanmaku(silentLoad) {
  try {
    const r = await fetch(clipMediaUrl(pid.value, dir.value, 'data/danmaku.json'))
    if (r.ok) dm.value = await r.json()
  } catch (e) {
    // 弹幕文件缺失是常态（老工程没有 data/danmaku.json）：只记 debug，不刷屏
    addClient('debug', `读取弹幕失败（可能没有弹幕文件）：${e.message}`, 'polish')
    if (!silentLoad) dm.value = []
  }
}

/** 点眼睛 = 把这条轨道的显式开关翻面（`[stage]` 整块提交，与其它画面构成项同一条链）。 */
function toggleLane(lane) {
  const cur = lanesOn.value[lane] === true
  patchStage({ lanes: { ...(stageCfg.value.lanes || {}), [lane]: !cur } })
  // **点亮弹幕轨 ⇒ 立刻补一次**（2026-11-21）：关着的时候 `load()` 根本没去拉那份 JSON。
  // 已经在内存里的不重拉（`dm.value.length`），否则每点一次眼睛都白打一趟。
  if (lane === 'danmaku' && !cur && !dm.value.length) fetchDanmaku(false)
}
/** 时间轴上点轨道名 ⇒ 打开「轨道设置」面板（**一个面板装全部轨道**），并滚到那一段。
 *
 * ⚠️ `openLane` 的语义是"**焦点**"（哪一段被高亮 + 往哪儿滚），不是"显示哪一段"：
 * 面板里**六段全在**，点哪个轨道都看同一个面板（用户 2026-10-06 口径："点哪个轨道都是
 * 同一个面板，这样好操作"）。再点同一条轨道 = 收起（回到块的属性面板）。 */
const openLane = ref('')
/** 右栏那块卡片的页签：'project' = 项目设置（含 LLM 剪辑 / 渲染导出 / 任务栏），
 *  'canvas' = 画面尺寸（缩放 / 主画面位置 / 背景），
 *  'intro' = 片头片尾（用户 2026-10：「片头片尾放在一个单独的页面」）。
 *  **三个页签同一个位置**切换 —— 用户 2026-10-06：「画面尺寸改成之前的是说切换面板的那种，
 *  位置和项目设置是一个位置」。 */
const sideTab = ref('project')
/** 任务栏展开态：**默认折叠**（用户 2026-10-06：「默认折叠，只显示当前是什么任务」）。
 *  展开时绝对定位浮在上层，不参与布局 ⇒ 不挤占下方控件。 */
const jobOpen = ref(false)
/** 每段 DOM（函数 ref）——滚到它用。普通对象即可（不参与渲染）。 */
const laneGroupEls = {}
function onLaneOpen(lane) {
  if (!lane || lane === openLane.value) {
    openLane.value = ''
    return
  }
  openLane.value = lane
  // 滚到那一段（`block:'nearest'` = 只在看不见时滚，不会把已经可见的那段顶走）
  nextTick(() => {
    // ⚠️ `segments`（结构轨的纯信息组已删）与 `sfx`（音量组已删）**没有对应分组**：
    //    点这两条轨道的名字仍要打开面板，但没东西可滚 —— 查不到就退回面板顶部，
    //    别停在上一次的位置让标题高亮指向别处。
    const el = laneGroupEls[lane] || laneGroupEls.__top
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
  })
}
// ⚠️ 这里原来还有两张"视觉特效 / 音效计数"的表（从 `spec/effects.json` 派生）。
// 用户 2026-10-06 第二轮："特效事件/这条轨道上还没有特效事件/开关只影响渲染…… 音效事件 0 条/
// 逐条在事件的属性面板里改 这两个根本没用" ⇒ **整块删掉**（连读数一起）：面板只留控件。
/** 缩放：滑块与数字框同源；手填的值夹 `[0.1, 4]`、非数字不写（与 `resolve_stage` 的夹取一致） */
const stageScaleNum = computed(() => {
  const v = Number(stageCfg.value.scale)
  return Number.isFinite(v) && v > 0 ? Math.max(0.1, Math.min(4, v)) : 1
})
function clampScale(v) {
  const n = Number(v)
  if (!Number.isFinite(n)) return stageScaleNum.value
  return Math.max(0.1, Math.min(4, n))
}
/** 保存 [stage]：与「字幕字体」同一套 —— 先乐观改本地配置（控件当场响应），再静默重取拿到新的 `_canvas` */
async function patchStage(patch) {
  if (!ready.value || stageBusy.value) return
  const next = { ...stageCfg.value, ...patch }
  // ⚠️ `null`/`undefined` 必须在提交前摘掉：老工程没有两轴百分比（`_canvas` 拿不到时是 50 的
  // 兜底值，不是 null），而 `patch_config_file` 是按值深合并的，透传 `null` 会写进 TOML
  // （TOML 没有 null 这种值）。
  for (const k of Object.keys(next)) {
    if (next[k] === null || next[k] === undefined) delete next[k]
  }
  stageBusy.value = true
  try {
    await saveProjectPatch(pid.value, dir.value, { stage: next })
    cfg.value = { ...cfg.value, stage: next }
    await load({ silent: true })
  } catch (e) {
    toast('画面构成保存失败：' + e.message, 'err')
    await load({ silent: true })
  } finally {
    stageBusy.value = false
  }
}

// ---- 画面尺寸（[canvas]：orientation 横屏/竖屏）----
// 与 [stage] 同一套提交链。切方向后 Rust `stage_position` 会把方向不合法的 position
// 净化回 auto（横=左中右 / 竖=上中下），前端的 positionOptions 也按方向换选项。
// P3 已落地：重取配置拿到新 `_canvas`（1080×1920 / 1920×1080）后，
// 预览舞台（PolishPreview 的 --stage-ar）、出片窗口（Chrome --window-size）
// 与模板/引擎的全部几何都会随画布参数化生效。
const canvasCfg = computed(() => cfg.value?.canvas || { orientation: 'landscape' })
const orientationOptions = [
  { value: 'landscape', label: '横屏 1920×1080' },
  { value: 'portrait', label: '竖屏 1080×1920' }
]
async function patchCanvas(patch) {
  if (!ready.value || stageBusy.value) return
  const next = { ...canvasCfg.value, ...patch }
  stageBusy.value = true
  try {
    await saveProjectPatch(pid.value, dir.value, { canvas: next })
    cfg.value = { ...cfg.value, canvas: next }
    await load({ silent: true })
  } catch (e) {
    toast('画面尺寸保存失败：' + e.message, 'err')
    await load({ silent: true })
  } finally {
    stageBusy.value = false
  }
}

// ---- 片头 / 片尾（[intro_outro]）----
//
// 用户口径：「片头片尾在项目设置内可以选择是否开启，然后可以选择素材库内的视频内容」，
// 且入出点可裁剪、缺省播完整段。
//
// ⚠️ 「开」= 选了素材（`asset_id` 非空），**没有第二个 `enabled` 字段** ——
//    两个真源必然分叉（Rust 侧 `IntroOutroClip::is_enabled` 是唯一判据）。
// ⚠️ 写盘走 `saveProjectPatch`（与 [canvas] 同一条路），因为 `[intro_outro]` 是
//    `polish.toml` 的一节、由 `ProjectFile` 反序列化 —— 不走它就得自己拼 toml。
// ⚠️ `in_sec/out_sec` 缺省 0 表示「整段/播到结尾」，所以**新建一侧时不要填 0 以外的值**。
const INTRO_OUTRO_SIDES = [
  { key: 'intro', label: '片头' },
  { key: 'outro', label: '片尾' }
]
const ioBusy = ref(false)
const ioError = ref('')
const videoLibrary = ref([])

const introOutro = computed(() => ({
  intro: { asset_id: '', in_sec: 0, out_sec: 0, ...(cfg.value?.intro_outro?.intro || {}) },
  outro: { asset_id: '', in_sec: 0, out_sec: 0, ...(cfg.value?.intro_outro?.outro || {}) }
}))

/** 素材库下拉的数据源。读失败**不伪装成空库**（否则用户会以为素材丢了）。 */
async function loadVideoLibrary() {
  try {
    const r = await fetchVideoLibrary(pid.value, dir.value, '读取视频素材库')
    videoLibrary.value = r?.videos || []
  } catch (e) {
    videoLibrary.value = []
    ioError.value = '素材库读取失败：' + e.message
  }
}

/** 这一侧最终会播多久（给用户看的人话）。素材时长未知时给 `—`。 */
function introOutroSpan(side) {
  const cur = introOutro.value[side]
  const asset = videoLibrary.value.find((v) => v.name === cur.asset_id)
  if (!asset || asset.duration == null) return '—'
  const inS = Math.max(0, Number(cur.in_sec) || 0)
  // 与 Rust `IntroOutroClip::trim` 同口径：出点 <= 入点 / <= 0 ⇒ 播到素材结尾
  const outS = Number(cur.out_sec) > inS ? Math.min(Number(cur.out_sec), asset.duration) : asset.duration
  return `${(outS - inS).toFixed(1)}s`
}

/** 把一侧写回 `polish.toml`。`next` = 该侧完整对象（缺省那侧给空对象）。 */
async function saveIntroOutro(side, next) {
  if (!ready.value || ioBusy.value) return
  ioBusy.value = true
  ioError.value = ''
  // ⚠️ 只发改的那一侧：patch 是深合并，另一侧原样保留（发整节会把对侧也覆盖成当前快照）
  const payload = { intro_outro: { [side]: next } }
  try {
    await saveProjectPatch(pid.value, dir.value, payload)
    await load({ silent: true })
  } catch (e) {
    ioError.value = '片头/片尾保存失败：' + e.message
    await load({ silent: true })
  } finally {
    ioBusy.value = false
  }
}

/** 勾/取消勾。取消 = **清空素材**（判据只有"有没有素材"，见上面的 ⚠️）。 */
async function onIntroOutroToggle(side, on) {
  const cur = introOutro.value[side]
  if (on) {
    // 开：默认挑库里的第一个可用素材（用户口径是"开启后可选择"，所以开就有个值，
    // 不然勾了以后还是空的、看着像没生效）。库里一个都没有就提示并回退。
    const first = videoLibrary.value.find((v) => v.duration != null)
    if (!first) {
      ioError.value = '素材库里还没有可用的视频 —— 先把文件放进素材库再来开片头/片尾'
      return
    }
    if (cur.asset_id) return
    await saveIntroOutro(side, { asset_id: first.name, in_sec: 0, out_sec: 0 })
  } else {
    if (!cur.asset_id) return
    await saveIntroOutro(side, { asset_id: '', in_sec: 0, out_sec: 0 })
  }
}

async function onIntroOutroAsset(side, name) {
  const cur = introOutro.value[side]
  // 换素材时**保留入出点**（用户调好的 0.5–2.5 换一支片子往往还想用同一段），
  // 越界由 Rust `trim` 夹住，不会出错。
  await saveIntroOutro(side, { asset_id: name, in_sec: cur.in_sec, out_sec: cur.out_sec })
}

async function onIntroOutroTrim(side, field, raw) {
  const cur = introOutro.value[side]
  const n = parseFloat(raw)
  // 非数字/负数一律回 0（= 缺省语义），别把 NaN 写进 toml
  const v = Number.isFinite(n) && n > 0 ? Number(n.toFixed(3)) : 0
  if (v === cur[field]) return
  await saveIntroOutro(side, { ...cur, [field]: v })
}

// ---- 贴纸落点（[sticker]：auto 安全区算法 / manual 固定一点）----
// 与 [stage] 同一套：只提交 + 重取，落点换算全在 Rust（`_canvas.sticker`）。
// 渲染侧在**出片时**分支（模板 `stickerAnchor` / engine.js `stickerAnchor`），
// 所以切模式不用重跑 process —— events 里的逐条 x/y 一直保留着。
const stickerBusy = ref(false)
const stickerCfg = computed(() => cfg.value?.sticker || { position_mode: 'auto', position: '50% 50%' })

/** `"50% 50%"` → `{x:50,y:50}`；解析不出来回落 50（与渲染侧同一个兜底） */
function parsePos(s) {
  const p = String(s || '50% 50%').trim().split(/\s+/)
  const a = parseFloat(p[0])
  const b = parseFloat(p.length > 1 ? p[1] : p[0])
  return { x: Number.isFinite(a) ? a : 50, y: Number.isFinite(b) ? b : 50 }
}
/** `{x,y}` → `"53% 48%"`（落盘格式：整数百分比，与九宫格时代一致） */
const fmtPos = (p) => `${p.x}% ${p.y}%`

/** 已保存的落点（贴纸盒子中心，整帧百分比） */
const stickerPos = computed(() => parsePos(stickerCfg.value.position))
const stickerPosPct = computed(() => fmtPos(stickerPos.value))

/**
 * 点选落点 = **草稿态**：进入编辑 → 在预览上点 → 保存 / 取消。
 *
 * 以前是「固定模式即常驻点选，点哪儿存哪儿」—— 于是"只是想看一眼预览"就改了配置，
 * 用户要求补保存/取消。现在与区域框选同一套路（见 `applySelect`）：
 * 编辑态里的点选只改 `draftPos`，只有「保存落点」才落盘，「取消」直接还原。
 * 注意 `draftPos` 是**贴纸盒子中心**，与已保存的 `[sticker] position` 同一基准
 * （auto 的事件 x/y 才是盒子左上角 —— 两个键两种基准，不要"统一"）。
 */
const pointEdit = ref(false)
const draftPos = ref({ x: 50, y: 50 })
const draftPosPct = computed(() => fmtPos(draftPos.value))

/**
 * 预览点选层是否生效：只在编辑态（且不在框选态）显示。
 * 与区域框选互斥 —— 两者都是"在预览上取坐标"，框选优先，避免两层抢指针。
 */
const pointMode = computed(() => pointEdit.value && !selectRegion.value)

/** 进入点选编辑态：草稿以已保存值为初值（取消即等于没动过）。 */
/** **一步进入点选**：贴纸还是「自动」时先切成「固定」，再进点选态（省掉"先切固定"那一步）。
 *  事件类（文字元素/贴纸块）走的是另一条腿（点完即生效，不需要保存按钮），见 TimelineEditor。 */
async function startManualPickOneStep() {
  if (stickerCfg.value.position_mode !== 'manual') {
    if (!(await patchSticker({ position_mode: 'manual' }))) return
  }
  startPointEdit()
}

function startPointEdit() {
  if (stickerBusy.value || !ready.value) return
  if (selectRegion.value) selectRegion.value = ''   // 与框选互斥
  draftPos.value = { ...stickerPos.value }
  pointEdit.value = true
  // 定格当前帧，避免边播边点选
  previewRef.value?.pause?.()
}

/** 取消点选：丢弃草稿，回到已保存值。 */
function cancelPointEdit() {
  pointEdit.value = false
  draftPos.value = { ...stickerPos.value }
}

/** 保存落点：写 `[sticker] position`（不重跑 process —— 渲染侧出片时才读它）。 */
async function savePointEdit() {
  const p = draftPos.value
  if (await patchSticker({ position: fmtPos(p) })) cancelPointEdit()
}

/**
 * 贴纸落点这一格：自动 ⇄ 固定。
 *
 * 「固定」= 全部贴纸落在同一点，用户要求**像区域编辑那样直接在预览里点**。
 * 切到固定 = 本来就是要去选一个点，所以顺手进编辑态（省一次点击）；
 * 切回自动则丢弃草稿。
 */
async function toggleStickerMode() {
  if (stickerBusy.value || !ready.value) return
  if (stickerCfg.value.position_mode === 'manual') {
    cancelPointEdit()
    await patchSticker({ position_mode: 'auto' })
    return
  }
  if (await patchSticker({ position_mode: 'manual' })) startPointEdit()
}

/** 预览点选落点 → 只改草稿（保存/取消在右侧「区域与落点」里）。 */
/** **逐块手动落点**（TimelineEditor 用）：预览点一下 ⇒ `seq`+1 捎给它，由它写进**选中那条**事件。
 *  与贴纸的"全局固定落点"**共用同一条点选层**，区别只是目的地（那里进草稿等「保存落点」，这里点完即生效）。 */
const pointResult = ref({ x: 50, y: 50, seq: 0 })
/** TimelineEditor 请求进出"点选落点"态：本页只管预览收不收点击，事件数据在它那边。 */
function onPointPickMode(on) { pointEdit.value = !!on }

function onPointPick(p) {
  const x = Math.round(Math.min(100, Math.max(0, Number(p?.x) || 0)))
  const y = Math.round(Math.min(100, Math.max(0, Number(p?.y) || 0)))
  draftPos.value = { x, y }
  // 逐块那条腿：把同一个点也捎给编辑器（`seq` 变化 = 有一次新的点击）。
  pointResult.value = { x, y, seq: pointResult.value.seq + 1 }
}

/** @returns {Promise<boolean>} 是否保存成功（失败时不丢草稿，见 `savePointEdit`） */
async function patchSticker(patch) {
  if (!ready.value || stickerBusy.value) return false
  const next = { ...stickerCfg.value, ...patch }
  stickerBusy.value = true
  try {
    await saveProjectPatch(pid.value, dir.value, { sticker: next })
    cfg.value = { ...cfg.value, sticker: next }
    await load({ silent: true })
    return true
  } catch (e) {
    toast('贴纸落点保存失败：' + e.message, 'err')
    await load({ silent: true })
    return false
  } finally {
    stickerBusy.value = false
  }
}

// 切片段时退出编辑态：草稿属于上一个片段，不能跨片段保存
watch(() => loadedClip.value, () => cancelPointEdit())


onMounted(() => {
  load()
  loadStickerSources()
  loadFonts()
  loadVideoLibrary()
  loadLlmReady()
  // 主播名（「加主播名 · 放头/放尾」那颗开关的数据源）—— 合并后的 [detection].vtuber_name
  loadVtuberName()
})
onUnmounted(() => {
  pageGone = true
  stopJobTimer()
  closeJobWatcher()
  if (flashTimer) clearTimeout(flashTimer)
  // 面包屑尾部是**页面认领的**，卸载必须交还 —— 否则会带到别的页面上去
  setCrumbTail('')
})
</script>

<style scoped>
/* 页面专属布局（样稿无同名类）：编辑区（预览左 / 生成与导出右栏）、独占一行的时间轴、
   LLM 剪辑参数块、紧凑片段条、贴纸来源选择器、产物体 */
/* 两栏各取自然高度（右栏不跟着预览拉长）；时间轴在下一行整行铺开 —— 它的横向空间
   不再被右栏吃掉（刻度/泳道多出约 300px），编辑手感与刻度精度都更好 */
/* ── 精修页加载骨架：按编辑器真实结构铺（片段条 / 预览 + 右栏 / 时间轴） ──
   颜色与波动来自 app.css 的 .skeleton 双主题 token；这里只排结构、不写色值。
   ⚠️ 不要用 .right-col / .side-tabs 这类 check-layout-invariants 的锚点类名。 */
.polish-skeleton { display:flex; flex-direction:column; }
.sk-frag { padding:8px 10px; }
.sk-frag-row { display:flex; align-items:center; gap:var(--s-2); }
.sk-frag-card { flex:1 1 0; min-width:0; max-width:132px; }
.sk-frag-side { flex:none; width:112px; margin-left:auto; }
.sk-head { margin-bottom:var(--s-2); }
.sk-preview { display:flex; gap:12px; align-items:stretch; margin-top:var(--s-2); }
.sk-props { flex:none; width:232px; display:flex; flex-direction:column; gap:var(--s-2); }
.sk-stage { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:10px; }
.sk-tabs { display:flex; gap:6px; }
.sk-tab { flex:1 1 0; min-width:0; }
.sk-group { display:flex; flex-direction:column; gap:var(--s-2); margin-top:14px; }
.sk-timeline-head { display:flex; align-items:center; justify-content:space-between; gap:var(--s-2); }
.sk-title { width:160px; max-width:40%; }
.sk-meta { width:92px; max-width:24%; }
.edit-grid { align-items:stretch; }
/* 右栏那一列：两块卡片上下常驻（`min-width:0` 让内部的长控件能正常收缩，不被 grid 顶宽） */
/* 右栏：**与左栏（预览）等高**（用户口径）。grid 是 stretch，卡片撑满行高、内容超出在卡内滚动
   —— 右栏比预览长一截是"看起来不齐"的主因，这里把它钉在左栏的高度上。
   `.card` 自己 `overflow:auto`（不加 wrapper：判据 ⑰ 数的是 `.right-col` 里的卡片数）。 */
.right-col { display:flex; flex-direction:column; gap:12px; min-width:0; min-height:0; }
.right-col > .card { flex:1 1 auto; min-height:0; overflow-y:auto; overflow-x:hidden;
  display:flex; flex-direction:column; }
/* 主行动（导出成片）**钉在卡片底部**：等高后内容可能要滚动，主按钮不该被滚走。
   `mt:auto` 把它推到底（内容短时也在底部），滚动时 sticky 吸住。 */
.right-col .export-sticky { position:sticky; bottom:0; margin-top:auto;
  box-shadow:0 -6px 12px -6px var(--scrim-soft); }
/* 页头「快速出片 / 精修」分段：两颗小胶囊并排（选中态复用 `.mini-btn.selected`） */
.mode-seg { display:flex; gap:4px; }
/* 快速出片的右栏卡：与 `.right-col` 走**同一条** 300px grid 轨道，但**不住在** `.right-col`
   里（判据 ⑰ 只数 `.right-col` 内的卡片数，快速卡进去就变成 2）。 */
/* 页头片段切换器：两个方按钮夹一个读数，比三个胶囊按钮更紧凑 */
.clip-nav { display:inline-flex; align-items:center; gap:2px; }
.clip-nav .mini-btn { padding:4px 6px; }
.clip-nav-pos { padding:0 6px; font-size:var(--fs-xs); color:var(--ink-dim);
  font-variant-numeric:tabular-nums; white-space:nowrap; }

/* 精修页右栏 **320px**（全局 `.cols-main` 是 300px）：这一栏里塞了字幕样式、区域设置、
   片头片尾三组控件，300px 下两列布局的滑杆只剩约 60px，读数还会被挤到下一行。
   ⚠️ 只在这一页加宽 —— 全局改会影响预处理页（那边播放器需要更多宽度）。 */
.polish-grid { grid-template-columns:minmax(0,1fr) 320px; }
@media (max-width:1000px) { .polish-grid { grid-template-columns:1fr; } }

/* 进度条：只在总量已知时出现（不占常驻高度） */
.qbar { height:6px; overflow:hidden; border-radius:var(--r-full); background:var(--bg-soft); }
.qbar > i { display:block; height:100%; background:var(--grad-main); transition:width .2s; }
/* 预览卡内部：属性面板（时间轴 Teleport 过来的）在左，预览舞台在右 */
.preview-row { display:flex; gap:12px; align-items:stretch; margin-top:8px; }

/* ── 预览控制行**允许换行**（1280×800 实测溢出 96px：全屏按钮被裁到卡片外、点不到）─────
   `.preview-controls` 住在 `PolishPreview.vue`（本页只负责给它让路，不改那个组件）。
   一行放得下需要 ≈481px（播放 / 进度条 / 时间 / 静音 / 音量 / Dhampir / 全屏 + 6 个 8px 间距，
   时间读数按 nowrap 后的 137px 算），而舞台列宽 ≈ 视口 − 941px（侧栏 248 + 右栏 320 + 内边距）
   ⇒ 1280 只有 339px、1366 只有 425px。**无条件 wrap**（不挂媒体查询）：flex 只在放不下时才换行，
   1680（舞台 739px）实测仍是一行 28px；而按视口断点写会在 1401~1422 之间留一条
   "断点已失效、又还没到一行放得下"的溢出缝隙（实测 1400 恰好还需要换行）。
   ⚠️ 时间读数：`nowrap` + 省略号。以前允许折行，1280 下被折成「00:00.00 /」+「00:08.00」
      两行（实测 height=38px），看起来像布局坏了；舞台极窄时（1024 ⇒ 83px）由省略号兜底，
      不让单个控件把行撑出卡片。
   ⚠️ 别改成"把控制行裁掉 / 隐藏"—— 全屏与 Dhampir 都要能点到（隐藏 ≠ 删除）。
   判据：`controls.scrollWidth <= clientWidth` + 全屏按钮落在卡片内且 `elementFromPoint` 命中它。 */
.preview-row :deep(.preview-controls) { flex-wrap: wrap; row-gap: 6px; }
.preview-row :deep(.preview-controls .time-label) {
  min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
/* 挂载点定宽 + relative；面板绝对定位撑满它 —— 属性表单再长也只在面板内部滚动，
   不会把整行/预览卡撑高（否则时间轴会被顶出首屏） */
.props-host { position:relative; flex:none; width:232px; min-width:0; }
/* 两块面板（时间轴块的属性 / 轨道设置）共用这一列：都绝对定位撑满 ⇒ 谁在都不会把这一行顶高。
   `:deep(.props-panel)` 管的是 TimelineEditor **Teleport 进来**的那份；`.lane-panel` 是本页面
   自己渲染的 —— 它的面板底子（背景/边框/内边距/滚动）必须在这里再写一遍：TimelineEditor 那份
   是 scoped 的（带 data-v 属性），套不到本页面的元素上。 */
/* ⚠️ 2026-10-06 第四轮：**轨道设置面板已整块搬到右栏常驻** —— 它不再住在这个挂载点里、
   也不是覆盖层，所以 `.props-host .lane-panel` 的绝对定位那条**已删**（留着会让它脱离文档流、
   右栏那张卡高度塌成 0）。`:deep(.props-panel)` 只留给 TimelineEditor Teleport 进来的那份。 */
.props-host :deep(.props-panel) { position:absolute; inset:0; width:auto; }
/* 右栏卡片里的轨道设置正文（紧凑间距按 2026-10-06 第二轮口径收过：只留控件） */
.lane-panel label { margin-top:6px; }
.lane-panel .row { margin-top:4px; }
.lane-panel input, .lane-panel select { font-size:12px; }
.lane-panel .ck-row { display:flex; align-items:center; gap:5px; font-size:12px; cursor:pointer; }
/* 分组：每段一条细线 + 标题；点轨道名时那一段的标题高亮（`on`） */
.lane-group { margin-top:var(--s-3); padding-top:var(--s-3); border-top:1px solid var(--line-soft); }
.lane-group:first-of-type { border-top:none; margin-top:0; padding-top:0; }
/* 片头/片尾：一侧一行（勾选 + 素材下拉 + 入出点）。右栏只有 300px，
   所以入出点那行必须能换行、数字框要定宽（`min-width:0` 让 select 不被顶宽）。 */
.io-row { margin-top:5px; }
.io-head { display:flex; align-items:center; gap:5px; font-size:12px; cursor:pointer; }
.io-row .fld-input { width:100%; min-width:0; margin-top:3px; font-size:12px; }
.io-trim { display:flex; align-items:center; gap:4px; margin-top:3px; flex-wrap:wrap; }
.io-num { width:62px; flex:none; }
.io-dur { margin-left:auto; }
.io-err { color:var(--red); }
/* ⚠️ 第六轮我一度把三组做成 `.lane-cols` 三列并排 —— **是误读**（用户第七轮：「整体还是以行来
   排版」）。并三列时每列只有 83px，两颗框选按钮横排溢出 91>83、字体下拉被截断，全是被那个误解
   逼出来的。**别再引回 `.lane-cols`**：三组上下堆叠成行，每组占满 300px。 */
.lane-group-h { font-size:var(--fs-xs); font-weight:var(--fw-semi); color:var(--ink-dim);
  letter-spacing:.02em; margin-bottom:var(--s-1); }
.lane-group.on > .lane-group-h { color:var(--pink-text); }
.lane-group.on > .lane-group-h::before { content:'▸ '; color:var(--main-deep); }
/* 「字幕字体」标签 + 两颗重置按钮同一行（用户口径：重置位置 / 重置大小 紧挨着它们管的控件）。
   ⚠️ `min-width:0` 每层都要：flex 项默认 `min-width:auto`，中文标签 + 两颗按钮的总宽
   会被当成最小宽度而横向溢出。两颗按钮 `flex:none`（文字别再被压窄到换行）。 */
.ss-font-row { display:flex; align-items:center; gap:6px; min-width:0;
  min-height:28px; margin-bottom:var(--s-1); }
.ss-font-row > * { min-width:0; }
/* 字幕样式控件（用户 2026-10 四项 + 描边拆两件）。
   ⚠️ 右栏定宽 300px、卡片 1px 边框 + 16px 内边距 ⇒ **行内容宽只有 266px**（判据 ⑰ 的预算）。
   标签列定宽 62px（"描边宽度"+「近似」角标最宽那行），余下 ~200px 给控件。
   ⚠️ **每一层都要 `min-width:0`**：`.ss-grid` 是 flex 列容器，不写的话它的自动最小尺寸
   会被子项的内容撑开（flex 项默认 `min-width:auto`），整块就往右溢出。 */
/* 右栏卡片的**页签行**（项目设置 / 画面尺寸 / 片头片尾）—— 独占最上面一行、三颗等宽。
   ⚠️ `min-width:0` 每层都要：flex 项默认 `min-width:auto`，中文页签名会把盒子撑到内容宽
   （三颗加起来 > 266px）从而横向溢出。 */
.side-tabs { display:flex; gap:6px; margin-bottom:8px; min-width:0; }
.side-tabs > .mini-btn { flex:1 1 0; min-width:0; justify-content:center; padding:4px 6px; }
.ss-grid { display:flex; flex-direction:column; gap:var(--s-1); margin-top:var(--s-2); min-width:0; }
/* 读失败 / 未就绪时整块降透明度（配合 :disabled，让"现在不能改"看得出来） */
.ss-grid.off { opacity:.55; }
/* 字段行：**统一行高 28px**、控件垂直居中 —— 排版乱的根因就是各行高矮不齐
   （颜色框 26、数字框 24、下拉 30、滑杆 20 混排）。行高由行统一钉住，控件自己撑不满也居中对齐。 */
.ss-row { display:flex; align-items:center; gap:var(--s-1); min-width:0; min-height:28px; }
/* **两列一行**（用户口径：「改为两行的排版」）。
   ⚠️ 两个坑，都实测过：
   ① 两列各 130px，而标签 `62px` 是**为单列**定的 —— 照搬会让数字框只剩 ~40px（显示不下 "400"）。
      所以列内标签收窄到 **44px**（"描边宽度"+「近似」角标仍能放下），控件拿回 ~80px。
   ② `min-width:0` 必须在**每一层**：`.ss-row` 是 flex 项，flex 的默认 `min-width:auto`
      会被数字框的 `size` 属性撑开，把右列顶出容器（本卡早就为同类问题写过警告）。 */
.ss-row-2 { display:grid; grid-template-columns:1fr 1fr; gap:var(--s-2); min-width:0; }
/* 颜色那一行多一格：白边开关（用户 2026-11-14：白边与两个颜色同一行） */
.ss-row-2.cols-3 { grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto; align-items:center; }
/* 统一的「点标签切换」开关 —— 与产物卡「主播名」同一套观感：
   亮 = 开（字前一颗主色圆点），灰 = 关。勾选框 + 独立文案那一套在这里不用了。 */
.sw-toggle { display:inline-flex; align-items:center; gap:6px; cursor:pointer; user-select:none;
  white-space:nowrap; font-size:11.5px; color:var(--ink); border-radius:var(--r-sm); }
.sw-toggle::before { content:''; width:6px; height:6px; border-radius:50%; background:var(--main);
  transition:background var(--dur-fast) var(--ease); }
.sw-toggle:hover { color:var(--pink-text); }
.sw-toggle:focus-visible { outline:2px solid var(--main-glow); outline-offset:2px; }
.sw-toggle.off { color:var(--ink-faint); }
.sw-toggle.off::before { background:var(--line); }
.ss-row-2 > .ss-row { min-width:0; }
/* ⚠️⚠️ 这里**不能只写 `.ss-row-2 .ss-lbl`**：`.ss-lbl` 的基础规则写在文件**后面**
   （见下面那条 `width:62px`），同特异性下**后者胜** ⇒ 62px 生效、两列里标签吃掉一大半，
   数字框被挤成"要么 6ch 要么撑满整行"（实测 `numBoxW:[266,266]` —— 正是用户看到的"排版有问题"）。
   用 `>` 加深一层特异性，压过后面那条基础规则。 */
.ss-row-2 > .ss-row > .ss-lbl { width:44px; }
/* 两列态下的数字框：吃掉标签与单位之后的剩余宽度。
   ⚠️⚠️ **必须显式覆盖 `width`** —— `.rv-input`（同特异性 0,1,0，但写在文件**后面**）
   带着 `flex:none; width:6ch`，源码顺序在后者胜 ⇒ 只写 `flex:1 1 auto` **根本不起作用**，
   框仍被钉在 6ch（≈38px，装不下带 padding 的 `400`）。
   这正是"两列排版有问题"的直接原因：我上一版的几何自测用的是**独立复刻页**，
   那里没有 `.rv-input` 这两条，于是量出假通过（63px）。**用例必须带上真实样式。** */
/* ⚠️⚠️ **必须比 `.rv-input` 更特指**，不能只写 `.ss-num`：
   `.rv-input` 的 `flex:0 0 auto; width:46px`（另一条是 `6ch`）写在文件**后面**，
   同特异性下后者胜 ⇒ `.ss-num` 的 `flex:1 1 auto` 被完全盖掉。
   实测（带 `data-v-*` 的真实渲染）：数字框只有 **32px**、`flexGrow:0`，
   `400` 显示不全 —— 这就是用户说的"两列的排版有问题"。
   加一层 `.ss-row-2 > .ss-row > ` 提高特异性，压过那条基础规则。 */
.ss-row-2 > .ss-row > .ss-num { flex:1 1 auto; width:auto; min-width:0; }
.ss-lbl { flex:none; width:62px; font-size:11px; color:var(--ink-dim); white-space:nowrap;
          display:flex; align-items:center; gap:3px; }
/* 「近似」角标：描边宽度成片侧受底座限制（只有描边开/关），必须如实标注。 */
.ss-tag { flex:none; font-style:normal; font-size:9px; line-height:1; padding:1px 3px; border-radius:3px;
          background:var(--main-soft); color:var(--pink-text); }
/* 取色器：`input[type=color]` 默认 22×22 左右带内边距白边，这里压成方方正正一小块 */
.ss-color { flex:none; width:34px; height:20px; padding:0; border:1px solid var(--line);
            border-radius:var(--r-sm); background:var(--card); cursor:pointer; }
.ss-color:disabled { cursor:not-allowed; }
.ss-color::-webkit-color-swatch-wrapper { padding:1px; }
.ss-color::-webkit-color-swatch { border:none; border-radius:2px; }
/* 位置行的滑块：占满标签后的剩余宽度（与弹幕偏移那行同一个写法） */
.ss-range { min-width:0; }
/* 位置行（滑杆 + 数字框 + 单位）三件挤在 266px 内：滑杆 `flex-1` 吃掉剩余宽度，
   数字框与单位 `flex:none` 保持可用宽度。
   ⚠️ 实测（`.workbuddy/check-subtitle-style-geom.mjs`）：不额外收窄时，这行会把末尾的 `%`
   顶到 **right=283**（内容宽只有 266）—— 溢出 17px、而整行 `scrollWidth` 仍是 266（被 flex 吞了），
   所以**只看 scrollWidth 查不出来**，必须逐个控件量右边界。把数字框在这行单独收窄到 5ch
   （`.rv-input` 默认 6ch）后刚好落回预算内。 */
.ss-row.full > .rv-input { width:5ch; }
.ss-row.full > .ss-range { flex:1 1 auto; }
.stage-col { flex:1; min-width:0; }
/* 「区域与落点」的四颗取坐标按钮（人物 / 弹幕 / 固定 / 改落点）必须同一行：
   右栏是定宽 300px 的 grid 轨道，卡片 1px 边框 + 16px 内边距 → 行内容宽 266px；
   `.mini-btn` 默认 `padding:4px 11px` 时四颗最小宽度合计 282px（11px 图标 + 4px 内间距 +
   汉字 12px/字），必然折成 3+1（第四颗单独占满一行）。本行单独收窄到 4px 8px + gap 4px
   → 合计 252px、余量 14px。四颗仍是行内 `flex:1`，会均分整行，肉眼观感不受影响
   （同 CoverDesigner.vue 的 `.preset-row .mini-btn`）。宽度是按 `getBoundingClientRect`
   在真实 dist 样式下实测的，改这行之前先重测。 */
.region-row { gap: 4px; }
.region-row .mini-btn { padding: 4px 8px; }
.frag-strip { padding:8px 10px; }
/* 收起态把卡片自身的内边距让给那条大按钮 ⇒ 卡片的**每个像素**都能点（用户：点栏的任意位置展开） */
.frag-strip:not(.frag-open) { padding:0; }
.frag-strip-row { display:flex; gap:8px; align-items:flex-start; }
.frag-strip-row :deep(.frag-cards) { flex:1; min-width:0; }
/* 收起态：整条就是**一个可点的大条**（点任意位置展开；右侧那组按钮这时整组不渲染） */
.frag-collapsed { display:flex; align-items:center; justify-content:space-between; gap:10px;
  padding:10px 12px; border-radius:var(--r-sm); cursor:pointer;
  transition:background var(--dur-fast) var(--ease); }
.frag-collapsed:hover { background:var(--bg-soft); }
.frag-collapsed:focus-visible { outline:2px solid var(--main-glow); outline-offset:2px; }
/* 右侧「点击展开」只是提示文字（不是按钮 —— 收起态不该挂着控件） */
.frag-expand-hint { color:var(--pink-text); opacity:.75; }
.frag-collapsed:hover .frag-expand-hint { opacity:1; }
/* 片段条右侧那组动作（‹ 1/3 › · 列表 · 收起/展开）—— 一行、不换行、不被卡片挤；
   竖向**居中对齐缩略图那一行**（`flex-start` 会让它们贴着条顶，看着像挂在面包屑上）。 */
.frag-strip-actions { display:flex; align-items:center; gap:6px; flex:none; align-self:center; }
.frag-more { flex:none; }
/* 紧凑页头：一行放完 chip + 标题（原设计是 26px 标题 + sub 两行，这里为竖高让路） */
.compact-head { align-items:center; margin-bottom:8px; }
.compact-head h1 { font-size:19px; }
/* 时间轴卡：自身 padding 收窄（内容已经很紧凑，竖高按 26px/泳道算过） */
.tl-card { padding:12px; }
.gen-block { border:1px solid var(--line); border-radius:var(--r-sm); padding:10px 12px; background:var(--bg-soft); }
/* 贴纸来源：一排可点 chip。亮 = 启用，灰 = 停用（不要再出现第二份已选列表）。 */
.ss-options { display:flex; flex-wrap:wrap; gap:6px; }
.ss-opt { display:inline-flex; align-items:center; gap:5px; padding:4px 10px; border-radius:var(--r-full);
  border:1px solid var(--line); background:var(--bg-soft); color:var(--ink-faint);
  font-size:12px; cursor:pointer; transition:.15s; opacity:.7; }
.ss-opt:hover { border-color:var(--main); color:var(--pink-text); opacity:1; }
.ss-opt.on { background:var(--main-soft); border-color:var(--main); color:var(--main-deep);
  font-weight:600; opacity:1; }
.ss-opt-meta { font-size:10px; opacity:.75; }
/* 任务栏（可折叠，用户 2026-10-06 第六轮）：默认只一行（任务名 + 状态 chip）。
   展开时的详情**绝对定位浮在上层** ⇒ 不参与布局、不挤占下方控件（`.card` 是它的定位锚）。 */
.job-wrap { margin-top:8px; }
.job-head { display:flex; align-items:center; gap:6px; width:100%; text-align:left;
  border:1px solid var(--line); border-radius:var(--r-sm); padding:6px 9px;
  background:var(--bg-soft); color:var(--ink); font:inherit; font-size:12px; cursor:pointer; }
.job-head:hover { border-color:var(--main); }
.job-head .ellipsis { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.job-caret { flex:none; opacity:.6; transition:transform .15s; }
.job-head.open .job-caret { transform:rotate(180deg); }
/* 展开的详情 = 浮层：`.job-wrap` 当定位锚（relative），详情 `top:100%` 贴着头往下浮，
   **不占布局** ⇒ 下方控件一个都不动（用户：「展开时不要挤占下方控件，是浮在上层的」）。
   ⚠️ 别把 `position:absolute` 写到 `.job-wrap` 上 —— 那样整条任务栏会逃出卡片、
   跑到页面底部去（实测 top 从 520 变 1930）。 */
.job-wrap { position:relative; }
.job-wrap > .row, .job-wrap > .job-log { position:absolute; top:100%; left:0; right:0; z-index:6;
  border:1px solid var(--line); border-top:none; border-radius:0 0 var(--r-sm) var(--r-sm);
  background:var(--card); padding:7px 9px; margin:0;
  box-shadow:0 6px 16px rgba(0,0,0,.16); }
.job-wrap > .job-log { max-height:120px; overflow:auto; }
/* ⚠️ 失败原因常驻条（折叠态也显示，见模板那段的理由）：与详情浮层同一套定位，
   但染成错误色 —— 它和"运行日志"是两种东西（后者只是回显，前者要用户做决定）。
   ⚠️ 只用 tokens 里**存在**的变量（`--red-deep` / `--red-soft`）；本仓**没有**
   `--danger` / `--warn` —— 写不存在的变量会静默拿到 fallback（踩过）。 */
.job-wrap > .job-err { color:var(--red-deep); border-color:var(--red); background:var(--red-soft); }

/* 成片与封面统一为同尺寸 16:9 盒子（源都是 1920×1080，比例异常时裁切对齐） */
/* ── 产物卡：左（标题三行）｜ 右（成片 + 封面两个 16:9 框），**高度固定** ──
   用户口径（2026-11-14）：没产物时高度不许塌成一条 —— 有产物时的高度才是常态，
   所以空态也画同尺寸的虚线占位框。 */
/* 高度**不再写死**：右半的预览是 16:9（用户 2026-11-22：拉高到能完整看 16:9），
   整行高度由它按自身宽度算出来 —— 左栏与列表跟着 stretch。空态框同样 16:9，所以不塌。 */
.artifact-bar .art-body { display:flex; align-items:stretch; gap:12px; margin-top:10px; }
/* 左栏（标题/主播名/完整标题）**只占 1/4**，剩下的 3/4 全给成片 + 封面（用户 2026-11-14 口径）。
   栅格 = 44px 标签列 + 控件列（列间距 8px），三行共用同一套列 ⇒ 控件左边缘严格对齐。
   ⚠️ 竖向 **flex-start**：产物卡现在被 16:9 预览撑到 350+ 高，居中会让三行飘在中间、
   上下各空一大块（用户 2026-11-22：复制框要跟着内容高度走，别把整列撑满）。 */
.artifact-bar .art-left { display:flex; flex-direction:column; gap:10px; min-width:0; flex:0 0 25%;
  justify-content:flex-start; }
.artifact-bar .art-field { display:grid; grid-template-columns:44px minmax(0,1fr); align-items:center;
  gap:8px; flex:none; }
.artifact-bar .art-field > label { white-space:nowrap; text-align:right; }
.artifact-bar .art-field > input { min-width:0; }
/* 标题那一行 = `[同步] + 输入框`：第二列改成 flex，**44px 的 label 列一格都不动**
   （按钮若直接塞进 grid，会占掉 label 那一列、把「标题」挤到输入框位置）。 */
.artifact-bar .title-cell { display:flex; align-items:center; gap:8px; min-width:0; }
.artifact-bar .title-cell > input { flex:1 1 auto; min-width:0; }
.artifact-bar .title-sync { flex:none; }
/* 标题 vs 主播名**要有区分**：标题是主文案（字重高一档、常规字号），主播名是附加信息
   （小一号、弱色 + 浅底）；主播名打开后才升到正常色。 */
.artifact-bar .art-field-title input { font-weight:var(--fw-medium); color:var(--ink); }
.artifact-bar .art-field-name input { font-size:var(--fs-sm); color:var(--ink-dim); background:var(--bg-soft); }
.artifact-bar .art-field-name:not(.off) input { color:var(--ink); }
/* 开关长在「主播名」这三个字上：亮着 = 进标题（字前一颗主色小圆点），关掉 = 整行变灰 */
.artifact-bar .name-toggle { position:relative; padding-left:10px; cursor:pointer; user-select:none;
  color:var(--ink); border-radius:var(--r-sm); }
.artifact-bar .name-toggle::before { content:''; position:absolute; left:0; top:50%; transform:translateY(-50%);
  width:6px; height:6px; border-radius:50%; background:var(--main); transition:background var(--dur-fast) var(--ease); }
.artifact-bar .name-toggle:hover { color:var(--pink-text); }
.artifact-bar .name-toggle:focus-visible { outline:2px solid var(--main-glow); outline-offset:2px; }
.artifact-bar .art-field-name.off .name-toggle { color:var(--ink-faint); }
.artifact-bar .art-field-name.off .name-toggle::before { background:var(--line); }
.artifact-bar .art-field-name.off .name-cell { opacity:.55; }
/* 主播名一行 = 输入框 + 前/后两段（两段跟在行尾） */
.artifact-bar .name-cell { display:flex; align-items:center; gap:8px; min-width:0; }
.artifact-bar .name-cell > input { flex:1 1 auto; min-width:0; }
/* 两段控件（前/后）：照 `.tabs` 的观感，选中段用主色浅底 —— 开关关着时整块置灰不可点 */
/* ⚠️ `flex:none` 不能省：它一旦被 flex 压缩，「后」会被 `overflow:hidden` 裁掉半个字（实测） */
.artifact-bar .seg { display:inline-flex; flex:none; border:1px solid var(--line); border-radius:var(--r-sm); overflow:hidden; }
.artifact-bar .seg > button { padding:2px 9px; font-size:var(--fs-xs); background:transparent; border:0;
  color:var(--ink-dim); cursor:pointer; }
.artifact-bar .seg > button.on { background:var(--main-soft); color:var(--pink-text); font-weight:var(--fw-semi); }
.artifact-bar .seg.off { opacity:.45; }
.artifact-bar .seg > button:disabled { cursor:default; }
/* 「完整标题」= 栅格第二列（与两个输入框同一条左边缘），**高度跟着内容走**。
   ⚠️ **至少留两行**（用户口径：只给一行长标题会显示不全）：`min-height` 按两行行高算，
   超出就自然换行、再超出才滚动 —— 别用 `line-clamp` 截断。
   ⚠️ **不许 `flex:1`**（用户 2026-11-22：「这里复制框需要跟随实际的高度」）：
   以前它 grow 到产物卡满高（16:9 预览撑开后是一整块 300px 的空白虚线框）。 */
.artifact-bar .art-final-row { display:grid; grid-template-columns:44px minmax(0,1fr); gap:8px;
  flex:0 0 auto; min-height:56px; }
/* 常驻一条淡虚线边框：不点开也知道「这一整块是可点的最终标题」（只在 hover 变主色） */
.artifact-bar .pub-final { grid-column:2; margin-top:0; align-items:flex-start; flex-wrap:nowrap;
  justify-content:space-between; gap:10px; overflow:auto; min-height:56px;
  border-color:var(--line); }
.artifact-bar .pub-final:hover { border-color:var(--main); }
/* 放大 + 加粗 + 左对齐：它是这条片段最终要发出去的那句话，得比上面两个输入框醒目 */
.artifact-bar .pub-final .pub-final-text { white-space:pre-wrap; flex:1 1 auto; text-align:left;
  font-size:var(--fs-lg); font-weight:var(--fw-medium); line-height:1.35; color:var(--ink); }
.artifact-bar .pub-final.empty .pub-final-text { font-size:var(--fs-base); font-weight:var(--fw-normal);
  color:var(--ink-faint); }
/* 右下角常驻提示：平时是「单击复制」，复制成功变「已复制」（比 tooltip 可靠） */
.artifact-bar .copy-hint { flex:none; align-self:center; font-size:var(--fs-xs); color:var(--ink-faint);
  opacity:.65; transition:opacity var(--dur-fast) var(--ease); }
.artifact-bar .pub-final:hover .copy-hint { opacity:1; }
.artifact-bar .copy-hint.ok { color:var(--green-deep); opacity:1; }
/* 两栏之间那条竖线（贯穿卡片内容区） */
.artifact-bar .art-sep { flex:none; width:1px; background:var(--line); }
/* ── 右侧浮动锚点栏（用户 2026-11-22）：视频编辑 / 封面设计 / 产出 ──────────────
   固定贴在视口右缘那圈留白里（`.main` 的滚动条之外），不占布局；窄屏直接不渲染。 */
.page-anchors { position:fixed; right:14px; top:50%; transform:translateY(-50%);
  display:flex; flex-direction:column; gap:8px; z-index:40; }
.anchor-dot { position:relative; display:flex; align-items:center; justify-content:center;
  width:30px; height:30px; padding:0; border-radius:50%; border:1px solid var(--line);
  background:var(--card); color:var(--ink-faint); cursor:pointer; box-shadow:var(--shadow);
  transition:color .15s, border-color .15s, background .15s; }
.anchor-dot:hover { color:var(--pink-text); border-color:var(--main); }
.anchor-dot.on { color:var(--pink-text); border-color:var(--main); background:var(--main-soft); }
/* 文字标签只在悬停/聚焦时露出来（默认是 30px 的圆点，不挤内容） */
.anchor-label { position:absolute; right:38px; top:50%; transform:translateY(-50%);
  padding:2px 8px; border-radius:var(--r-sm); border:1px solid var(--line);
  background:var(--card); color:var(--ink); font-size:11px; white-space:nowrap;
  opacity:0; pointer-events:none; transition:opacity .12s; }
.anchor-dot:hover .anchor-label, .anchor-dot:focus-visible .anchor-label { opacity:1; }
/* 锚点目标给吸顶面包屑留出高度，别让它盖住段首标题 */
.anchor-target { scroll-margin-top:78px; }
@media (max-width:1280px) { .page-anchors { display:none; } }

/* ── 右半 = **文件夹**（用户 2026-11-22：左列表 / 右预览）─────────────────────────
   高度仍然由 `.art-body`（180px）钉住：列表自己滚，**不许**把卡片撑高、也不许塌成一条。
   宽度 = 固定宽的列表（200px）+ 1px 竖线（复用 `.art-sep`）+ 吃掉剩余的预览。 */
.artifact-bar .art-folder { display:flex; flex:1 1 auto; min-width:0; align-items:stretch; }
/* 列表：**按产出先后**从上到下（服务端已排好序，前端不再排）。
   每行 = 图标 + 文件名 + 行尾时刻（时分；日期与大小在悬停里，见 artifactMeta/artifactWhen）。
   200px 是实测定的：最长的 `vtuber-clip_1.mp4` 与 `22:54` 同时放得下。 */
.artifact-bar .art-files { flex:none; width:200px; min-width:0; position:relative;
  display:flex; flex-direction:column; gap:2px; overflow-y:auto; overflow-x:hidden; padding-right:8px; }
.artifact-bar .art-file { display:grid; grid-template-columns:auto minmax(0,1fr) auto; column-gap:6px;
  align-items:center; width:100%; text-align:left; padding:4px 6px; border:1px solid transparent;
  border-radius:var(--r-sm); background:transparent; color:var(--ink-dim); font:inherit;
  font-size:11.5px; line-height:1.45; cursor:pointer; }
.artifact-bar .art-file:hover { background:var(--bg-soft); color:var(--ink); }
.artifact-bar .art-file:focus-visible { outline:2px solid var(--main-glow); outline-offset:1px; }
/* 选中行 = 当前预览的那份（用与「主播名」开关同一套主色浅底，一眼看得出预览对应哪一行） */
.artifact-bar .art-file.on { background:var(--main-soft); border-color:var(--main); color:var(--pink-text); }
.artifact-bar .art-file-ico { align-self:center; opacity:.8; }
.artifact-bar .art-file-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
/* 行尾时刻：等宽数字 + nowrap，**别被文件名挤掉**（grid 的 auto 列天然 flex:none） */
.artifact-bar .art-file-time { font-size:10px; color:var(--ink-faint); font-variant-numeric:tabular-nums;
  white-space:nowrap; }
.artifact-bar .art-file.on .art-file-time { color:var(--pink-text); }
.artifact-bar .art-files-empty { margin:0; padding:4px 6px; font-size:11.5px; color:var(--ink-faint); }
/* 预览：选中那份（视频可播 / 封面可看）。媒体元素撑满、用 contain —— 预览要看清整张图，
   不替用户裁边；全局 `video` 规则带的 `max-height/margin-top` 在这里要压掉。 */
/* 预览 = **16:9 的框**（成片/封面都是 1920×1080，铺满即无黑边；不锁比例时会上下或左右留大片黑） */
.artifact-bar .art-preview { position:relative; flex:1 1 auto; min-width:0; aspect-ratio:16/9;
  display:flex; align-items:center; justify-content:center; }
.artifact-bar .art-preview > video, .artifact-bar .art-preview > img { display:block; width:100%; height:100%;
  max-height:none; margin:0; border-radius:var(--r-sm); background:#000; object-fit:contain; }
.artifact-bar .art-preview > .art-box { width:100%; }
/* 空态框：虚线用 `--ink-faint`（`--line` 在亮色下几乎看不见，用户会以为右边是空白） */
.artifact-bar .art-box { display:flex; align-items:center; justify-content:center; height:100%;
  min-width:0; overflow:hidden; background:#000;
  border:1px solid var(--line); border-radius:var(--r-sm); }
.artifact-bar .art-box.empty { background:transparent; border-style:dashed; border-color:var(--ink-faint);
  color:var(--ink-faint); }
/* 窄屏整块等比缩小（别让列表 + 预览把左栏的标题挤没）：列表收窄一档、**行尾时刻让位给文件名**
   （132px 高的框里能看见的行本来就少，文件名被截成 `vtuber-clip_…` 比看不到时刻更糟；
   完整时刻仍在悬停里）。 */
@media (max-width:1180px) { .artifact-bar .art-left { flex-basis:32%; }
  .artifact-bar .art-files { width:168px; }
  .artifact-bar .art-file-time { display:none; } }
/* 最终标题 = 纯文本、**单击即复制**（没有按钮）：所以必须看起来可点 —— 指针 + 悬停底色，
   别做成一行不可交互的灰字。空态（开关全关）不显示手型，文案用弱色。 */
.pub-final { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:6px;
  padding:6px 8px; border:1px dashed transparent; border-radius:var(--r-sm); cursor:pointer; }
.pub-final:hover { background:var(--bg-soft); border-color:var(--line); }
.pub-final:focus-visible { outline:2px solid var(--main-glow); outline-offset:2px; }
.pub-final.empty { cursor:default; }
.pub-final.empty .pub-final-text { color:var(--ink-faint); }
.pub-final .pub-final-text { min-width:0; word-break:break-word; }

.cover-img { width:100%; border-radius:var(--r-sm); border:1px solid var(--line); display:block; }
.thumb { width:100%; aspect-ratio:16/9; object-fit:cover; border-radius:var(--r-sm); margin-top:10px; border:1px solid var(--line); }
/* 弹幕偏移的行尾数字框（照 CoverDesigner 的 .rv-input）：常态隐形、hover/focus 现出可编辑 */
.rv-input { flex:none; width:6ch; padding:1px 3px; text-align:right; font-size:10.5px; font-family:monospace;
  background:transparent; border:1px solid transparent; border-radius:var(--r-sm); color:var(--ink); }
.rv-input:hover { border-color:var(--line); background:var(--card); }
.rv-input:focus { border-color:var(--main); box-shadow:0 0 0 3px var(--main-soft); }
.rv-input:invalid { box-shadow:none; }
.rv-input:invalid:focus { box-shadow:0 0 0 3px var(--main-soft); }
.rv-input::-webkit-outer-spin-button, .rv-input::-webkit-inner-spin-button { -webkit-appearance:none; margin:0; }
.rv-input { -moz-appearance:textfield; appearance:textfield; }
.rv-input:disabled { opacity:.5; cursor:not-allowed; }
</style>
