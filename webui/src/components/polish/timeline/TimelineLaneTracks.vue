<template>
    <div class="timeline-tracks">
      <div v-for="lane in lanes" :key="'track-' + laneKey(lane)" class="lane">
        <div class="lane-track" :style="{ width: trackWidth + 'px' }">
          <svg v-if="lane.type === 'subtitles' && wavePath" class="wave-layer" :width="trackWidth" :height="WAVE_H">
            <!-- 双层描边：这条线要同时压在不透明的字幕块（`#3b82f6`）**和**近白背景
                 （`--bg` #F7F3F0）上，单色必然在一边糊掉 —— 深色 halo 负责近白底上的边，
                 亮色芯负责蓝块上的对比。改颜色前先想清楚落在哪两种底上。 -->
            <path :d="wavePath" fill="none" stroke="rgba(15,23,42,.55)" :stroke-width="WAVE_HALO_W" stroke-linejoin="round" stroke-linecap="round" />
            <path :d="wavePath" fill="none" stroke="#ffffff" :stroke-width="WAVE_CORE_W" stroke-linejoin="round" stroke-linecap="round" />
          </svg>
          <div class="playhead" :style="{ left: (currentTime || 0) * scale + 'px' }"></div>
          <div
            v-for="(block, i) in laneBlocks(lane)"
            :key="laneKey(lane) + '-' + i"
            class="block"
            :class="[block.cls, { selected: isBlockSelected(lane, block) }]"
            :style="{ left: block.left + 'px', width: block.width + 'px', background: block.color }"
            :title="block.title"
            @click="onBlockClick(lane, block)"
            @pointerdown.stop="startPointer($event, lane, block, 'move')"
            @dblclick.stop="onBlockDblClick(block)"
          >
            <span v-if="block.resizable && block.leftResizable" class="resize resize-l" @pointerdown.stop="startPointer($event, lane, block, 'resize-l')"></span>
            <span v-if="block.resizable" class="resize" @pointerdown.stop="startPointer($event, lane, block, 'resize-r')"></span>
            <!-- §10 情绪徽标：并进分段块（不单开泳道，见 `segEmotion`） -->
            <span v-if="block.emo" class="emo-badge" :style="{ background: block.emo.color }"
                  :title="block.emo.title">{{ block.emo.label }}</span>
            {{ block.label }}
          </div>
        </div>
      </div>
      <!-- ── 成片时间轴（EDL）：**第二条轴**，与上面 7 条源泳道并列（§6.2 双轨视图）──
           ⚠️ 三条铁律：
           ① 它的横向位置走 **`edlTrackWidth`（成片时长）**，不是 `trackWidth`（源时长）——
              成片通常比源**短**（跳切/屏蔽）或**长**（重放/慢放），共用源宽会把块画到格子外面；
           ② 块的左右位置走 **`outStartSecs`**（成片时间），**不是 `source_start`**（源时间）。
              后者看着更省事，但那样"重放段"会与正片叠在同一处、慢放段宽度也不会变 —— 正是
              §6.2 要消灭的"看不见映射"；
           ③ 上面 7 条的 x 坐标**一个像素都不因 EDL 改变**（`laneBlocks` 只读源时间，见 §6.1）。
           默认隐藏：`edlOn` 为假时整块不渲染（老工程界面逐字节不变）。 -->
      <div v-if="edlOn" class="lane edl-lane">
        <div class="lane-track edl-track" :style="{ width: edlTrackWidth + 'px' }">
          <!-- 播放头：按**映射后的成片时间**画（两轨共享同一个播放头，但成片轨显示映射后的位置，
               §6.2 第 3 条）。落在被删掉的源区间里时 `edlHeadLeft` 是 null ⇒ 不画
               （那一段在成片里不存在，画在 0 或末尾都是在撒谎）。 -->
          <div v-if="edlHeadLeft !== null" class="playhead" :style="{ left: edlHeadLeft + 'px' }"></div>
          <div
            v-for="b in edlTrackBlocks"
            :key="'edl-' + b.index"
            class="block edl-block"
            :class="{ selected: edlSelected === b.index, 'edl-bad': b.invalid, 'edl-asset': b.sourceKind === 'asset' }"
            :style="{ left: b.outLeft + 'px', width: b.outWidth + 'px' }"
            :title="edlBlockTitle(b)"
            @pointerdown.stop="emit('edl-select', b.index)"
            @dblclick.stop="edlDelete(b.index)"
          >
            <span class="resize resize-l" title="拖这里改这一段的源起点" @pointerdown.stop="startEdlDrag($event, b, 'resize-l')"></span>
            <!-- §6.5：来源角标 —— 素材库来源与"本条片段"必须一眼分得开。
                 数据模型（第 6 批）加上 `source_kind`/`asset_id` 后这里自动跟上，
                 判据只在 `polish/edl.js::edlSourceKind` 一处。 -->
            <span class="edl-badge" :class="b.sourceKind === 'asset' ? 'asset' : 'clip'">{{ b.sourceLabel }}</span>
            <!-- §6.5+第 7 批：转场角标 —— **叠化是"段与段之间"的事**，扫成片轨时要能一眼
                 看出哪几段之间有叠化（光靠面板里选中态看不出来）。
                 判据只在 `polish/edl.js::edlTransition` 一处，且**第一段不显示**
                 （没有上一段可叠，出片时会退化成硬切）。 -->
            <span v-if="b.transition === 'dissolve'" class="edl-xf" title="入场叠化：与上一段重叠 0.5s 淡化">≈</span>
            <span class="edl-lab">{{ b.label || EDL_KINDS[b.kind] || ('第 ' + (b.index + 1) + ' 段') }}</span>
            <span class="edl-sp">{{ b.speed === 1 ? '×1.0' : '×' + b.speed }}</span>
            <button class="edl-rep" title="把这一段再放一次（复制并排在其后；连点几次就是重放几次）"
                    @pointerdown.stop @click.stop="edlDuplicate(b.index)">重放</button>
            <span class="resize" title="拖这里改这一段的源终点" @pointerdown.stop="startEdlDrag($event, b, 'resize-r')"></span>
          </div>
        </div>
      </div>
      <div class="lane ruler-lane" :class="{ 'heat-on': heatOn }">
        <div ref="rulerTrackRef" class="lane-track ruler-track" :class="{ 'heat-on': heatOn }"
             :style="{ width: trackWidth + 'px' }"
             @pointerdown="onRulerPointerDown" @pointermove="onRulerHover" @pointerleave="onRulerLeave">
          <!-- 热度曲线：**叠在标尺带里**（不是第 8 条泳道）。
               ⚠️ `pointer-events:none` 不能去掉 —— 标尺的 pointerdown 是 seek / 拖播放头，
                  曲线挡一下就是"点不中"（同 `.wave-layer` 那条纪律）。
               ⚠️ 纵轴是**相对本片最热那一刻**（见 `heatPath` 的注释），读数因此也说"相对"。 -->
          <svg v-if="heatOn && heatPath" class="heat-layer" :width="trackWidth" :height="HEAT_H">
            <path class="heat-halo" :d="heatPath" />
            <path class="heat-core" :d="heatPath" />
          </svg>
          <div v-for="(tk, i) in timeTicks" :key="'tick' + i" class="ruler-tick" :style="{ left: tk.left + 'px' }">
            <span class="ruler-time">{{ tk.label }}</span>
          </div>
          <div class="playhead ruler-playhead" :style="{ left: (currentTime || 0) * scale + 'px' }"></div>
        </div>
      </div>
    </div>
