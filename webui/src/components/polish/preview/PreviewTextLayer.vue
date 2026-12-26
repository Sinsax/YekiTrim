<template>
        <div class="text-layer">
          <template v-for="(tx, i) in texts" :key="'t' + i">
          <div v-if="tx.byDom" class="text-el"
               :data-pos="tx.topPct === null ? undefined : tx.pos"
               :style="{ left: tx.xPct + '%',
                         top: (tx.usesBoxXY || tx.topPct === null ? tx.yPct : tx.topPct) + '%',
                         transform: textTiltTransform(tx),
                         opacity: tx.opacity,
                         fontSize: tx.style.fontPx + 'px',
                         fontWeight: tx.style.weight,
                         // ⚠️ **元素层以前一个 font-family 都没写**（2026-10-16 实测）：它继承的是
                         //    `app.css` 的 `*{font-family:var(--font)}`（**界面字体**），与成片用的
                         //    项目字体无关 ⇒ 用户看到的正是「文字元素换字体不生效、字幕那层却变了」。
                         //    元素与字幕**同源**（转译器：元素那三样直接复用字幕那份值）⇒ 用同一个。
                         ...(subFontFamily ? { fontFamily: subFontFamily } : {}),
                         color: rgbaCss(tx.style.fill),
                         WebkitTextStrokeWidth: tx.style.strokePx + 'px',
                         WebkitTextStrokeColor: rgbaCss(tx.style.stroke),
                         // ⚠️ 用**元素自己**那份（`tx.outerRing`），不是字幕那份 —— 见 `texts` 里的推导。
                         ...(tx.outerRing ? { textShadow: tx.outerRing } : {}),
                         background: tx.plate ? rgbaCss(tx.plate) : 'transparent',
                         padding: tx.plate ? '0.06em 0.18em' : '0',
                         ...tx.formStyle }">
            <!-- ---- P4 补：**逐字**（2026-10-13）----
                 ⚠️⚠️ 这里以前是 `{{ tx.text }}` 一个整串文字节点 ⇒
                 C 组逐字变换（15 档）+ D 组逐字错峰（4 档）**共 19 档在预览里完全不动**，
                 而成片是底座真的一字一字画的（`paint_per_char`）。用户报的
                 「播放没有效果」就是这件事。
                 ⚠️ 每个字一个 `<span>`：`charTransformAt` 给的是**逐字**变换，
                 整块套在父 div 上就退化成"整行一个变换"（19 档全部看不出差别）。
                 ⚠️ 没逐字档时 `perCharSpans` 返回 `null` ⇒ 走下面那条整串分支，
                 DOM 结构与改造前**逐字节相同**（R4：不动效的老工程预览不变）。 -->
            <template v-if="tx.spans">
              <span v-for="(c, ci) in tx.spans" :key="ci" :style="c.style">{{ c.text }}</span>
            </template>
            <template v-else>{{ tx.text }}</template>
          </div>
          </template>
        </div>
</template>

<script setup>
// S6 拆巨石：PolishPreview 的自绘层之一（原模板整块搬出）。父级按**同名 props** 传入求值结果。
const props = defineProps(["texts","subFontFamily","textTiltTransform","rgbaCss"])
</script>

<style scoped>

/* §5 E3 文字元素层。落点由内联 style 给（`left/top` 百分比，**`process` 写回的值**）。
   ⚠️ 居中用独立的 `translate` 属性、**不放进内联 `transform`** ——
      内联 transform 承载动画（scale/rotate），两者写同一个属性会互相覆盖
      （表现就是"字的位置突然跳掉"或"缩放不动"，且不报错）。 */
.text-layer { position:absolute; top:0; left:0; width:var(--ov-w, 1920px); height:100%; pointer-events:none; }

/* ⚠️⚠️ **`translate:-50% -50%` 已删（2026-10 修）** —— `process` 写回的 `x`/`y` 是**盒子左上角**，
   不是中心：`Pick` 的字段注释就写着「贴纸盒子左上角（帧像素）」（`placement.rs:904`），
   写回走同一个 `x_pct()`/`y_pct()`；同层的 `.sticker-el` 也正是 `left/top` **不居中**。
   带着 `-50% -50%` 的后果：文字**以落点为心**摆，左半边整块跑到画布外 ——
   实测 `left:2%` + 宽 758px 时，画面上只剩「中的文字元素」，而完整的是「这就是传说中的文字元素」。
   **既不报错也不裁切**（`.text-layer` 是 `overflow:visible`），只是默默缺半句。
   ⚠️ 居中的活儿 Rust 那边算落点时就做了（它按**排版后的真盒子**挑不重叠的点）——
   前端再加一次 = 同一件事做两遍、且第二遍是错的。 */
/* ⚠️⚠️ **用了 `pos` 档位时要再抬回半个字高**（问题 ①b 的止血版，2026-10-14）。
   只用 `top:50%` 是"文字**顶部**落在 50% 处"，看着**明显偏下** —— 用户会以为"居中档坏了"。
   抬半行之后 `center` 才是真的垂直居中；对 `top`/`bottom` 也无害（那里 `top` 只是个边距）。
   ⚠️ 用 **`translate` 属性**（不是 `transform`）：模板上那串 `textTiltTransform`
      已经占了 `transform`，两者是**不同属性**、天然正交（不会互相盖掉）。
   ⚠️ 只对**有 `pos`** 的元素生效（`:not([data-pos])` 的旧路径**一个字节都不动**，R4）。 */
.text-el[data-pos] { translate: 0 -50%; }

.text-el { position:absolute; white-space:pre; line-height:1.15;
           /* ⚠️ **绕中心**（T4）：倾斜与压缩都绕元素自己的中心，与 Dhampir 的
              `blit_affine`（`c_src = 位图中心`、`c_out = 落点中心`）同口径。
              这行**必须显式写**：默认值虽然也是 `50% 50%`，但它是"碰巧对"——
              哪天 `.text-el` 上多一条 `transform-box`/padding 类改动就会静默漂走，
              而症状只是"字的位置偏了一点"（本仓 `docs/plan/` 里这类漂移有先例）。
              同 `.fit-box` / `.overlay-space` 的既有写法。 */
           transform-origin:center center;
           transform-origin:center center;
           /* 同 `.cap` / `.dm`：`app.css` 的 `*{font-family:var(--font)}` 是**直接命中**，
              会盖掉父层继承的字体栈（那个栈是"预览与成片同源"的唯一通道）⇒ 必须 inherit。 */
           font-family:inherit;
           /* 与出片侧 ASS 的描边同口径：先描边后填充。
              ⚠️ 底衬（T6）是**背景色**，天然在字形之下 ⇒ `paint-order` 不影响它，
                 不需要为它另开一层。 */
           paint-order:stroke fill;
           /* T6 底衬：圆角随字号走，避免小字上显得方硬。 */
           border-radius:0.08em; }

.text-el { font-synthesis: none; }
</style>
