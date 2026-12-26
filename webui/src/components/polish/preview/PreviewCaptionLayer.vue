<template>
        <div class="captions" :style="capLayerStyle">
          <!-- ---- 39 档动效（2026-10-13 补）----
               ⚠️⚠️ 这里以前只做 `translateY + scale`，**一个动效字段都不读**
               ⇒ **字幕轨的 39 档在预览里一个都不动**（文字元素那条路能动、
               字幕这条不能），而成片是底座按轨级样式真画的。用户报的
               「播放没有效果」里，字幕那一半就是它。
               ⚠️ 变换**必须与文字元素同一条式子**（`textTiltTransform`）——
                 那边管 `tilt_*` / `slam_squash` / 摇摆的合成顺序，这里重写一份
                 就是"两份实现必然漂移"（②.4 那张卡记的就是这个病）。
               ⚠️ 整块变换套在 `.cap` 上、**逐字变换套在每个字上**，两层别混：
                 逐字那 19 档整块套上去会退化成"整行一个变换"（看不出差别）。 -->
          <div v-for="(c, i) in capRowsWrapped" :key="'c' + i" class="cap"
               :style="{ opacity: c.opacity,
                         ...(c.formStyle || {}),
                         transform: c.animName
                           ? textTiltTransform({ yOff: c.yOff, scale: c.scale,
                                                 style: subStyle, animName: c.styleAnimName || c.animName })
                           : 'translateY(' + c.yOff + 'px) scale(' + c.scale + ')',
                         fontSize: (subStyle.size || 72) * c.fontScale + 'px',
                         WebkitTextStrokeWidth: capStrokeW * c.fontScale + 'px',
                         // ⚠️ 白环**逐行**（按这一行的 fontScale）—— 见 `capRowsWrapped` 里的推导。
                         ...(c.ring ? { textShadow: c.ring } : {}) }">
            <span v-for="(line, li) in c.lines" :key="li" class="cap-line">
              <template v-if="c.spans">
                <span v-for="(sp, j) in line" :key="j" :class="{ hl: sp.hl }"><template
                  v-for="(ch, ci) in sp.chars" :key="ci"><span :style="ch.style">{{ ch.text }}</span></template></span>
              </template>
              <template v-else>
                <span v-for="(p, j) in line" :key="j" :class="{ hl: p.hl }">{{ p.text }}</span>
              </template>
            </span>
          </div>
        </div>
</template>

<script setup>
// S6 拆巨石：PolishPreview 的自绘层之一（原模板整块搬出）。父级按**同名 props** 传入求值结果。
const props = defineProps(["capLayerStyle","capRowsWrapped","capStrokeW","subStyle","textTiltTransform"])
</script>

<style scoped>

/* ⚠️ **禁止合成加粗**（2026-10-16）：出片那条腿（底座 + libass）**不合成**粗体 ——
   它按 `font_weight >= 600` 去找 `--font-bold-file`，没有就用**常规体**画；
   而浏览器在字体没有粗体字面时**会合成**（把笔画撑粗）⇒ **预览比成片粗一圈**，
   而两边各自的截图/单测都正常 —— 又一个"两边各自看都对"的分叉。
   库里那支自带 `Noto Sans SC` 只有 Regular ⇒ **默认配置就命中这条**（四档预设的字重
   在成片里本来就是空的，实测：`source` 写 900 与 400 的成片逐像素相同）。
   ⇒ 预览这一侧显式关掉合成，让两边都显示常规体（真实观感）。
   要真正有粗体：往字体库放一支 Bold（`find_font` 会按 `<族名> Bold` 找它），或随包内嵌。
   ⚠️ 与封面侧同一条口径：Takumi 那边也是显式关掉合成加粗（`TAKUMI_TITLE_LAYER_CSS`）。 */
.cap { font-synthesis: none; }

.captions { position:absolute; bottom:var(--cap-bottom, 80px); left:var(--cap-left, 120px); width:var(--cap-w, 1680px); }

.cap { position:relative; text-align:center; padding:14px 0; font-weight:700; line-height:1.5;
       -webkit-text-stroke:12px #403c3b; paint-order:stroke fill;
       /* 同 `.dm`：`*{font-family:var(--font)}` 会盖掉父层 `.captions` 的字体栈
          （那个栈由 `fetchFonts().fallback_stack` 透传，是"预览与成片同源"的**唯一通道**）。 */
       font-family:inherit; }

/* A5 折行：每行一个块级 nowrap 行 —— 断行由 wrapCaptionParts 决定（与出片一致） */
.cap-line { display:block; white-space:nowrap; }

.cap .hl { color:var(--hl-color, #f56b41); }
</style>
