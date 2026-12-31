<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useElementSize, useEventListener } from '@vueuse/core'
import DndZone from '@/dnd/DndZone.vue'
import { dndActive } from '@/dnd/useDndZone'
import { useDragSelect } from '@/composables/useDragSelect'
import { useDisplayConfig } from '@/composables/useDisplayConfig'
import { t } from '@/composables/useI18n'
import { PICK_OF_STATE } from '@/services/search/tagState'
import { layoutWall, rowIndexAt, type WallRow } from '@/services/search/tagWallLayout'
import { fontFamily, fontWeight, tagBarZoom } from '@/services/store'
import type { ChipRef } from '@/services/gallery/dragSelectMachine'
import { chipBadges } from '@/services/mytags/chipBadges'
import type { TagColors } from '@/services/mytags/mytagsColors'
import type { TagFacts } from '@/services/mytags/mytagsScore'
import type { Selection } from '@/services/tagPick'
import type { TagEntry } from '@/services/tags/tagDb'
import { TagState } from '@/types'
import { tagBorderWidth } from '@/utils/tagStyleVariables'
import { tagIconWidth } from '@/utils/tagIcon'
import TagWallChip from './TagWallChip.vue'

const props = withDefaults(defineProps<{
  /** 同一個 namespace 的要排在一起，每段開頭會放分類名 */
  suggestions: TagEntry[]
  /** 鍵盤游標停在第幾顆，-1 是沒有 */
  selectedIdx: number
  stateOf?: (entry: TagEntry) => TagState
  /** My Tags 的配色；沒有的標籤照一般配色 */
  colorsOf: (entry: TagEntry) => TagColors | undefined
  /** 給了就在名稱後面畫 My Tags 的關注，以及分數或隱藏 */
  factsOf?: (entry: TagEntry) => TagFacts | undefined
  /** 跟隔壁的標籤同一款：搜尋裡是快捷標籤，圖庫與規則頁是圖庫標籤 */
  look?: 'quick' | 'gallery'
  /** 顯示英文原文；預設照標籤語言顯示譯名 */
  showRaw?: boolean
  /** 給了就是把標籤拖出去用，不接點選與刷選；拖出去的是 convert 做出來的新東西，牆本身不變 */
  dragSource?: { type: string, convert: (entry: TagEntry) => object }
  /** 單選：只認左鍵，點或刷到哪顆就 select 哪顆 */
  single?: boolean
  /** 單選時選著的那顆。畫成外框、不換底色：編輯顏色時要當場看得到 */
  current?: string
}>(), { look: 'quick' })
const emit = defineEmits<{
  select: [entry: TagEntry, mode: Selection]
  inspect: [entry: TagEntry]
}>()

// 規則頁和 /mytags 上，設定可以疊在牆上面打開，改了要當場跟著變。圖庫款的大小跟隔壁一樣，
// 要縮放由使用端在牆上設 CSS zoom；數字是 .eqt-gallery-chip 在 9pt（12px）時的尺寸
const sizes = computed(() => {
  if (props.look === 'gallery') return { gap: 4, chip: 21, padding: 4, border: 1, mark: 12, icon: tagIconWidth(12) }
  const scale = tagBarZoom.value / 100
  return { gap: 4 * scale, chip: 22 * scale, padding: 7 * scale, border: tagBorderWidth(tagBarZoom.value), mark: 12 * scale, icon: tagIconWidth(12 * scale) }
})
const HEAD_HEIGHT = 24
const PADDING_BOTTOM = 8
// 字寬加總跟實際排版的誤差，每排右邊留這麼多
const ROW_SLACK = 6
const OVERSCAN = 4

const { tagNameLang, translatedName } = useDisplayConfig()

const stateOf = (entry: TagEntry): TagState => props.stateOf?.(entry) ?? TagState.Off

function nameOf(entry: TagEntry): string {
  return (props.showRaw ? null : translatedName(entry)) ?? entry.raw
}

const wallEl = ref<HTMLElement | null>(null)
const { width, height } = useElementSize(wallEl)
const scrollTop = ref(0)
useEventListener(wallEl, 'scroll', () => { scrollTop.value = wallEl.value!.scrollTop }, { passive: true })

