<template>
        <div class="sticker-layer">
          <div v-for="(st, i) in stickers" :key="'s' + i" class="sticker-el"
               :style="{ left: st.x + 'px', top: st.y + 'px', opacity: st.opacity, transform: 'rotate(' + st.rot + 'deg) scale(' + st.scale + ')', ...(st.w ? { width: st.w + 'px', height: st.h + 'px' } : {}) }">
            <img v-if="st.src" :src="st.src" alt="" @error="onStickerError(st)">
            <span v-else class="sticker-emoji">{{ st.emoji }}</span>
          </div>
        </div>
</template>

<script setup>
// S6 拆巨石：PolishPreview 的自绘层之一（原模板整块搬出）。父级按**同名 props** 传入求值结果。
const props = defineProps(["stickers","onStickerError"])
</script>

<style scoped>

.sticker-layer { position:absolute; inset:0; overflow:hidden; }

.sticker-el { position:absolute; width:var(--sticker-s, 280px); height:var(--sticker-s, 280px); display:flex; align-items:center; justify-content:center; }

.sticker-el img { width:100%; height:100%; object-fit:contain; }

.sticker-emoji { font-size:var(--sticker-emoji, 200px); line-height:var(--sticker-s, 280px); text-align:center; font-family:'Noto Color Emoji','Apple Color Emoji','Segoe UI Emoji',sans-serif; }
</style>
