<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useVirtualizer, type VirtualItem, type Virtualizer } from '@tanstack/vue-virtual'
import { DEFAULT_NS_ORDER, type TagEntry } from '@/services/tags/tagDb'
import { locale, t } from '@/composables/useI18n'
import { useDisplayConfig } from '@/composables/useDisplayConfig'
import { useTextMeasure } from '@/composables/useTextMeasure'
import TagIcon from '@/components/TagIcon.vue'

const props = defineProps<{
  suggestions: TagEntry[]
  selectedIdx: number
}>()

const emit = defineEmits<{
  'update:selectedIdx': [value: number]
  pick: [entry: TagEntry]
}>()

// 右鍵 mousedown 在某些平台也會 fire，只接左鍵
function onItemMousedown(entry: TagEntry, e: MouseEvent): void {
  if (e.button === 0) emit('pick', entry)
}

// 列高隨內容變（長名稱把 fullTag 擠到第二行），實際高度在 render 後量；
// 這個值只用在還沒 render 過的列，取單行列的高度
const EST_ITEM_HEIGHT = 32
const OVERSCAN = 10

const listEl = ref<HTMLElement | null>(null)

const virtualizer = useVirtualizer(computed(() => {
  // 在 computed 裡讀 suggestions，換清單時（即使筆數相同）getItemKey 跟著換，
  // 量過的高度才不會套到別的 entry 上
  const list = props.suggestions
  return {
    count: list.length,
    getScrollElement: () => listEl.value,
    estimateSize: () => EST_ITEM_HEIGHT,
    overscan: OVERSCAN,
    getItemKey: (index: number) => list[index].fullTag,
    // 預設量法把列高四捨五入成整數，但列在文件流裡的實際高度帶小數（26.19px 這類），
    // 往下累積幾十列就差出好幾 px，鍵盤捲到的項目底部會被切掉；這裡回報原值。
    //
    // 小數高度只能有一個來源。Vue 每次 patch 都會重呼叫 function ref，這條路徑若每次都
    // 重量 rect，量到的值會跟 ResizeObserver 的 borderBoxSize 差在小數點後幾位：Firefox 的
    // rect 高度會隨列的位置差 1/60 px。每差一次就 resizeItem → 捲動修正 → 重 render → 再量一次。
    // Firefox 長清單捲到深處時，這個迴圈在同一輪 flush 裡停不下來，直到分頁記憶體耗盡。
    // 所以 ref 只負責第一次量，之後只認 ResizeObserver 回報的實際尺寸變化。
    measureElement: (el: Element, entry: ResizeObserverEntry | undefined, instance: Virtualizer<HTMLElement, Element>) => {
      const cached = instance.itemSizeCache.get(instance.options.getItemKey(instance.indexFromElement(el)))
      if (entry) return entry.borderBoxSize[0]?.blockSize ?? el.getBoundingClientRect().height
      return cached ?? el.getBoundingClientRect().height
    },
  }
}))

function measureRow(el: unknown): void {
  virtualizer.value.measureElement(el as Element | null)
}

const virtualSuggestions = computed(() =>
  virtualizer.value.getVirtualItems().map((item: VirtualItem) => ({ data: props.suggestions[item.index], index: item.index })),
)

const wrapperStyle = computed(() => {
  const first = virtualizer.value.getVirtualItems()[0]
  return {
    height: `${virtualizer.value.getTotalSize()}px`,
    paddingTop: `${first?.start ?? 0}px`,
    boxSizing: 'border-box' as const,
  }
})

// 換新 suggestions 清單時把 scroll 拉回頂端
watch(() => props.suggestions, () => {
  if (listEl.value) listEl.value.scrollTop = 0
})

// ns 欄寬：用 useTextMeasure 量所有 ns 翻譯字串中最寬的，不隨 suggestions 變動而抖動。
// 量出的寬度設成 --ns-col-width，ns 欄寬度跟著走，name 起始點對齊
const { getWidth, version } = useTextMeasure({
  containerRef: listEl,
  itemSelector: '.eqt-popup__suggestion-ns',
  itemsSignal: () => props.suggestions,
})