// leading slot 排在標籤前面、一起捲動；標籤的位置都從它底下開始算
const leadingEl = ref<HTMLElement | null>(null)
const { height: leadingHeight } = useElementSize(leadingEl)

// 整個標籤庫有四萬多顆，只畫看得到的那幾排。每排放哪幾顆要先知道每顆多寬，逐顆放進頁面量
// 會觸發四萬多次重排，所以每個字元只量一次、整個名字用加總的；漢字都一樣寬，量一個代表
const HAN = '漢'
const charWidths = new Map<string, number>()
// 要在重排之前清掉，不然新的牆會拿舊的字寬去排
watch([fontFamily, fontWeight, tagBarZoom], () => charWidths.clear(), { flush: 'sync' })
const widthKey = (char: string) => char >= '\u4e00' && char <= '\u9fff' ? HAN : char

// 一定要用標籤牆裡真的標籤來量：字型和字重使用者都能改，canvas 的 measureText 不會跟著變，
// 選的後備字型也不一定跟頁面相同。重複多次再平均，攤掉瀏覽器對單一字元的寬度取整
function measureChars(chars: Iterable<string>, wall: HTMLElement): void {
  const REPEAT = 10
  const ruler = document.createElement('div')
  ruler.className = `${props.look === 'gallery' ? 'eqt-gallery-chip' : 'eqt-search-panel__button'} eqt-tag-wall__chip`
  Object.assign(ruler.style, { position: 'absolute', visibility: 'hidden', width: 'max-content', whiteSpace: 'pre' })
  const samples = [...chars].map((char) => {
    const span = document.createElement('span')
    span.textContent = char.repeat(REPEAT)
    span.style.display = 'inline-block'
    ruler.append(span)
    return { char, span }
  })
  wall.append(ruler)
  // getBoundingClientRect 量到的是乘過祖先 CSS zoom 的寬度，牆的寬度不是；/mytags 的面板可以縮放
  const zoom = wall.currentCSSZoom || 1
  for (const { char, span } of samples) charWidths.set(char, span.getBoundingClientRect().width / zoom / REPEAT)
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

const SCORE_CHARS = '+-0123456789'
const measurable = computed(() => width.value > 0)
/** 每顆不含分數與標記的寬度。跟排成幾排分開算：改分數、改牆寬時不必重新加總四萬多個名字 */
const nameWidths = computed<number[]>(() => {
  if (!wallEl.value || !measurable.value) return []
  void fontFamily.value
  void fontWeight.value
  const { padding, border, icon } = sizes.value
  const lang = props.showRaw ? null : tagNameLang.value
  // 簡轉繁是逐字一對一，寬度不變，量原文就好，不必先把四萬多個名字都轉一遍
  const names = props.suggestions.map(entry => (lang === 'zh' ? entry.name : lang === 'local' ? entry.localName : null) || entry.raw)
  measureMissing([SCORE_CHARS, ...names], wallEl.value)
  return props.suggestions.map((entry, index) => textWidth(names[index]) + (entry.iconUrl ? icon : 0) + 2 * (padding + border))
})

function badgesWidth(entry: TagEntry): number {
  const facts = props.factsOf?.(entry)
  if (!facts) return 0
  const { gap, mark } = sizes.value
  const badges = chipBadges({ ...facts, showScore: true, showMarks: true })
  return (badges.watch ? gap + mark : 0) + (badges.hidden ? gap + mark : 0) + (badges.score ? gap + textWidth(badges.score) : 0)
}

const rows = computed<WallRow[]>(() => {
  const widths = nameWidths.value
  const { gap, chip } = sizes.value
  const list = props.suggestions
  return layoutWall(
    widths.length,
    index => list[index].ns,
    index => widths[index] + badgesWidth(list[index]),
    width.value - ROW_SLACK,
    { head: HEAD_HEIGHT, chip, gap },
  )
})

const totalHeight = computed(() => (rows.value.at(-1)?.top ?? 0) + sizes.value.chip)

// 拖曳中牆會自己捲。被拖的那顆是從這一排出去的，這一排拆掉拖曳就斷了，捲出畫面也要留著
const grabbedRow = shallowRef<WallRow | null>(null)
function onRowPointerdown(row: WallRow): void {
  grabbedRow.value = row
}

const visibleRows = computed(() => {
  const top = scrollTop.value - leadingHeight.value
  const visible = rows.value.slice(
    Math.max(0, rowIndexAt(rows.value, top) - OVERSCAN),
    rowIndexAt(rows.value, top + height.value) + 1 + OVERSCAN,
  )
  const grabbed = dndActive.value ? grabbedRow.value : null
  return grabbed && rows.value.includes(grabbed) && !visible.includes(grabbed) ? [...visible, grabbed] : visible
})
const currentNs = computed(() => rows.value[rowIndexAt(rows.value, scrollTop.value - leadingHeight.value)]?.ns)

const rowOfEntry = (list: WallRow[], index: number) => list.find(row => index >= row.from && index < row.to)

// 換清單回到頂端；清單沒變、只是切換譯名或寬度變了，留在原本看的那幾顆
watch([rows, () => props.suggestions], ([next, list], [prev, prevList]) => {
  const wall = wallEl.value
  if (!wall) return
  if (list !== prevList) {
    wall.scrollTop = 0
    return
  }
  const at = wall.scrollTop - leadingHeight.value
  if (at <= 0) return
  const seen = prev[rowIndexAt(prev, at + HEAD_HEIGHT)]
  const row = seen && rowOfEntry(next, seen.from)
  if (row) wall.scrollTop = leadingHeight.value + row.top - HEAD_HEIGHT
}, { flush: 'post' })

watch(() => props.selectedIdx, (index) => {
  const wall = wallEl.value
  const row = rowOfEntry(rows.value, index)
  if (!wall || !row) return
  const top = leadingHeight.value + row.top
  const bottom = top + sizes.value.chip + PADDING_BOTTOM
  // 上緣有釘住的分類名，要讓開它
  if (top - HEAD_HEIGHT < wall.scrollTop) wall.scrollTop = top - HEAD_HEIGHT
  else if (bottom > wall.scrollTop + wall.clientHeight) wall.scrollTop = bottom - wall.clientHeight
})

const entryOf = (fullTag: string) => props.suggestions.find(entry => entry.fullTag === fullTag)

const { onAreaMouseDown, held } = useDragSelect({
  chipAt: (x, y): ChipRef | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-index]')
    const entry = el && wallEl.value?.contains(el) ? props.suggestions[Number(el.dataset.index)] : undefined
    return entry ? { id: entry.fullTag, state: PICK_OF_STATE[stateOf(entry)] } : null
  },
  applySelection: (fullTag, mode) => {
    const entry = entryOf(fullTag)
    if (entry) emit('select', entry, mode)
  },
  setPanelTag: (fullTag) => {
    const entry = entryOf(fullTag)
    if (entry) emit('inspect', entry)
  },
  single: () => props.single,
})

