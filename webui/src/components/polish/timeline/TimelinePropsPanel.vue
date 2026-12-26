<template>
    <!-- 属性面板：Teleport 到页面给的挂载点。⚠️ 必须 `v-if="teleportTo"` 门控 ——
         目标在**挂载时**解析，那时子树还没进 document，直接 `:to` 会整块不渲染。 -->
    <Teleport v-if="teleportTo" :to="teleportTo">
      <!-- ⚠️ 轨道设置在页面的那一份面板里（PolishView 与它共用 `.props-host` 这一列）：
           轨道设置打开时这里整块让位，两份面板不并存（用户口径：所有轨道合并到一个属性面板）。 -->
      <div v-if="!laneOpen" class="props-panel card" @input="onPanelEdit" @change="onPanelCommit">
        <div class="row spread">
          <b>{{ panelTitle }}</b>
          <button v-if="selected || edlSelected >= 0" class="mini-btn" @click="emit('close')">关闭</button>
        </div>
        <!-- 成片段的面板（§6.3 第 ③⑤ 条）。它与源轴块的面板**互斥**共存（选成片段就清 selected）。 -->
        <template v-if="edlSelBlock">
          <div class="row spread mt-4">
            <span class="chip p">成片第 {{ edlSelBlock.index + 1 }} 段</span>
            <span class="muted small">共 {{ edlTotalSecs.toFixed(2) }}s</span>
          </div>
          <div class="edl-sum">
            成片 {{ edlSelBlock.outStartSecs.toFixed(2) }}s → {{ edlSelBlock.outEndSecs.toFixed(2) }}s
            <span class="muted">（{{ (edlSelBlock.outEndSecs - edlSelBlock.outStartSecs).toFixed(2) }}s）</span>
          </div>
          <!-- 源区间 = 这一段播源素材的哪一块。⚠️ 草稿态：改完按「应用」才写进 clips
               （与「固定落点」那条口径一致：拖控件时不该把半成品落盘）。 -->
          <div class="row">
            <div class="flex-1"><label>源起（秒）</label>
              <input type="number" step="0.01" min="0" :value="edlSpanStart" @input="startEdlSpanEdit(); edlDraftSpan.start = $event.target.value"></div>
            <div class="flex-1"><label>源止（秒）</label>
              <input type="number" step="0.01" min="0" :value="edlSpanEnd" @input="startEdlSpanEdit(); edlDraftSpan.end = $event.target.value"></div>
          </div>
          <div class="row mt-6 gap-4">
            <button class="mini-btn" :disabled="!edlDraftSpan" @click="applyEdlSpan">应用区间</button>
            <button v-if="edlDraftSpan" class="mini-btn" @click="cancelEdlSpanEdit">取消</button>
            <button class="mini-btn" title="预览跳到这一段在源时间轴上的起点" @click="edlSeekSource">定位</button>
          </div>
          <label>速率</label>
          <div class="row edl-speeds">
            <button v-for="sp in EDL_SPEEDS" :key="sp.value" class="mini-btn"
                    :class="{ selected: Math.abs(edlSelBlock.speed - sp.value) < 0.001 }"
                    :disabled="!sp.enabled" :title="sp.title"
                    @click="edlSetSpeed(edlSelBlock.index, sp.value)">{{ sp.label }}</button>
          </div>
          <!-- ⚠️ 变速**第 4 批（task-7）已接通**：画面缩段长（转译器，与 `resolve_clips` 逐值一致）、
               音轨逐段挂 `atempo`（时域伸缩，**基频不变**）。所以这里不再有置灰档 ——
               留一条说明是因为"变速到底改了什么"在界面上看不出来（块只是变宽/变窄）。 -->
          <p class="mini-hint" title="画面按 speed 缩段长、音轨按 atempo 时域伸缩（音调不变）；源素材那一段的起点不受影响">
            变速同时改画面与音轨：档速 > 1 块变窄、< 1 变宽；音调不变
          </p>
          <label>名字（可选）</label>
          <input :value="edlSelBlock.label" placeholder="例如：爆点重放"
                 @input="edlSetLabel(edlSelBlock.index, $event.target.value)">
          <!-- 转场（第 7 批 / task-10）：叠化 = 与**前一段**交叠淡化（画面跨轨重叠 +
               音轨交叉淡化）。⚠️ 成片的第一段没有"前一段"可叠，所以那一段不给按钮。 -->
          <label>入场转场</label>
          <div class="row edl-speeds">
            <button class="mini-btn"
                    :class="{ selected: !edlSelBlock.transition }"
                    :disabled="edlSelBlock.index === 0"
                    :title="edlSelBlock.index === 0
                      ? '成片第一段没有上一段可叠，只能硬切'
                      : '直接切到本段（默认）'"
                    @click="edlSetTransition(edlSelBlock.index, EDL_TRANSITION_CUT)">硬切</button>
            <button class="mini-btn"
                    :class="{ selected: edlSelBlock.transition === 'dissolve' }"
                    :disabled="edlSelBlock.index === 0"
                    :title="edlSelBlock.index === 0
                      ? '成片第一段没有上一段可叠，只能硬切'
                      : '与上一段重叠 0.5s 淡化：画面跨轨叠化、原声交叉淡化'"
                    @click="edlSetTransition(edlSelBlock.index, EDL_TRANSITION_DISSOLVE)">叠化</button>
          </div>
          <!-- ⚠️ 行内文案按仓里的预算（≤20 字）压过：28 字那条拆成"行内说是什么 + title 说条件" -->
          <p class="mini-hint" title="叠化 = 画面把本段挪到上层、用 0.5s 不透明度淡入盖住上一段；原声在同一窗口里交叉淡化；过短的段会自动退回硬切">
            叠化：重叠 0.5s 淡化
          </p>
          <div class="row spread mt-6 small">
            <span class="muted">来源</span>
            <span class="chip" :class="edlSelBlock.sourceKind === 'asset' ? 'warn' : 'n'">{{ edlSelBlock.sourceLabel }}</span>
          </div>
          <p class="mini-hint" title="块与块首尾相接：源时间上不连续的地方，在成片里就是一次跳切">块首尾相接 = 跳切</p>
          <div class="row mt-8">
            <button class="mini-btn" @click="edlDuplicate(edlSelBlock.index)">重放一次</button>
            <button class="mini-btn danger" @click="edlDelete(edlSelBlock.index)">删除</button>
            <span class="muted small ml-auto">{{ saveText }}</span>
          </div>
        </template>
        <div v-else-if="!selected" class="props-empty muted small">点时间轴上的块，在这里改属性</div>
        <template v-else-if="selItem">
          <!-- ── 标配：开始 / 结束 / 入点 / 出点 / 定位（所有类型都有） ── -->
          <div class="row">
            <div class="flex-1"><label>开始（秒）</label>
              <input v-model.number="selStartModel" type="number" step="0.01" min="0"></div>
            <div class="flex-1"><label>结束（秒）</label>
              <input v-model.number="selEndModel" type="number" step="0.01" min="0"></div>
          </div>
          <div class="row mt-6 gap-4">
            <!-- ⚠️ 标签只留两字（2026-10-15 用户口径：「整合为一行」+「设为」删去）：
                 完整说法在 title 里。写成「设为入点/设为出点」时五颗按钮在 266px 里会折成两行。 -->
            <button class="mini-btn" title="把「开始」设为当前播放时间" @click="setInPoint">入点</button>
            <button class="mini-btn" title="把「结束」设为当前播放时间" @click="setOutPoint">出点</button>
            <button class="mini-btn" title="预览跳到这个块的开始" @click="seekToStart">定位</button>
            <button v-if="canSplit" class="mini-btn" title="从当前播放时间拆成两块" @click="splitSelected">拆分</button>
            <!-- 「复制」按钮**已删**（2026-10-15 用户口径「不需要复制」）：只被它用的 duplicateSelected 一并删了。
                 要复制一条事件的做法仍是"新建一条再改时间"（新建同样打 manual 标记、不被后处理改写）。 -->
          </div>
          <!-- 贴纸/运镜的时间：手工改过之后后处理就不动它了，这里给状态与回退口 -->
          <div v-if="MANUAL_TYPES.includes(selItem.type)" class="manual-row mt-4">
            <span class="chip" :class="selItem.manual ? 'p' : 'n'">{{ selItem.manual ? '手动' : '自动对齐' }}</span>
            <span class="muted small">{{ selItem.manual
              ? '后处理不改写它'
              : '后处理会吸附到最近字幕' }}</span>
            <button v-if="selItem.manual" class="mini-btn" title="交回自动处理：下一次后处理会把它吸附到最近字幕（数量超出额度时也可能被抽稀）" @click="followSubtitles">跟随字幕</button>
          </div>

          <!-- ── 类型专属 ── -->
          <template v-if="selected.kind === 'seg'">
            <label>备注</label>
            <input v-model="selItem.note" placeholder="分段备注">
            <!-- §8 叙事角色：**只读展示**。
                 以前这个字段在界面上**完全看不见** —— 而它并不只是个标签：
                 ① LLM 按它选配方（`hook` = 钩子、`punch` = 爆点/名场面，见 llm/segment.rs 的 match）；
                 ② `process` 的 Step 1g 守卫按它纠偏（`enforce_narrative_shape`：hook 至多一段、
                    punch 至少一段）。
                 ⇒ 用户看得到"这一段被当成什么角色"，才解释得通"为什么这段特效多、那段几乎没动"。
                 ⚠️ **不做成可编辑下拉**：手工改 role 会让它和 LLM 的配方、守卫的假设脱节，
                    而这两者都不是即时重算的 —— 那会造出一个"改了没反应"的控件。
                    要改就重跑 LLM（那本来就是 role 的生产者）。 -->
            <label title="叙事角色：由 LLM 判定，决定这一段的特效配方与守卫规则。要改请重跑 LLM 剪辑">叙事角色</label>
            <div class="role-readonly" :title="roleHint">{{ roleLabel }}</div>
            <!-- ⚠️ 这个标签以前写作「情绪」——**名字是错的**，会让人以为它背后是 §10 的情绪轨道。
                 它绑的是 `fx`（**演出密度**）：`low/med/high` 决定这一段塞多少特效/音效。
                 真正的情绪轨道是 `process` 算出来的 `data/emotion.json`（观众情绪），
                 与这里**没有关系**，而且它**目前还没有界面**。
                 ⇒ 标签照实写「演出密度」；混用「情绪」会让两件事互相冒名。 -->
            <label>演出密度</label>
            <select v-model="selItem.fx">
              <option value="low">low · 安静叙述</option>
              <option value="med">med · 日常</option>
              <option value="high">high · 爆点</option>
            </select>

            <!-- 最近一次 LLM 生成：这一段成/败 + 只重做这一段。
                 整片重做很贵（一次 LLM 调用一段），而且限流时总会有一两段落空；
                 以前失败**完全不可见**，用户只看到"这段 20 秒没事件"。 -->
            <div class="seg-gen mt-6">
              <div class="row spread small">
                <span class="muted">上次生成</span>
                <span v-if="!segGen(selected.si)" class="chip n">无记录</span>
                <span v-else-if="segGen(selected.si).ok" class="chip p">成功 · {{ segGen(selected.si).events }} 条</span>
                <span v-else class="chip warn">失败</span>
              </div>
              <div v-if="segGen(selected.si) && !segGen(selected.si).ok" class="mini-hint">
                {{ segGen(selected.si).reason || '没有产出事件' }}（这一段的事件保持原样，没被清空）
              </div>
              <div v-else-if="llmStatus && llmStatus.ts" class="muted small mt-4">
                整片最近一次：{{ llmStatus.ok }}/{{ llmStatus.total }} 段成功 · {{ fmtTs(llmStatus.ts) }}
              </div>
              <button class="mini-btn mt-6 w-full jc-center"
                      :disabled="reprocessBusy"
                      title="只重新生成这一段的事件（其余分段、筛选词/高亮词都不动）；失败会保留该段原事件"
                      @click="emit('redo-segment', selected.si)">
                <Icon name="sparkles" :size="11" /> 只重做本段事件
              </button>
            </div>

            <!-- ⚠️⚠️ **「系统做得对吗」整块已删**（2026-10-15 用户口径）。
                 它把 `polish.toml` 的 `[[decisions]]` 原样铺在分段属性里 —— 三行说明
                 （"首段补了一条 0.5s 的黑场淡入" / "往后改/删都归你" /
                 "后处理每次重跑都会重算这些理由"）全是**给开发者看的**，
                 而且**只读**（改它没有任何效果）。用户的原话是这一长串要删掉。
                 ⚠️ `[[decisions]]` 这个**数据**还在（`process` 仍写、仍是排障凭据），
                     删的只是**界面上的展示**。要再看就走 `polish.toml` 或日志。
                 ⚠️ 别把它挪到别处再挂出来 —— 用户的判断是"这类信息不该出现在编辑器里"。 -->
          </template>

          <template v-else-if="selected.kind === 'sub'">
            <label>字幕内容</label>
            <textarea v-model="selItem.text" rows="2"></textarea>
          </template>

          <template v-else-if="selected.kind === 'event'">
            <!-- 类型由所在轨道决定：只有「视觉特效」轨道有 11 个细分类型可换，
                 其余轨道（运镜/贴纸/覆盖层/音效）在这里只读展示 —— 想换类型就删掉重加。 -->
            <template v-if="isFxType(selItem.type)">
              <label>特效类型</label>
              <select :value="selItem.type" @change="changeEventType($event.target.value)">
                <option v-for="t in FX_TYPES" :key="t" :value="t">{{ TYPE_LABELS[t] }}（{{ t }}）</option>
              </select>
            </template>
            <div v-else class="type-ro">
              <span class="muted small">类型</span>
              <!-- ⚠️⚠️ **`element` 不显示词汇表那句「元素（文字 / 贴纸）」**（2026-10-15 用户口径：
                   「因为元素(原文字+贴纸)已分离，请查找元素相关文案进行修改」）。
                   轨道分家之后，"元素"这个**类别**在界面上已经不存在了 —— 用户看到的
                   只有「文字」和「贴纸」两类。再显示"元素（文字 / 贴纸）"，等于把
                   **已经合并掉的两个东西又并成一个名字**摆在他面前。
                   ⇒ element 事件按它**真实的 `kind`** 显示「文字」或「贴纸」（认不出就照实说）。
                   ⚠️ 别改 `spec/effects.json` 的 `label` —— 那是**词汇表/文档**用的
                      （`docs/polish-events-reference.md` 等按它生成），这里只改**界面**口径。 -->
              <template v-if="selItem.type === 'element'">
                <b>{{ elementKindOf(selItem) === 'text' ? '文字'
                     : elementKindOf(selItem) === 'sticker' ? '贴纸'
                     : '认不出的类型' }}</b>
                <!-- ⚠️⚠️ **这里只回显 `kind`，不再写 `element · <kind>`**（2026-10-15）。
                     ① `element` 是**磁盘上的载体名**（两条泳道共用 `type:"element"`），不是界面类别名 ——
                        把它摆在「文字 / 贴纸」后面，等于又用一个合并名把刚分开的两样捆回去
                        （与上面那条「不显示词汇表那句」同一条口径）。
                     ② mono 位**保留**：与其它类型「中文名 + 原始值」的形状一致（如「运镜 camera」），
                        只是元素这里的原始值是 `kind` —— `element` 对两种都成立、没有信息量。
                     ⚠️ 判据 `scripts/check-editor-lane-split.mjs` ⑥ 钉着这一行。 -->
                <span class="muted small mono">{{ selItem.kind || '(空)' }}</span>
              </template>
              <template v-else>
                <b>{{ TYPE_LABELS[selItem.type] || selItem.type }}</b>
                <span class="muted small mono">{{ selItem.type }}</span>
              </template>
            </div>

            <!-- 运镜 -->
            <template v-if="selItem.type === 'camera'">
              <!-- ⚠️⚠️ **「运镜过渡」是接缝，不是块内逻辑**（2026-11-21 用户口径：
                   「方式改为运镜过渡，是作用于前后两个运镜块的过渡而不是块内的运镜逻辑」）。
                   它只决定**这一块的起点是怎么来的** —— 从上一块落下的位置**平滑推过来**
                   （0.6s / 推进速度档位）还是**瞬间硬切到位**；块内「起点 → 终点」那段位移
                   跟它无关（铺满整块）。旧文案「方式 = 平滑运镜（0.6s 推移）」会被读成
                   "这一块自己推 0.6 秒"，正是要修的那个误解。 -->
              <label title="这一块怎么从上一块的落点接过来：平滑推过去 / 瞬间切过去。块内「起点→终点」不受它管">运镜过渡</label>
              <select :value="selItem.cut ? 'cut' : 'smooth'" @change="selItem.cut = $event.target.value === 'cut'">
                <option value="smooth">平滑（从上一块推过来）</option>
                <option value="cut">硬切（瞬间到位）</option>
              </select>
              <!-- 运镜速度（§16）：只在**平滑**下有意义 —— 硬切本来就是 0 秒，
                   同时写以 cut 为准（转译器与模板都这么判）。所以硬切时置灰、并写明原因，
                   而不是让它看着能点、点了没反应。 -->
              <label :title="selItem.cut ? '硬切没有过渡，速度不起作用' : '接缝过渡的快慢（上一块落点 → 本块起点）'">推进速度</label>
              <select
                :value="selItem.speed || 'med'"
                :disabled="selItem.cut === true"
                @change="setCameraSpeed(selItem, $event.target.value)"
              >
                <option value="med">默认（跟镜头时长）</option>
                <option value="snap">极快（0.1s，像怼上去）</option>
                <option value="fast">较快（0.25s）</option>
                <option value="slow">缓慢（1.5s）</option>
              </select>
              <label>景别</label>
              <select :value="selItem.zoom" @change="setZoom(selItem, $event.target.value)">
                <option value="远">远（画中画）</option>
                <option value="中">中景</option>
                <option value="近">近景</option>
                <option value="特写">特写（怼脸）</option>
              </select>
              <!-- 手持摇摆：运镜的附加变种，门槛只在近景（用户定的口径）。
                   关掉即删字段（保持配置干净）；景别改离近景由 setZoom 顺带剥掉。 -->
              <label class="ck-row" :title="selItem.zoom === '近' ? '叠加在运镜上的持续摇摆' : '只在近景可用'">
                <input type="checkbox" :checked="selItem.handheld === true" :disabled="selItem.zoom !== '近'"
                       @change="setHandheld(selItem, $event.target.checked)">
                手持摇摆
              </label>
              <!-- ============ 位置：**起点 / 终点**（2026-11-21 用户口径）============
                   ⚠️⚠️ 旧文案是「聚焦 / 移到」，读起来像两件不同的事 —— 其实**是同一个概念
                   的两个端点**（都是一次「把画面中心放到哪儿」）。用户口径：「聚焦和移到应该是
                   一个意思，改变成始和终的概念」。

                   ⚠️ **终点默认「不移动」**：不写 anchor_to、或写成与起点同一个 ⇒ 后处理会把
                   to_origin 清掉、这一块**整块静止**（用户口径「如果开始和终止位置相同那就默认
                   不操作终止位置的行为，不然可能会有乱动的可能」）。

                   ⚠️ 这两栏写的是**意图**（anchor / anchor_to）；真正的坐标是后处理解析出来的
                   origin / to_origin，面板不显示（spec/effects.json 里 panel: false）。 -->
              <div class="row">
                <div class="flex-1">
                  <label title="这一块开始时画面中心在哪">起点</label>
                  <select :value="selItem.anchor || ''" @change="setEvField(selItem, 'anchor', $event.target.value)">
                    <option value="">（不指定）</option>
                    <option value="liver">主播</option>
                    <option value="danmaku">弹幕</option>
                    <option value="sticker">贴纸</option>
                    <option value="center">画面中央</option>
                  </select>
                </div>
                <div class="flex-1">
                  <label title="这一块结束时画面中心在哪；与起点相同就整块不动">终点</label>
                  <select :value="selItem.anchor_to || ''" @change="setEvField(selItem, 'anchor_to', $event.target.value)">
                    <option value="">不移动（同起点）</option>
                    <option value="liver">主播</option>
                    <option value="danmaku">弹幕</option>
                    <option value="sticker">贴纸</option>
                    <option value="center">画面中央</option>
                  </select>
                </div>
              </div>
              <p v-if="cameraStaysStill(selItem)" class="mini-hint">
                起点与终点相同 ⇒ 这一块不动，终点不生效。
              </p>
              <!-- 荷兰角（地平线倾斜）：`tilt` 一直是**活的**字段（出片模板 `cam.tilt` 与转译器
                   `dutchFrames` 都在消费它），但此前是靠"自动派生"冒出来的**裸控件** ——
                   没有标签、没有区间提示，用户不知道那几个数字框是干什么的。
                   ⚠️ 旧注释一度说"转译器不读它"，**已过期**；别再据此把它藏掉。
                   ⚠️ 单位是**度**，正=顺时针倾斜；0 = 水平。 -->
              <label>地平线倾斜（{{ Number(selItem.tilt ?? 0) }}°）</label>
              <div class="pos-row">
                <input class="pos-range" type="range" min="-15" max="15" step="0.5"
                       :value="Number(selItem.tilt ?? 0)"
                       title="荷兰角：负=逆时针，正=顺时针；0 = 水平"
                       @input="selItem.tilt = Number($event.target.value)">
                <input class="pos-num" type="number" min="-15" max="15" step="0.5"
                       :value="Number(selItem.tilt ?? 0)"
                       @change="selItem.tilt = Number($event.target.value)">
              </div>
              <!-- 其余专用块没覆盖的字段（新增字段时它们自动出现，不用改这里 —— 见 `autoFields` 的口径）。
                   ⚠️ skip 表要与上面手写的控件逐一对应，否则那个字段**出两遍**（判据 ㉜）。 -->
              <template v-for="f in autoFields('camera', ['cut', 'speed', 'zoom', 'handheld', 'anchor', 'anchor_to', 'tilt'])" :key="f.name">
                <FieldControl :ev="selItem" :f="f" />
              </template>
            </template>

            <!-- 贴纸：行递进三段（包 → 分类 → 贴纸），见 polish/StickerPicker.vue -->
            <!-- 统一视觉元素：kind 分派 text / sticker -->
            <template v-else-if="selItem.type === 'element'">
              <!-- **逐块手动落点**（改落点与恢复自动**同一行**，用户口径 2026-10-17）：点「改落点」→ 预览上拖动 →「保存落点」才生效。 -->
              <div class="row mt-4 gap-6">
                <button v-if="!manualPick" class="mini-btn flex-1 jc-center"
                        title="在预览上拖动这一块的位置（草稿态，保存后才落盘）" @click="startManualPick">改落点</button>
                <div v-if="manualPick" class="mono small">{{ manualDraftPct }}</div>
                <button v-if="evManualPos" class="mini-btn" title="清掉手动落点，交回自动（安全区算法）"
                        @click="clearManualPos">恢复自动</button>
              </div>
              <div v-if="manualPick" class="row mt-4 gap-6">
                <button class="mini-btn primary" title="把这一块的中心定在这个位置（写入 manual_pos）"
                        @click="saveManualPos">保存落点</button>
                <button class="mini-btn" @click="cancelManualPick">取消</button>
              </div>
              <!-- ---- ⚠️⚠️ **「元素种类」下拉已删除**（2026-10-14）----
                   用户口径：「**前端编辑器也要分离**」。

                   那个下拉存在的唯一理由是"元素轨同时装两种东西"——
                   用户加完还得在这儿**再声明一次**它是什么。现在**轨道已经分开了**
                   （「文字」轨 / 「贴纸」轨），而泳道归属**就是**那个声明
                   ⇒ 再问一遍是多余，而且**允许把一条贴纸改成文字**会让它
                   悄悄换到另一条轨上（用户没有要求过这种能力）。

                   ⚠️ `setElementKind` **保留**（下面还有 `addElementAt` 在用，
                      而且判据 `check-*` 也钉着它的载荷切换口径）—— 只是**面板里不再暴露**。
                   ⚠️ kind 认不出时（`⚠` 那一支）**照实显示**，别默认成文字。 -->
              <template v-if="elementKindOf(selItem) === 'unknown'">
                <!-- ⚠️ 标签**不再叫「元素种类」**（2026-10-15）：轨道已经分家
                     （文字轨 / 贴纸轨），"种类"由**轨道**决定、面板里根本没有这个选择器了。
                     这一支是**数据完好性提示**（kind 认不出 ⇒ 不知道该按文字还是贴纸渲染），
                     叫回「元素种类」会让用户去找一个不存在的下拉。 -->
                <label>识别不了的类型</label>
                <div class="muted small">⚠ 认不出的 kind：{{ selItem.kind || '(空)' }}（按原样保留）</div>
              </template>

              <!-- ⚠️ **文字支已删除**（2026-10-20 用户口径「算了，删除文字层吧」）：文字层整条退役，
                   编辑器不再提供创建/编辑入口（含排版轴下拉与角度滑杆）。贴纸支一动没动。 -->
              <template v-else-if="elementKindOf(selItem) === 'sticker'">
                <StickerPicker :lib="stickerLib" :lib-error="stickerLibError" :pid="pid" :dir="dir"
                               :pack="selItem.text || ''" :tag="selItem.sticker_tag || ''"
                               :name="selItem.name || ''" :source="selItem.source || ''"
                               @pick="onStickerPick" @retry-lib="loadPickers" />
              </template>
              <!-- ============ 位置（X / Y **滑杆**）============
                   ⚠️⚠️ **只有手动改过才写盘**（2026-10-15）：留空 = 不设 = 由后处理按安全落点算
                   （贴纸 Step 2b / 文字 Step 1d3）。这是**唯一**能手动钉住单个元素位置的地方，
                   而"不设"必须保持默认 —— 一写值就把该元素从自动落点里摘出来。
                   ⚠️ 文案用「自动 / 手动」，别用「清除」：它表达的是"不指定"而不是"清掉某种效果"。
                   ⚠️ 两个载体的 `x`/`y` 类型不同（`Element` 是 `Option<String>`、`Sticker` 是
                      `String`）—— 这里只在 element 支出现，写值一律走 `setElementPos`。 -->
              <div class="row spread">
                <label class="pos-lbl">位置</label>
                <button v-if="hasElementPos(selItem)" class="mini-btn"
                        title="改回自动落点（后处理按人物/字幕/弹幕避让算）"
                        @click="clearElementPos()">自动</button>
                <span v-else class="muted small">自动落点</span>
              </div>
              <div class="pos-row">
                <span class="pos-tag">X</span>
                <input class="pos-range" type="range" min="0" max="100" step="0.5"
                       :value="posSlider(selItem.x)"
                       title="横向 0~100%（0 贴左 / 100 贴右）"
                       @input="setElementPos('x', $event.target.value)">
                <input class="pos-num" type="number" min="0" max="100" step="1"
                       :value="pctOf(selItem.x)" placeholder="—"
                       title="也可以直接填数字（0~100）"
                       @change="setElementPos('x', $event.target.value)">
              </div>
              <div class="pos-row">
                <span class="pos-tag">Y</span>
                <input class="pos-range" type="range" min="0" max="100" step="0.5"
                       :value="posSlider(selItem.y)"
                       title="纵向 0~100%（0 贴上 / 100 贴下）"
                       @input="setElementPos('y', $event.target.value)">
                <input class="pos-num" type="number" min="0" max="100" step="1"
                       :value="pctOf(selItem.y)" placeholder="—"
                       title="也可以直接填数字（0~100）"
                       @change="setElementPos('y', $event.target.value)">
              </div>
              <div class="hint">拖动即钉住这一条，不再自动避让。点「自动」交回给后处理。</div>

              <!-- 词汇表里专用块没覆盖的字段（文字/贴纸各自还有几个）。
                   ⚠️⚠️ **skip 表必须与上面专用块真正渲染的字段逐一对应**（2026-10-15 用户报
                   「一堆冗余参数」）：文字支在上面已经渲染了 `style_anim` / `transition_anim` /
                   `effect_anim` / `layout_angle_deg`（排版/过渡/动效三轴 + 角度），
                   而这张表**漏了这四个** ⇒ `autoFields` 把它们**又渲染一遍**，
                   面板上是「排版/过渡/动效」各出两遍。
                   ⚠️ 判据：`check-layout-invariants.mjs` ㉜ 会**算**这张表与专用块的差集，
                      漏一个就红（别再靠人眼对）。 -->
              <template v-for="f in autoFields(selItem.type, ELEMENT_DEDICATED)" :key="f.name">
                <FieldControl :ev="selItem" :f="f" />
              </template>
            </template>

            <template v-else-if="selItem.type === 'sticker'">
              <!-- **逐块手动落点**（改落点与恢复自动**同一行**，用户口径 2026-10-17）：点「改落点」→ 预览上拖动 →「保存落点」才生效。 -->
              <div class="row mt-4 gap-6">
                <button v-if="!manualPick" class="mini-btn flex-1 jc-center"
                        title="在预览上拖动这一块的位置（草稿态，保存后才落盘）" @click="startManualPick">改落点</button>
                <div v-if="manualPick" class="mono small">{{ manualDraftPct }}</div>
                <button v-if="evManualPos" class="mini-btn" title="清掉手动落点，交回自动（安全区算法）"
                        @click="clearManualPos">恢复自动</button>
              </div>
              <div v-if="manualPick" class="row mt-4 gap-6">
                <button class="mini-btn primary" title="把这一块的中心定在这个位置（写入 manual_pos）"
                        @click="saveManualPos">保存落点</button>
                <button class="mini-btn" @click="cancelManualPick">取消</button>
              </div>
              <StickerPicker :lib="stickerLib" :lib-error="stickerLibError" :pid="pid" :dir="dir"
                             :pack="selItem.keyword || ''" :tag="selItem.sticker_tag || ''"
                             :name="selItem.name || ''" :source="selItem.source || ''"
                             @pick="onStickerPick" @retry-lib="loadPickers" />
            </template>

            <!-- 覆盖层 -->
            <template v-else-if="selItem.type === 'overlay'">
              <label>覆盖类型</label>
              <select v-model="selItem.overlay_type" @change="onOverlayTypePick(selItem, $event.target.value)">
                <option v-for="o in OVERLAY_TYPES" :key="o.value" :value="o.value">{{ o.label }}</option>
              </select>
              <template v-if="selItem.overlay_type === 'gradient'">
                <div class="row">
                  <div class="flex-1"><label>起色</label>
                    <input type="color" :value="gradientColor(selItem, 0)" @input="setGradientColor(selItem, 0, $event.target.value)"></div>
                  <div class="flex-1"><label>终色</label>
                    <input type="color" :value="gradientColor(selItem, 1)" @input="setGradientColor(selItem, 1, $event.target.value)"></div>
                </div>
                <p v-if="!(selItem.colors && selItem.colors.length >= 2)" class="mini-hint" title="按「该色 → 透明」渲染；改动任一色档即成为两档渐变">
                  未设色档，按单色渐变渲染
                </p>
                <label>形状</label>
                <select v-model="selItem.shape">
                  <option value="linear">线性（左上 → 右下）</option>
                  <option value="radial">径向（中心实、边缘淡出）</option>
                </select>
                <!-- 渐变角度：**只对线性有意义**（径向没有方向）。
                     它此前是"自动派生"冒出来的裸控件（没有标签、没有条件），
                     与 `形状` 的关系看不出来 —— 现在是它的下一行、并只在 linear 时出现。
                     ⚠️ 单位口径：界面 0=向上、顺时针（CSS 约定）；转译器按 `base = css − 90` 换算，
                        别在这里自己减 90（那会减两遍）。 -->
                <template v-if="selItem.shape !== 'radial'">
                  <label>角度</label>
                  <div class="pos-row">
                    <input class="pos-range" type="range" min="0" max="360" step="1"
                           :value="Number(selItem.angle ?? 135)"
                           title="渐变方向：0=向上，顺时针"
                           @input="selItem.angle = Number($event.target.value)">
                    <input class="pos-num" type="number" min="0" max="360" step="1"
                           :value="Number(selItem.angle ?? 135)"
                           @change="selItem.angle = Number($event.target.value)">
                  </div>
                </template>
              </template>
              <!-- 淡入 / 淡出：整块就是过渡本身（遮罩由全遮线性化到全透，反向同理），
                   所以这一档没有形状，颜色缺省就是黑色 -->
              <template v-else-if="isOverlayFade(selItem)">
                <label>颜色</label>
                <input type="color" :value="hexOf(selItem.color, '#000000')" @input="selItem.color = $event.target.value">
                <p class="mini-hint">整块时长＝渐变时长，拖右缘改。</p>
              </template>
              <template v-else>
                <label>颜色</label>
                <input type="color" :value="hexOf(selItem.color)" @input="selItem.color = $event.target.value">
              </template>
              <label>不透明度（{{ selItem.opacity ?? 1 }}）</label>
              <input v-model.number="selItem.opacity" type="number" step="0.05" min="0" max="1">
              <template v-for="f in autoFields('overlay', ['overlay_type', 'shape', 'color', 'colors', 'opacity', 'angle'])" :key="f.name">
                <FieldControl :ev="selItem" :f="f" />
              </template>
            </template>

            <!-- 纯音效 -->
            <template v-else-if="selItem.type === 'sfx'">
              <label>音效</label>
              <SfxPicker :entries="sfxEntries" :value="selItem.name || ''" @pick="selItem.name = $event" />
              <label>音量（{{ selItem.volume ?? 0.3 }}）</label>
              <input v-model.number="selItem.volume" type="number" step="0.05" min="0" max="2">
            </template>

            <!-- 瞬时特效 -->
            <template v-else>
              <template v-if="INTENSITY_TYPES.includes(selItem.type)">
                <label>强度（{{ selItem.intensity ?? 14 }}）</label>
                <input v-model.number="selItem.intensity" type="number" step="1" min="0">
              </template>
              <template v-if="COLOR_TYPES.includes(selItem.type)">
                <label>颜色</label>
                <input type="color" :value="hexOf(selItem.color)" @input="selItem.color = $event.target.value">
              </template>
            </template>

            <!-- 所有带 sfx 引用的事件：配声 -->
            <template v-if="SFX_CAPABLE.includes(selItem.type)">
              <label>配声（可选）</label>
              <SfxPicker :entries="sfxEntries" :value="selItem.sfx || ''" placeholder="筛选音效…"
                         @pick="selItem.sfx = $event || undefined" />
              <label>配声音量（{{ selItem.sfx_volume ?? 0.2 }}）</label>
              <input v-model.number="selItem.sfx_volume" type="number" step="0.05" min="0" max="2">
            </template>

            <!-- ⚠️⚠️ **兜底块**：上面每个专用块都只渲染它自己那几个字段，
                 而「这个类型在词汇表里还有哪些字段没人渲染」**只有这里知道**。
                 删掉它 = 那些字段从界面上**整类消失**（用户看不见、也改不了），
                 而且**不报错** —— 判据 ㉛ ② 钉着这一块。
                 ⚠️ 只传 type、**不传 skip**：专用块已渲染的字段由 `DEDICATED_FIELDS`
                    与各自的 skip 表挡掉（两者的并集 = 面板真正手写的那些）。 -->
            <!-- ⚠️⚠️⚠️ **兜底块只许给"没有专用支"的类型兜底**（2026-10-15 二次修）

                 它存在的**唯一理由**是：新加的字段类型若还没有专用块，也不至于在面板上消失。
                 而**有任何专用支的类型**，上面那支已经把它的字段渲染过了 —— 再跑一遍 `autoFields`
                 就是**每个字段出两遍**。

                 ⚠️ 第一版只排除了 `element`（那是我当时在改的那个类型），于是**别的类型照旧重复**。
                    用户当场贴出运镜面板：手写的「方式/推进速度/景别/手持摇摆/聚焦/移到」
                    下面又原样列出 `zoom 中 / anchor liver / anchor_to / cut / handheld / speed / tilt` ——
                    **每个都是一遍**。实测同病的还有 `overlay`（5 个字段）。
                    ⚠️ 教训：**"这个类型有专用支吗"要按全集判，不是按手头这一个判** ——
                       当时我要是问一句"还有谁有专用支"，就不会只修 element。

                 ⚠️ 判别依据 = `hasDedicatedBranch`（有专用支的类型**必须**与模板里的
                    `selItem.type === '…'` 分支逐一对应，判据 ㉞ 会算差集）。
                 ⚠️ 别退回去写成 `!== 'element' && !== 'camera' && …` 的硬编码长串：
                    下次加一个专用支的人**必然忘记同步它**，而症状是静默的重复渲染。 -->
            <template v-if="!hasDedicatedBranch(selItem.type)"
                      v-for="f in autoFields(selItem.type)" :key="'auto-' + f.name">
              <FieldControl :ev="selItem" :f="f" />
            </template>
          </template>

          <div class="row mt-8">
            <button class="mini-btn danger" @click="deleteSelected">删除</button>
            <span class="muted small ml-auto">{{ saveText }}</span>
          </div>
        </template>
      </div>
    </Teleport>
