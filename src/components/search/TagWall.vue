<script setup lang="ts">
import { computed, ref, watch, type CSSProperties } from 'vue'
import { useElementSize, useEventListener } from '@vueuse/core'
import { useDragSelect } from '@/composables/useDragSelect'
import { useDisplayConfig } from '@/composables/useDisplayConfig'
import { t } from '@/composables/useI18n'
import { TERM_STATE_CLASS } from '@/components/search/SearchTermRows.vue'
import { PICK_OF_STATE } from '@/services/search/tagState'
import { searchPanelShowRaw, tagBarZoom } from '@/services/store'
import type { ChipRef } from '@/services/gallery/dragSelectMachine'
import type { Selection } from '@/services/tagPick'
import type { TagEntry } from '@/services/tags/tagDb'
import { TagState } from '@/types'
import { tagBorderWidth } from '@/utils/tagStyleVariables'

const props = defineProps<{
  /** 同一個 namespace 的要排在一起，每段開頭會放分類名 */
  suggestions: TagEntry[]
  /** 鍵盤游標停在第幾顆，-1 是沒有 */
  selectedIdx: number
  stateOf: (entry: TagEntry) => TagState
  /** My Tags 的配色；沒有的標籤照一般配色 */
  styleOf: (entry: TagEntry) => { color: string, background: string, borderColor: string } | undefined
}>()
const emit = defineEmits<{
  select: [entry: TagEntry, mode: Selection]
  inspect: [entry: TagEntry]
}>()

// 設定視窗不會跟瀏覽標籤同時開著，打開時讀一次就好
const scale = tagBarZoom.value / 100
const GAP = 4 * scale
const CHIP_HEIGHT = 22 * scale
const CHIP_PADDING = 7 * scale
const CHIP_BORDER = tagBorderWidth(tagBarZoom.value)
const HEAD_HEIGHT = 24
const PADDING_BOTTOM = 8
// 字寬加總跟實際排版的誤差，每排右邊留這麼多
const ROW_SLACK = 6
const OVERSCAN = 4

const { tagNameLang, translatedName } = useDisplayConfig()

function nameOf(entry: TagEntry): string {
  return (searchPanelShowRaw.value ? null : translatedName(entry)) ?? entry.raw
}

// 選中時底色讓給狀態色，My Tags 的顏色留在框線與右上角
function chipStyle(entry: TagEntry): CSSProperties | undefined {
  const style = props.styleOf(entry)
  if (!style) return undefined
  const line = { '--line-color': style.borderColor }
  return props.stateOf(entry) === TagState.Off ? { ...style, ...line } : line
}

const wallEl = ref<HTMLElement | null>(null)
const { width, height } = useElementSize(wallEl)
const scrollTop = ref(0)
useEventListener(wallEl, 'scroll', () => { scrollTop.value = wallEl.value!.scrollTop }, { passive: true })

// 整個標籤庫有四萬多顆，只畫看得到的那幾排。每排放哪幾顆要先知道每顆多寬，逐顆放進頁面量
// 會觸發四萬多次重排，所以每個字元只量一次、整個名字用加總的；漢字都一樣寬，量一個代表
const HAN = '漢'
const charWidths = new Map<string, number>()
const widthKey = (char: string) => char >= '\u4e00' && char <= '\u9fff' ? HAN : char

// 一定要用標籤牆裡真的標籤來量：字型和字重使用者都能改，canvas 的 measureText 不會跟著變，
// 選的後備字型也不一定跟頁面相同。重複多次再平均，攤掉瀏覽器對單一字元的寬度取整
function measureChars(chars: Iterable<string>, wall: HTMLElement): void {
  const REPEAT = 10
  const ruler = document.createElement('button')
  ruler.className = 'eqt-search-panel__button eqt-tag-wall__chip'
  Object.assign(ruler.style, { position: 'absolute', visibility: 'hidden', width: 'max-content', whiteSpace: 'pre' })
  const samples = [...chars].map((char) => {
    const span = document.createElement('span')
    span.textContent = char.repeat(REPEAT)
    span.style.display = 'inline-block'
    ruler.append(span)
    return { char, span }
  })
  wall.append(ruler)
  for (const { char, span } of samples) charWidths.set(char, span.getBoundingClientRect().width / REPEAT)
  ruler.remove()
}

function measureMissing(names: string[], wall: HTMLElement): void {
  const missing = new Set<string>()
  for (const name of names) {
    for (const char of name) {
      const key = widthKey(char)
      if (!charWidths.has(key)) missing.add(key)
    }
  }
  if (missing.size) measureChars(missing, wall)
}