function onMousedown(e: MouseEvent): void {
  // 按在捲軸上時 target 是捲動容器自己，攔掉就拖不動捲軸；同一個 target 的留白照樣能起筆
  const wall = wallEl.value!
  if (e.target === wall && e.offsetX >= wall.clientWidth) return
  // 焦點留在搜尋框，點完可以接著打字
  e.preventDefault()
  if (!props.dragSource) onAreaMouseDown(e)
}

function chipAttrs(entry: TagEntry, index: number) {
  return {
    entry,
    name: nameOf(entry),
    look: props.look,
    state: stateOf(entry),
    colors: props.colorsOf(entry),
    facts: props.factsOf?.(entry),
    class: { 'eqt-tag-wall__chip--active': index === props.selectedIdx, 'eqt-tag-wall__chip--current': entry.fullTag === props.current },
    title: entry.fullTag,
    'data-index': index,
    'data-held': held.value.get(entry.fullTag),
    'data-tag': entry.fullTag,
  }
}
</script>

<template>
  <div
    ref="wallEl"
    class="eqt-tag-wall"
    :style="{
      '--wall-gap': sizes.gap + 'px',
      '--wall-head': HEAD_HEIGHT + 'px',
      '--wall-chip-padding': sizes.padding + 'px',
      '--eqt-tag-h': sizes.chip + 'px',
      '--eqt-tag-border': sizes.border + 'px',
      paddingBottom: PADDING_BOTTOM + 'px',
    }"
    :class="{ 'eqt-tag-wall--draggable': dragSource, 'eqt-tag-wall--gallery': look === 'gallery' }"
    :data-eqt-dnd-root="dragSource && ''"
    @mousedown="onMousedown"
    @contextmenu.prevent
  >
    <div v-if="$slots.leading" ref="leadingEl" class="eqt-tag-wall__leading"><slot name="leading" /></div>
    <div v-if="currentNs" class="eqt-tag-wall__ns eqt-tag-wall__ns--pinned">{{ t('ns.' + currentNs) }}</div>
    <div class="eqt-tag-wall__canvas" :style="{ height: totalHeight + 'px' }">
      <template v-for="row in visibleRows" :key="row.top">
        <div v-if="row.from === row.to" class="eqt-tag-wall__ns" :style="{ top: row.top + 'px' }">{{ t('ns.' + row.ns) }}</div>
        <DndZone
          v-else-if="dragSource"
          v-slot="{ view }"
          :list="() => suggestions.slice(row.from, row.to)" :item-key="entry => entry.fullTag"
          :type="dragSource.type" pull="clone" :put="false" :sort="false" :convert="dragSource.convert"
          class="eqt-tag-wall__row" :style="{ top: row.top + 'px' }"
          @pointerdown.capture="onRowPointerdown(row)"
        >
          <TagWallChip v-for="({ id, item: entry }, i) in view" :key="id" v-bind="chipAttrs(entry, row.from + i)" />
        </DndZone>
        <div v-else class="eqt-tag-wall__row" :style="{ top: row.top + 'px' }">
          <TagWallChip
            v-for="(entry, i) in suggestions.slice(row.from, row.to)"
            :key="entry.fullTag" v-bind="chipAttrs(entry, row.from + i)"
          />
        </div>
      </template>
    </div>
  </div>