</template>

<script setup>
import { computed, h, defineComponent } from 'vue'
import Icon from '../../Icon.vue'
import StickerPicker from '../StickerPicker.vue'
import SfxPicker from '../SfxPicker.vue'

// S6 拆巨石：时间轴属性面板（原 TimelineEditor.vue 的 Teleport 面板整块搬出）。
// 父级按**同名 props** 传入全部状态与动作；两个可写时间（selStart / selEnd）走 update: 事件。
const props = defineProps(["COLOR_TYPES","EDL_SPEEDS","EDL_TRANSITION_CUT","EDL_TRANSITION_DISSOLVE","ELEMENT_DEDICATED","FX_TYPES","INTENSITY_TYPES","MANUAL_TYPES","OVERLAY_TYPES","SFX_CAPABLE","TYPE_LABELS","applyEdlSpan","autoFields","cameraStaysStill","canSplit","cancelEdlSpanEdit","cancelManualPick","changeEventType","clearElementPos","clearManualPos","deleteSelected","dir","edlDelete","edlDraftSpan","edlDuplicate","edlSeekSource","edlSelBlock","edlSelected","edlSetLabel","edlSetSpeed","edlSetTransition","edlSpanEnd","edlSpanStart","edlTotalSecs","elementKindOf","evManualPos","fmtTs","followSubtitles","gradientColor","hasDedicatedBranch","hasElementPos","hexOf","isFxType","isOverlayFade","laneOpen","llmStatus","loadPickers","manualDraftPct","manualPick","onOverlayTypePick","onPanelCommit","onPanelEdit","onStickerPick","panelTitle","pctOf","pid","posSlider","reprocessBusy","roleHint","roleLabel","saveManualPos","saveText","seekToStart","segGen","selEnd","selItem","selStart","selected","setCameraSpeed","setElementPos","setEvField","setGradientColor","setHandheld","setInPoint","setOutPoint","setZoom","sfxEntries","splitSelected","startEdlSpanEdit","startManualPick","stickerLib","stickerLibError","teleportTo"])
const emit = defineEmits(['close', 'redo-segment', 'update:selStart', 'update:selEnd'])