function textWidth(text: string): number {
  let sum = 0
  for (const char of text) sum += charWidths.get(widthKey(char))!
  return sum
}

/** from === to 的是分類名那一排 */
interface Row { ns: string, top: number, from: number, to: number }

const rows = computed<Row[]>(() => {
  if (!wallEl.value || !width.value) return []
  const list = props.suggestions
  const room = width.value - ROW_SLACK
  const lang = searchPanelShowRaw.value ? null : tagNameLang.value
  // 簡轉繁是逐字一對一，寬度不變，量原文就好，不必先把四萬多個名字都轉一遍
  const names = list.map(entry => (lang === 'zh' ? entry.name : lang === 'local' ? entry.localName : null) || entry.raw)
  measureMissing(names, wallEl.value)
  const out: Row[] = []
  let top = 0
  let used = 0
  let row: Row | null = null
  for (let index = 0; index < list.length; index++) {
    const entry = list[index]
    if (entry.ns !== out.at(-1)?.ns) {
      if (out.length) top += GAP
      out.push({ ns: entry.ns, top, from: index, to: index })
      top += HEAD_HEIGHT
      row = null
    }
    const chipWidth = textWidth(names[index]) + 2 * (CHIP_PADDING + CHIP_BORDER)
    if (row && used + GAP + chipWidth <= room) {
      used += GAP + chipWidth
      row.to = index + 1
    } else {
      row = { ns: entry.ns, top, from: index, to: index + 1 }
      out.push(row)
      top += CHIP_HEIGHT + GAP
      used = chipWidth
    }
  }
  return out
})

const totalHeight = computed(() => (rows.value.at(-1)?.top ?? 0) + CHIP_HEIGHT)

function rowIndexAt(list: Row[], y: number): number {
  let low = 0
  let high = list.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (list[mid].top <= y) low = mid
    else high = mid - 1
  }
  return low
}

const visibleRows = computed(() => rows.value.slice(
  Math.max(0, rowIndexAt(rows.value, scrollTop.value) - OVERSCAN),
  rowIndexAt(rows.value, scrollTop.value + height.value) + 1 + OVERSCAN,
))
const currentNs = computed(() => rows.value[rowIndexAt(rows.value, scrollTop.value)]?.ns)

const rowOfEntry = (list: Row[], index: number) => list.find(row => index >= row.from && index < row.to)

// 換清單回到頂端；清單沒變、只是切換譯名或寬度變了，留在原本看的那幾顆
watch([rows, () => props.suggestions], ([next, list], [prev, prevList]) => {
  const wall = wallEl.value
  if (!wall) return
  if (list !== prevList) {
    wall.scrollTop = 0
    return
  }
  const seen = prev[rowIndexAt(prev, wall.scrollTop + HEAD_HEIGHT)]
  const row = seen && rowOfEntry(next, seen.from)
  if (row) wall.scrollTop = row.top - HEAD_HEIGHT
}, { flush: 'post' })

watch(() => props.selectedIdx, (index) => {
  const wall = wallEl.value
  const row = rowOfEntry(rows.value, index)
  if (!wall || !row) return
  const bottom = row.top + CHIP_HEIGHT + PADDING_BOTTOM
  // 上緣有釘住的分類名，要讓開它
  if (row.top - HEAD_HEIGHT < wall.scrollTop) wall.scrollTop = row.top - HEAD_HEIGHT
  else if (bottom > wall.scrollTop + wall.clientHeight) wall.scrollTop = bottom - wall.clientHeight
})

const entryOf = (fullTag: string) => props.suggestions.find(entry => entry.fullTag === fullTag)

const { onAreaMouseDown } = useDragSelect({
  chipAt: (x, y): ChipRef | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-index]')
    const entry = el && wallEl.value?.contains(el) ? props.suggestions[Number(el.dataset.index)] : undefined
    return entry ? { id: entry.fullTag, state: PICK_OF_STATE[props.stateOf(entry)] } : null
  },
  applySelection: (fullTag, mode) => {
    const entry = entryOf(fullTag)
    if (entry) emit('select', entry, mode)
  },
  setPanelTag: (fullTag) => {
    const entry = entryOf(fullTag)
    if (entry) emit('inspect', entry)
  },
})

// Firefox 的 mousedown 被 preventDefault 之後不會有 :active，按下的樣子自己標
const pressedIdx = ref(-1)
useEventListener(window, 'mouseup', () => { pressedIdx.value = -1 }, { capture: true })

