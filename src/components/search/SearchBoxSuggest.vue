<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useEventListener } from '@vueuse/core'
import { autoUpdate, offset, shift, size, useFloating } from '@floating-ui/vue'
import { CircleQuestionMark, X } from '@lucide/vue'
import TagIntroPanel from '@/components/TagIntroPanel.vue'
import TagWall from '@/components/search/TagWall.vue'
import { createIntroPanel } from '@/composables/useIntroPanel'
import { t } from '@/composables/useI18n'
import { useEhFormHost } from '@/composables/useEhFormHost'
import { useMyTagsColors } from '@/composables/useMyTagsColors'
import { useMyTagsPalette } from '@/composables/useMyTagsPalette'
import { serializeEntry } from '@/services/search/searchSyntax'
import { pressTerm, termState } from '@/services/search/searchSession'
import { groupForWall } from '@/services/search/tagWallLayout'
import { completionSpans, type CompletionSpan } from '@/services/search/tagCompletion'
import { searchSuggestOpen as open } from '@/services/appOverlays'
import { searchPanelShowRaw } from '@/services/store'
import type { Selection } from '@/services/tagPick'
import { getFallbackEntries, searchTags, tagDbLoaded, tagDbVersion, type TagEntry } from '@/services/tags/tagDb'
import { mouseLabelOf } from '@/utils/mouseLabels'

/** 原生搜尋區，標籤列或搜尋面板接管搜尋列時才有：建議佔住標籤列浮層的那一塊 */
const props = defineProps<{ searchArea?: HTMLElement }>()

const LIMIT = 100
const DEBOUNCE_MS = 60

const { input, searchText } = useEhFormHost()!
const chipStyle = useMyTagsColors()
function styleOf(entry: TagEntry) {
  // 畫標籤時才讀：第一次讀會向 EH 抓每一組 My Tags，不能只是打開列表頁就抓
  const colors = useMyTagsPalette().value?.[entry.fullTag]
  return colors ? chipStyle(colors) : undefined
}

const intro = createIntroPanel()
const { openTag: introTag } = intro
// 按下或用上下鍵選到才換，滑過不換：說明在標籤牆旁邊，移過去捲動時一定會經過別的標籤
function explain(entry: TagEntry): void {
  intro.setPanelTag({ ns: entry.ns, raw: entry.raw, nsRaw: entry.fullTag })
}

const entries = shallowRef<TagEntry[]>([])
/** 每顆標籤是用打的哪一段字查到的 */
let spanOf = new Map<string, CompletionSpan>()
/** 最近一次查的那段字，涵蓋最多字的範圍；用來確認它還在原位 */
let looked = { text: '', start: 0, end: 0 }
/** 挑過第一顆之後，打的字已經換掉了，後面幾顆直接加進搜尋 */
let replaced = false
const selected = ref(-1)

// 查過就開著，查不到也是；沒有新的字可查時留著上一次的結果
function show(list: TagEntry[], spans: Map<string, CompletionSpan>): void {
  entries.value = list
  open.value = true
  spanOf = spans
  replaced = false
  selected.value = -1
}

/** 不是 0 就是還欠一次查詢：在等打字停下來，或是在等標籤庫載入 */
let timer = 0
function cancelLookUp(): void {
  clearTimeout(timer)
  timer = 0
}

function close(): void {
  cancelLookUp()
  show([], new Map())
  open.value = false
  intro.close()
}
onBeforeUnmount(close)

/** 沒有新的字可查，標籤留著。查過的字已經收尾或移了位置，再挑就直接加進搜尋，照原本的範圍換會切到別的字 */
function keep(): void {
  selected.value = -1
  const { text, start, end } = looked
  const intact = input.value.slice(start, end) === text && /^(\s|$)/.test(input.value.slice(end))
  if (!intact) replaced = true
}

function lookUp(): void {
  if (!input.value.trim()) return close()
  const list: TagEntry[] = []
  const spans = new Map<string, CompletionSpan>()
  // 剛按空格時查空格前面那個字，打得再快，看到的也是剛打完的字
  const typed = completionSpans(input.value, input.value.slice(0, input.selectionStart ?? undefined).trimEnd().length)
  if (!typed.length) {
    if (open.value) keep()
    return
  }
  const { start, end } = typed[0]
  looked = { text: input.value.slice(start, end), start, end }
  for (const span of typed) {
    const namespaces = span.ns ? [span.ns] : undefined
    const found = span.query.trim() ? searchTags(span.query, { namespaces }) : getFallbackEntries({ namespaces })
    for (const entry of found) {
      if (list.length === LIMIT) break
      if (spans.has(entry.fullTag)) continue
      spans.set(entry.fullTag, span)
      list.push(entry)
    }
  }
  show(groupForWall(list), spans)
}

function schedule(): void {
  cancelLookUp()
  timer = window.setTimeout(() => {
    if (!tagDbLoaded()) return
    timer = 0
    if (document.activeElement === input) lookUp()
  }, DEBOUNCE_MS)
}
watch(tagDbVersion, () => { if (timer) schedule() })