// 父级的 selStart / selEnd 是 computed（带夹取与写盘）；子组件只转发新值。
const selStartModel = computed({ get: () => props.selStart, set: (v) => emit('update:selStart', v) })
const selEndModel = computed({ get: () => props.selEnd, set: (v) => emit('update:selEnd', v) })

/** 字段该用哪种控件。显式 `ui` 优先，其次按类型串猜（`Option<f64>` → number）。 */
function controlKind(f) {
  const t = String(f.type || '')
  if (f.ui === 'switch' || t === 'bool') return 'switch'
  if (f.ui === 'select' || Array.isArray(f.enum)) return 'select'
  if (t.includes('f64')) return 'number'
  return 'text'
}

// ⚠️ 用 `defineComponent` + 渲染函数写：同一字段要在两种布局里出（bool 走紧排行、
//    其余走 label+控件），写成模板会散成十几个 `v-if` 分支。
const FieldControl = defineComponent({
  name: 'FieldControl',
  props: { ev: { type: Object, required: true }, f: { type: Object, required: true } },
  setup(props) {
    // ⚠️ **空串要写 `undefined` 而不是 `''`**：字段多是 `Option<...>` + `skip_serializing_if`，
    //    写空串会被 serde 读成 `Some("")`，而那正是「无法识别」那个报错的源头。
    const write = (v) => { props.ev[props.f.name] = v === '' ? undefined : v }
    return () => {
      const f = props.f
      const cur = props.ev[f.name]
      const kind = controlKind(f)
      const label = h('label', f.label || f.name)
      if (kind === 'switch') {
        return h('label', { class: 'fld-bool' }, [
          h('input', {
            type: 'checkbox',
            checked: cur === true,
            onChange: (e) => { props.ev[f.name] = e.target.checked }
          }),
          ' ' + f.name
        ])
      }
      if (kind === 'select') {
        return [label, h('select', {
          value: cur ?? f.default ?? '',
          onChange: (e) => write(e.target.value)
        }, [
          h('option', { value: '' }, '（缺省）'),
          ...(f.enum || []).map((v) => h('option', { value: v }, v))
        ])]
      }
      if (kind === 'number') {
        const shown = cur ?? f.default ?? '缺省'
        return [
          h('label', `${f.name}（${shown}）`),
          h('input', {
            type: 'number',
            value: cur ?? '',
            min: f.min ?? undefined,
            max: f.max ?? undefined,
            step: f.step ?? 0.05,
            onInput: (e) => write(e.target.value === '' ? '' : Number(e.target.value))
          })
        ]
      }
      return [label, h('input', { type: 'text', value: cur ?? '', onChange: (e) => write(e.target.value) })]
    }
  }
})
</script>