</template>

<script setup>
import { ref } from 'vue'

// S6 拆巨石：时间轴泳道轨（源泳道块 + EDL 成片轨 + 标尺/热度带）—— 原 TimelineEditor.vue 的 .timeline-tracks 整块。
// 父级按**同名 props** 传入数据与动作；选中 EDL 段走 edl-select 事件。
const props = defineProps(["EDL_KINDS","HEAT_H","WAVE_CORE_W","WAVE_H","WAVE_HALO_W","currentTime","edlBlockTitle","edlDelete","edlDuplicate","edlHeadLeft","edlOn","edlSelected","edlTrackBlocks","edlTrackWidth","heatOn","heatPath","isBlockSelected","laneBlocks","laneKey","lanes","onBlockClick","onBlockDblClick","onRulerHover","onRulerLeave","onRulerPointerDown","scale","startEdlDrag","startPointer","timeTicks","trackWidth","wavePath"])
const emit = defineEmits(['edl-select'])

// 标尺轨道的 DOM 原来在父级 ref（seek / 热度悬停 / 播放头跟随都要量它）—— 抽出来后 expose 回去。
const rulerTrackRef = ref(null)
defineExpose({ rulerTrackEl: rulerTrackRef })
</script>

<style scoped>


.timeline-tracks { flex:none; min-width:0; }


/* 泳道 34 → 26px（7 条泳道省 ~56px）；块 24 → 20px */
.lane { height:26px; border-bottom:1px solid var(--line-soft); position:relative;
  display:flex; align-items:center; gap:10px; padding:0 12px; box-sizing:border-box; }


.lane-track { position:relative; height:26px; }


/* ── 成片轨（EDL）：**第二条时间轴**，26px 与源泳道等高（不挤上面那 7 条）──
   底色与源泳道区分开（源 = 素材、成片 = 结果），块与块首尾相接（§6.4 方案 A：空隙 = 不播）。 */
.edl-lane { background:var(--bg-soft); }


/* §10 情绪徽标 —— 挂在**分段块**里（不再单开一条泳道）。
   ⚠️ 不写死颜色：四维各一色，由 `block.emo.color` 行内给。 */
.emo-badge { flex:none; margin-right:5px; padding:0 4px; border-radius:3px;
  font-size:9px; line-height:14px; color:#fff;
  text-shadow:0 1px 1px rgba(0,0,0,.45); }


.edl-track { background:repeating-linear-gradient(90deg, transparent 0 39px, var(--line-soft) 39px 40px); }


