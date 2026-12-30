<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { useElementBounding } from '@vueuse/core'
import { useEhFormHost } from '@/composables/useEhFormHost'
import { searchSuggestOpen, tagBarPopup } from '@/services/appOverlays'
import { scrimHole, type CornerRadii } from '@/services/search/scrimHole'

// 標籤列浮層或標籤建議冒出來時壓暗頁面其他地方：它們的標籤跟頁面上的長得一樣，疊在一起分不清
const { input } = useEhFormHost()!
const inputBox = useElementBounding(input)
const popupBox = useElementBounding(tagBarPopup)

function holeOf(el: Element): string {
  const style = getComputedStyle(el)
  const radii = [
    style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius,
  ].map(parseFloat) as CornerRadii
  return scrimHole(el.getBoundingClientRect(), radii, devicePixelRatio)
}

// 建議蓋在標籤列浮層上，只有最上面那一層留亮。兩個都收起時保留最後的形狀，淡出途中那一塊才不會先黑一下
const popupHole = ref('')
watchEffect(() => {
  if (searchSuggestOpen.value) popupHole.value = ''
  else if (tagBarPopup.value) {
    void [popupBox.left.value, popupBox.top.value, popupBox.right.value, popupBox.bottom.value]
    popupHole.value = holeOf(tagBarPopup.value)
  }
})
// 搜尋、清除跟搜尋框是同一排，搜尋框的位置變了它們才會跟著變
const rowHoles = computed(() => {
  void [inputBox.left.value, inputBox.top.value, inputBox.right.value, inputBox.bottom.value, searchSuggestOpen.value, tagBarPopup.value]
  const buttons = input.parentElement!.querySelectorAll(':scope > [type="submit"], :scope > [type="button"]')
  return [input, ...buttons].map(holeOf).join('')
})
const clipPath = computed(() => `path(evenodd, "M0 0H99999V99999H0Z${rowHoles.value}${popupHole.value}")`)
</script>

<template>
  <Teleport to="body">
    <!-- 一直掛著、只換透明度：收起又馬上打開時，從當下的深淺接回去 -->
    <div class="eqt-search-scrim" :class="{ 'eqt-search-scrim--on': searchSuggestOpen || tagBarPopup }" :style="{ clipPath }"></div>
  </Teleport>
</template>

<style lang="scss">
.eqt-search-scrim {
  position: fixed;
  inset: 0;
  // EH 頁面上的元素最高到 9999，都要壓暗；從浮層打開的設定視窗在 overlay 那層，要留在上面
  z-index: var(--eqt-z-panel);
  background: var(--eqt-overlay);
  pointer-events: none;
  opacity: 0;
  transition: opacity 195ms cubic-bezier(0.4, 0, 0.2, 1);

  &--on {
    opacity: 1;
    transition-duration: 225ms;
  }
}
</style>