/** 剛打的字還沒查的話，手上標出來的範圍跟搜尋框對不上，照著挑會換錯字 */
function catchUp(): void {
  if (!timer) return
  cancelLookUp()
  lookUp()
}

// 注音、拼音組字途中的字母不拿去查
useEventListener(input, 'input', (event) => { if (!(event as InputEvent).isComposing) schedule() })
useEventListener(input, 'compositionend', schedule)
// 點搜尋框是要叫出標籤列，點在沒打完的字上也一樣
useEventListener(input, 'click', close)

async function pick(entry: TagEntry, key: Selection): Promise<void> {
  catchUp()
  const span = spanOf.get(entry.fullTag)
  if (!span) return
  if (!replaced) {
    replaced = true
    searchText.value = `${input.value.slice(0, span.start)}${input.value.slice(span.end).trimStart()}`.trim()
    await nextTick()
  }
  pressTerm(serializeEntry(entry), key)
  await nextTick()
  // 留一個空白，接著打的字才不會黏在剛挑的標籤後面
  if (input.value && !input.value.endsWith(' ')) input.value += ' '
  input.setSelectionRange(input.value.length, input.value.length)
}

const stateOf = (entry: TagEntry) => termState(entry.fullTag)

function moveTo(index: number): void {
  selected.value = index
  explain(entries.value[index])
}