/* 成片段：底色与源泳道的块刻意不同（源是蓝/红/橙一族，成片走靛紫），
   这样"哪条轨上的块"不用读文字就能分辨。 */
.edl-block { background:#6d5bd0; top:3px; height:20px; padding:0 4px; cursor:default;
  display:flex; align-items:center; gap:4px; }


.edl-block.selected { outline:2px solid #fff; z-index:3; }


/* §6.5：**素材库来源的段必须视觉可分**（不同底色 + 来源角标）——
   它是最贵的一类错误（成片里突然出现别的视频，预览却看不出来）。 */
.edl-block.edl-asset { background:#0f766e; }


/* 非法段（倒置 / 零长 / 速率非正）：出片会跳过它，必须当场看得出来 */
.edl-block.edl-bad { background:#b91c1c; outline:1.5px dashed #fca5a5; }


.edl-lab { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }


.edl-sp { flex:none; opacity:.85; font-variant-numeric:tabular-nums; }


.edl-badge { flex:none; font-size:9px; line-height:14px; padding:0 4px; border-radius:3px;
  background:rgba(255,255,255,.28); }


/* 转场角标（第 7 批）：只有叠化才画。⚠️ 必须 `flex:none` —— 块窄的时候它会被
   可收缩的兄弟（`.edl-lab`）挤没，而"挤没"就等于"用户看不出这一段有叠化"。 */
.edl-xf { flex:none; font-size:11px; line-height:14px; padding:0 3px; border-radius:3px;
  background:#a5b4fc; color:#1e1b4b; font-weight:700; }


.edl-rep { flex:none; border:none; border-radius:3px; padding:0 4px; height:14px; line-height:14px;
  font-size:9px; cursor:pointer; background:rgba(255,255,255,.32); color:#fff; }


.edl-rep:hover { background:rgba(255,255,255,.55); color:#1e1b4b; }


/* 响度包络线：**必须压在不透明的字幕块之上**（块 z-index:2、选中块 3），否则说话时段
   （也就是最该看电平的时候）整段被块盖住 —— 这是"波形看不见"的根因。
   仍在播放头（z-index:5）之下。`pointer-events:none` 保持不变：不挡拖块、不挡选中。 */
.wave-layer { position:absolute; top:0; left:0; pointer-events:none; opacity:1; z-index:4; }


.playhead { position:absolute; top:0; bottom:0; width:2px; background:var(--main); z-index:5; pointer-events:none; }


.block { position:absolute; top:3px; height:20px; border-radius:4px; color:#fff; font-size:10px; line-height:20px; padding:0 6px; white-space:nowrap; overflow:hidden; cursor:grab; user-select:none; z-index:2; }


.block.selected { outline:2px solid #fff; z-index:3; }


 .resize { position:absolute; right:0; top:0; width:8px; height:100%; cursor:ew-resize; background:rgba(255,255,255,0.35); border-radius:0 4px 4px 0; }


.resize-l { left:0; right:auto; border-radius:4px 0 0 4px; }


.ruler-lane { height:20px; border-bottom:none; }


.ruler-lane.heat-on { height:36px; }


.ruler-track { height:20px; cursor:col-resize; }


.ruler-track.heat-on { height:36px; }


/* 曲线：带子刻意**不高**（用户口径 2026-10：参考字幕泳道上那条响度曲线），但"小"指的是它是条窄带、
   **不是起伏看不出来** —— 所以要幅度时先动 `HEAT_H` 与显示对比拉伸（`heat.js`），别加泳道。
   色值一律走 tokens（两套主题成对）；halo 用 `--card` 把曲线从刻度线上「抠」出来
   —— 标尺底色就是卡片色，单色线压着刻度容易在竖线附近糊掉。 */
.heat-layer { position:absolute; left:0; top:0; pointer-events:none; z-index:3; }


.heat-core { fill:none; stroke:var(--main); stroke-width:1.4; stroke-linejoin:round; stroke-linecap:round; }


.heat-halo { fill:none; stroke:var(--card); stroke-width:3; stroke-linejoin:round; stroke-linecap:round; }


.ruler-tick { position:absolute; top:0; bottom:0; width:1px; background:rgba(0,0,0,0.14); }


.ruler-track.heat-on .ruler-tick { top:16px; }


.ruler-time { position:absolute; top:1px; left:4px; font-size:9px; color:var(--ink-dim); white-space:nowrap; pointer-events:none; }


.ruler-playhead { position:absolute; top:0; bottom:0; width:2px; background:var(--main); z-index:5; pointer-events:none; }


.block.type-subtitles { background:rgba(59,130,246,0.35) !important; color:#0f172a; font-weight:700; opacity:1; text-shadow:0 0 2px #fff, 0 0 2px #fff; }


.block.type-mutes { background:rgba(239,68,68,0.42) !important; color:#7f1d1d; font-weight:700; }


/* 上次 LLM 生成没产出事件的分段：琥珀色 + 虚框（颜色是用户要求的"标出来"，虚框照顾色觉） */
.block.seg-gen-failed { background:#f59e0b !important; color:#4a2c00; font-weight:700; outline:1.5px dashed #b45309; }
</style>