<style scoped>

/* §8 叙事角色的**只读**展示（不是输入框）：样式做成"一行文字"而不是控件，
   免得用户以为它能点/能改（它确实不能 —— 见模板注释里的理由）。 */
.role-readonly { font-size:12px; color:var(--ink-dim); background:var(--bg-soft);
  border:1px solid var(--line-soft); border-radius:6px; padding:4px 8px; cursor:default; }

.edl-badge.asset { background:#fde68a; color:#7c4a03; font-weight:700; }

/* 面板里的成片摘要行 + 速率档位 */
.edl-sum { margin-top:4px; font-size:12px; color:var(--ink); font-variant-numeric:tabular-nums; }

.edl-speeds { flex-wrap:wrap; gap:4px; }

/* 分段属性里的"上次生成"状态块 */
.seg-gen { border-top:1px solid var(--line-soft); padding-top:6px; }

.chip.warn { background:#fde68a; color:#7c4a03; }

/* 属性面板已 Teleport 到页面（视频左侧），这些样式跟着元素走（scoped 属性保留） */
.props-panel { width:232px; flex:none; background:var(--card); border:1px solid var(--line); border-radius:12px; padding:10px; overflow:auto; }

.props-empty { border:1.5px dashed var(--line); border-radius:10px; padding:12px 10px; }

/* 覆盖层未设色档时的退化说明（终色此刻实为 transparent，取色器只能显示黑，必须解释一句） */
.mini-hint { margin:6px 0 0; padding:5px 7px; background:var(--bg-soft); border-radius:6px;
  font-size:11px; line-height:1.5; color:var(--ink-faint); }

/* 「系统做得对吗」那块的 `.seg-why` / `.why-*` 样式已随之删除（2026-10-15）。 */
/* ⚠️ **标签不再要上外边距**（2026-10-16）：面板已是两列网格（`app.css` 里 `.props-panel`），
   控件就在标签右边 ⇒ 那 6px 只会把每一行推高、还和 app.css 的 `margin:0` **同优先级打擂台**
   （scoped 注入更晚 ⇒ 实际生效的是这 6px，而几何夹具只加载 app.css、量不到 ⇒ 夹具比现实乐观）。 */
/* ⚠️ 只认**直接子元素**（与 `app.css` 的网格规则同口径）：包在 `.row` / `.pos-row` 这类
   自己排好布局的 div 里的标签**不动**（它们的 6px 本来就不该被这条规则连带清零）。 */
.props-panel > label { margin:0; }

.props-panel .row { margin-top:4px; }

.props-panel input[type="color"] { height: 26px; padding: 0 2px; }

.props-panel input, .props-panel select, .props-panel textarea { font-size: 12px; }

/* 只读类型展示：类型由轨道决定，这里不给下拉 */
.type-ro { display:flex; align-items:baseline; gap:6px; margin-top:6px; }

.type-ro b { font-size: 12.5px; }

/* 手工时间状态行（贴纸/运镜）：chip + 说明 +「跟随字幕」 */
.manual-row { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }

/* 元素位置 X/Y 滑杆（2026-10-15）：`[X] ——o———— [ 76 ]` 一行。
   ⚠️ `min-width:0` 必须给：滑杆是 `flex:1 1 0`，父容器不让它收缩时
   数字框会被挤出右栏（右栏内容宽只有 266px，实测就够放这三格）。 */
.pos-lbl { margin-top:0 !important; }

.pos-row { display:flex; align-items:center; gap:6px; margin-top:5px; }

.pos-tag { flex:none; width:11px; font-size:11px; color:var(--ink-dim); text-align:center; }

.pos-range { flex:1 1 0; min-width:0; height:16px; margin:0; accent-color:var(--main); }

.pos-num { flex:none; width:52px; text-align:center; padding:2px 4px; }

.pos-row .mini-btn { flex:none; }

/* 运镜「手持摇摆」开关行：紧跟景别下拉，禁用态表示当前景别不满足门槛 */
.ck-row { display:flex; align-items:center; gap:5px; margin-top:8px; font-size:12px;
  /* ⚠️ 必须 nowrap：属性栏窄时，flex 里的**文本节点**会逐字折行，看上去像"竖排"
     （用户 2026-10-20 报「手持摇摆（仅近景）怎么变竖排了」）。条件说明放 title，行内只留"是什么"。 */
  white-space:nowrap;
  color:var(--ink); cursor:pointer; }

.ck-row input[type="checkbox"]:disabled { cursor:not-allowed; }

.ck-row:has(input:disabled) { color:var(--ink-faint); cursor:not-allowed; }
</style>