// 搶在標籤列的浮層之前拿到按鍵：Esc 一次只收最上面這一層
useEventListener(window, 'keydown', (event) => {
  if (event.isComposing) return
  if (event.key === 'Escape') {
    cancelLookUp()
    if (!open.value) return
    // 焦點可能在說明裡，或按過說明的文字之後落在 body 上
    close()
    input.focus({ preventScroll: true })
    event.preventDefault()
    event.stopImmediatePropagation()
    return
  }
  if (event.target !== input || !open.value) return
  if (['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) catchUp()
  if (!open.value) return
  const last = entries.value.length - 1
  if (last >= 0 && event.key === 'ArrowDown') moveTo(selected.value === last ? 0 : selected.value + 1)
  else if (last >= 0 && event.key === 'ArrowUp') moveTo(selected.value <= 0 ? last : selected.value - 1)
  else if (event.key === 'Enter' && selected.value >= 0) {
    void pick(entries.value[selected.value], event.ctrlKey || event.metaKey ? 'negative' : 'positive')
  } else {
    // 沒挑就按 Enter 是送出搜尋，Tab 是離開搜尋框，都照原本的走
    if (event.key === 'Enter' || event.key === 'Tab') close()
    return
  }
  event.preventDefault()
  event.stopImmediatePropagation()
}, true)

const helpRows = computed(() => [
  ['↑ ↓', t('suggest.move')],
  [`${mouseLabelOf('positive')} / Enter`, t('settings.rolePositive')],
  [`${mouseLabelOf('negative')} / Ctrl+Enter`, t('settings.roleNegative')],
  [mouseLabelOf('or'), t('settings.roleOr')],
  [t('suggest.drag'), t('suggest.pickSeveral')],
  ['Esc', t('tagbar.close')],
])

const popupEl = ref<HTMLElement | null>(null)
useEventListener(window, 'pointerdown', (event) => {
  if (open.value && event.target !== input && !popupEl.value?.contains(event.target as Node)) close()
}, true)

// 別的腳本會把搜尋框撐到一千多 px。框夠寬時說明分走裡面的一塊，不夠寬才往右多長出來
const WALL_WIDTH = 576
const INTRO_WIDTH = 300
const EDGE = 8
// 框外右側那排按鈕連同間隔，視窗再窄也要放得下
const ACTIONS_WIDTH = 36

// 位置跟 tagbar.scss 的 __lines--popup 一樣
const POPUP_OVERHANG = 8
const POPUP_GAP = 4
const reference = {
  contextElement: input,
  getBoundingClientRect(): DOMRect {
    if (!props.searchArea) return input.getBoundingClientRect()
    const area = props.searchArea.getBoundingClientRect()
    const row = input.parentElement!.getBoundingClientRect()
    return new DOMRect(area.left - POPUP_OVERHANG, row.top, area.width + 2 * POPUP_OVERHANG, row.height)
  },
}

function popupWidth(referenceWidth: number): number {
  const pageWidth = document.documentElement.clientWidth
  const wanted = props.searchArea ? referenceWidth : Math.max(referenceWidth, Math.min(referenceWidth, WALL_WIDTH) + INTRO_WIDTH)
  // 右邊差一點放不下就縮，左緣不動；縮太多才往左借
  const roomToRight = pageWidth - reference.getBoundingClientRect().left - ACTIONS_WIDTH - EDGE
  const widest = pageWidth - ACTIONS_WIDTH - 2 * EDGE
  return Math.min(wanted, widest, Math.max(roomToRight, WALL_WIDTH))
}

const { floatingStyles } = useFloating(shallowRef(reference), popupEl, {
  placement: 'bottom-start',
  open,
  middleware: [
    offset(props.searchArea ? POPUP_GAP : 2),
    size({
      apply: ({ rects, elements }) => { elements.floating.style.width = `${popupWidth(rects.reference.width)}px` },
    }),
    shift({ padding: { left: EDGE, right: ACTIONS_WIDTH + EDGE } }),
  ],
  whileElementsMounted: autoUpdate,
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" ref="popupEl" :style="floatingStyles" class="eqt-anchored-popover eqt-search-suggest" translate="no">
      <div class="eqt-search-suggest__frame">
        <TagWall
          v-if="entries.length"
          class="eqt-search-suggest__wall"
          :suggestions="entries" :selected-idx="selected" :state-of="stateOf" :style-of="styleOf" :show-raw="searchPanelShowRaw"
          @select="pick" @inspect="explain"
        />
        <div v-else class="eqt-search-suggest__wall eqt-search-popup__empty" @mousedown.prevent>{{ t('tagConfig.noResult') }}</div>
        <div class="eqt-search-suggest__intro">
          <TagIntroPanel :panel="intro" />
          <p v-if="!introTag && entries.length" class="eqt-search-popup__intro-hint">{{ t('intro.pickHint') }}</p>
        </div>
      </div>
      <!-- 焦點留在搜尋框，關掉之後可以接著打字 -->
      <div class="eqt-search-suggest__actions" @mousedown.prevent>
        <button type="button" tabindex="-1" class="eqt-search-suggest__action" :title="t('tagbar.close')" @click="close">
          <X :size="14" />
        </button>
        <span class="eqt-search-suggest__action eqt-search-suggest__action--help">
          <CircleQuestionMark :size="14" />
          <dl class="eqt-search-suggest__help">
            <template v-for="[keys, action] in helpRows" :key="keys">
              <dt>{{ keys }}</dt>
              <dd>{{ action }}</dd>
            </template>
          </dl>
        </span>
      </div>
    </div>
  </Teleport>
</template>

<style lang="scss">
@use '../../styles/buttons' as *;

.eqt-search-suggest {
  // EH 頁面的 rem 是 12 px，這裡用 px。標籤庫裡的說明圖片多半是直的，高寬比中位數約 1.4；
  // 這個高度配上說明的寬度，約四分之三的圖放得下整張
  --suggest-height: min(70vh, 560px);

  container-type: inline-size;
  text-align: left;
}

.eqt-search-suggest__frame {
  box-sizing: border-box;
  display: flex;
  flex-wrap: wrap;
  overflow: hidden;
  // 外框跟標籤列浮層一樣：打字時佔住同一塊，看起來是同一個框換內容
  border: var(--eqt-border-width) solid var(--eqt-border);
  border-radius: var(--eqt-radius-md);
  background: var(--eqt-bg);
  box-shadow: var(--eqt-shadow-popover);
}

.eqt-search-suggest__actions {
  position: absolute;
  top: 0;
  left: calc(100% + 6px);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.eqt-search-suggest__action {
  @include btn-on-scrim;

  &--help {
    position: relative;
    cursor: help;
  }
}

.eqt-search-suggest__help {
  display: none;
  position: absolute;
  // 跨在大框的邊線上；跟大框的邊緣切齊會看起來像框的一部分。
  // 定位是從按鈕的框線內側算起，扣掉框線才對齊按鈕的外緣
  top: calc(100% + 6px + var(--eqt-border-width));
  right: calc(-1 * var(--eqt-border-width));
  grid-template-columns: auto auto;
  gap: 2px 12px;
  margin: 0;
  padding: 6px 10px;
  border: var(--eqt-border-width) solid var(--eqt-border);
  border-radius: var(--eqt-radius-md);
  background: var(--eqt-bg);
  box-shadow: var(--eqt-shadow-popover);
  font-size: var(--eqt-fs-sm);
  line-height: 1.5;
  white-space: nowrap;
  pointer-events: none;

  .eqt-search-suggest__action--help:hover > & { display: grid; }

  dt { color: var(--eqt-text-hint); }
  dd { margin: 0; }
}

.eqt-search-suggest__wall,
.eqt-search-suggest__intro {
  box-sizing: border-box;
  height: var(--suggest-height);
}

// 底色從這個變數給：捲動時釘在頂端的分類名也用它，兩邊要一樣
.eqt-search-suggest .eqt-search-suggest__wall {
  --wall-bg: var(--eqt-bg);
  flex: 1 1 0;
  min-width: 0;
  border-radius: 0;
}

.eqt-search-suggest__intro {
  flex: none;
  display: flex;
  flex-direction: column;
  width: clamp(220px, 38%, 300px);
  border-left: var(--eqt-border-width) solid var(--eqt-border);
  background: var(--eqt-bg);

  > .eqt-intro-panel {
    flex: 1;
    min-height: 0;
  }

  .eqt-intro-panel__close-btn { display: none; }
}

// 太窄就疊到下面
@container (max-width: 480px) {
  .eqt-search-suggest .eqt-search-suggest__wall {
    flex-basis: 100%;
    height: min(50vh, 400px);
  }

  .eqt-search-suggest__intro {
    width: 100%;
    height: 25vh;
    border-top: var(--eqt-border-width) solid var(--eqt-border);
    border-left: none;
  }
}
</style>