</template>

<style lang="scss">
@use '../../styles/halo' as *;
@use '../../styles/scrollbar' as *;

.eqt-tag-wall {
  // 釘住的分類名要蓋得住底下的標籤，不能用半透明的底色
  --wall-bg: color-mix(in srgb, var(--eqt-text) 5%, var(--eqt-bg));
  overflow: hidden auto;
  overscroll-behavior: contain;
  @include thin-scrollbar;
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
  .eqt-tag-wall__chip.eqt-search-panel__button {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    // 加總的寬度萬一少算，由每顆的內距吸收，整排不會超出牆
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    margin: 0;
    padding: 0 var(--wall-chip-padding);
    font: inherit;
    line-height: 1;
  }

  .eqt-tag-wall__badge {
    flex: none;
    margin-left: var(--wall-gap);
  }
  svg.eqt-tag-wall__badge {
    width: 1em;
    height: 1em;
  }

  // 有 My Tags 顏色的，選中後字會壓在兩種顏色上
  .eqt-tag-wall__chip--colored:is(
    .eqt-search-panel__button--include,
    .eqt-search-panel__button--or,
    .eqt-search-panel__button--exclude
  ) {
    @include vote-halo-text;
  }

  // 圖庫款的外框、留白都用 .eqt-gallery-chip 自己的，間距改由整排的 gap 給
  &--gallery {
    // 快捷標籤的縮放不管這一款；規則頁的產生器也排在牆裡
    --eqt-tag-scale: 1;
    font-size: var(--eqt-fs-md);

    .eqt-tag-wall__chip {
      flex: 0 1 auto;
      min-width: 0;
      margin: 0;
    }
  }

  &--draggable .eqt-tag-wall__chip,
  &--draggable .eqt-gallery-chip__body { cursor: grab; }

  .eqt-tag-wall__chip--active,
  .eqt-tag-wall__chip--current {
    outline: var(--eqt-border-width) solid var(--eqt-text);
    outline-offset: -2px;
  }
  // 有選著的一顆時，上下鍵的游標要跟它分得開
  &:has(.eqt-tag-wall__chip--current) .eqt-tag-wall__chip--active:not(.eqt-tag-wall__chip--current) {
    outline-style: dashed;
  }
}
</style>