const nsColWidth = computed(() => {
  void version.value
  void locale.value
  let max = 0
  for (const ns of DEFAULT_NS_ORDER) {
    const w = getWidth(t('ns.' + ns) + '：')
    if (w > max) max = w
  }
  return max
})

// 分辨 selectedIdx 變動來源：mouseenter 觸發時設旗標，watch 看到旗標就跳過 scroll。
// 否則會卡 feedback loop：hover 部分露出的 item → watch 滾起來讓它整個入視野 →
// 內容上移、滑鼠 screen 座標不變、游標下方換成下一個 item → 又 mouseenter → 一直滑。
// 鍵盤導覽路徑沒設這旗標，scroll-to-selected 正常運作。
let mouseDriven = false

function onItemMouseenter(si: number): void {
  mouseDriven = true
  emit('update:selectedIdx', si)
}

// 不用 virtualizer.scrollToIndex：它拿 scroll event 回報的 offset 判斷要不要捲，
// 連按方向鍵時那個值還停在上一格，最後一次捲動會落在錯的位置；這裡直接讀 DOM 的 scrollTop
watch(() => props.selectedIdx, () => {
  if (mouseDriven) {
    mouseDriven = false
    return
  }
  const list = listEl.value
  const item = virtualizer.value.measurementsCache[props.selectedIdx]
  if (!list || !item) return
  if (item.start < list.scrollTop) {
    list.scrollTop = item.start
  } else if (item.end > list.scrollTop + list.clientHeight) {
    list.scrollTop = item.end - list.clientHeight
  }
})

// 跟 SearchPanel 共用 useDisplayConfig 的譯名邏輯。SuggestionList 不參考 SearchPanel 的
// 譯名／原文切換——下拉建議純由標籤語言決定要不要顯示譯名，與 chip 顯示獨立。
// 有譯名的列在旁邊附原文 tag，沒譯名的列名稱欄本身就是原文
const { translatedName } = useDisplayConfig()
</script>

<template>
  <div
    ref="listEl"
    class="eqt-suggestion-list"
    :style="{ '--ns-col-width': nsColWidth > 0 ? nsColWidth + 'px' : undefined }"
    @mouseleave="emit('update:selectedIdx', -1)"
  >
    <div :style="wrapperStyle">
      <div
        v-for="{ data: entry, index: si } in virtualSuggestions"
        :key="entry.fullTag"
        :ref="measureRow"
        :data-index="si"
        :data-tag="entry.fullTag"
        class="eqt-popup__suggestion"
        :class="{ 'eqt-popup__suggestion--active': si === selectedIdx }"
        @mousedown.prevent="onItemMousedown(entry, $event)"
        @contextmenu.prevent
        @mouseenter="onItemMouseenter(si)"
      >
        <span class="eqt-popup__suggestion-ns">{{ t('ns.' + entry.ns) }}：</span>
        <span class="eqt-popup__suggestion-name"><TagIcon :url="entry.iconUrl" />{{ translatedName(entry) ?? entry.raw }}</span>
        <span v-if="translatedName(entry)" class="eqt-popup__suggestion-tag">{{ entry.fullTag }}</span>
      </div>
    </div>
  </div>
</template>

<style lang="scss">
// 純清單呈現：背景、邊框、捲動、文字對齊。位置交給 caller 給的 class
// （TagAutocomplete 套 .eqt-popup__suggestions 做 absolute dropdown）
.eqt-suggestion-list {
  background: var(--eqt-bg-elevated);
  border: var(--eqt-border-width) solid var(--eqt-border);
  border-radius: var(--eqt-radius-sm);
  overflow-y: auto;
  overscroll-behavior: contain;
  text-align: left;
}
</style>