function onMousedown(e: MouseEvent): void {
  // 按在捲軸上時 target 是捲動容器自己，攔掉就拖不動捲軸
  if (e.target === wallEl.value) return
  // 焦點留在搜尋框，點完可以接著打字
  e.preventDefault()
  const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-index]')
  if (e.button === 0 && chip) pressedIdx.value = Number(chip.dataset.index)
  onAreaMouseDown(e)
}
</script>

<template>
  <div
    ref="wallEl"
    class="eqt-tag-wall"
    :style="{
      '--wall-gap': GAP + 'px',
      '--wall-head': HEAD_HEIGHT + 'px',
      '--wall-chip-padding': CHIP_PADDING + 'px',
      '--eqt-tag-h': CHIP_HEIGHT + 'px',
      '--eqt-tag-border': CHIP_BORDER + 'px',
      paddingBottom: PADDING_BOTTOM + 'px',
    }"
    @mousedown="onMousedown"
    @contextmenu.prevent
  >
    <div v-if="currentNs" class="eqt-tag-wall__ns eqt-tag-wall__ns--pinned">{{ t('ns.' + currentNs) }}</div>
    <div class="eqt-tag-wall__canvas" :style="{ height: totalHeight + 'px' }">
      <template v-for="row in visibleRows" :key="row.top">
        <div v-if="row.from === row.to" class="eqt-tag-wall__ns" :style="{ top: row.top + 'px' }">{{ t('ns.' + row.ns) }}</div>
        <div v-else class="eqt-tag-wall__row" :style="{ top: row.top + 'px' }">
          <button
            v-for="(entry, i) in suggestions.slice(row.from, row.to)"
            :key="entry.fullTag"
            type="button"
            tabindex="-1"
            class="eqt-search-panel__button eqt-tag-wall__chip"
            :class="[
              stateOf(entry) !== TagState.Off && TERM_STATE_CLASS[stateOf(entry)],
              { 'eqt-tag-wall__chip--colored': styleOf(entry), 'eqt-tag-wall__chip--active': row.from + i === selectedIdx },
            ]"
            :style="chipStyle(entry)"
            :title="entry.fullTag"
            :data-index="row.from + i"
            :data-pressed="row.from + i === pressedIdx || undefined"
            :data-tag="entry.fullTag"
          >{{ nameOf(entry) }}</button>
        </div>
      </template>
    </div>
  </div>
</template>

<style lang="scss">
@use '../../styles/halo' as *;

.eqt-tag-wall {
  // 釘住的分類名要蓋得住底下的標籤，不能用半透明的底色
  --wall-bg: color-mix(in srgb, var(--eqt-text) 5%, var(--eqt-bg));
  overflow: hidden auto;
  overscroll-behavior: contain;
  padding: 0 8px;
  border-radius: var(--eqt-radius-md);
  background: var(--wall-bg);
  font-size: calc(12px * var(--eqt-tag-scale));

  &__canvas {
    position: relative;
  }

  &__ns {
    position: absolute;
    inset-inline: 0;
    height: var(--wall-head);
    color: var(--eqt-text-hint);
    font-size: var(--eqt-fs-sm);
    line-height: var(--wall-head);

    // 捲到哪都看得到現在是哪一類；高度抵銷掉，剛好蓋在第一段的分類名上
    &--pinned {
      position: sticky;
      top: 0;
      z-index: 1;
      margin-bottom: calc(-1 * var(--wall-head));
      background: var(--wall-bg);
    }
  }

  &__row {
    position: absolute;
    inset-inline: 0;
    display: flex;
    gap: var(--wall-gap);
    white-space: nowrap;
  }

  // 每排放得下幾顆是照這裡的尺寸算的，要壓過 .eqt-search-panel__button 自己的
  .eqt-tag-wall__chip {
    box-sizing: border-box;
    display: block;
    // 加總的寬度萬一少算，由每顆的內距吸收，整排不會超出牆
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    margin: 0;
    padding: 0 var(--wall-chip-padding);
    font: inherit;
    line-height: 1;
  }

  // 有 My Tags 顏色的，選中後字會壓在兩種顏色上
  .eqt-tag-wall__chip--colored:is(
    .eqt-search-panel__button--include,
    .eqt-search-panel__button--or,
    .eqt-search-panel__button--exclude
  ) {
    @include vote-halo-text;
  }

  .eqt-tag-wall__chip--active {
    outline: var(--eqt-border-width) solid var(--eqt-text);
    outline-offset: -2px;
  }
}
</style>
