<script lang="ts">
// 共用元件：把搜尋 chip 按 namespace 分組顯示成 rows + 提供點按 / 筆刷 / drag-clone。
// 不含 history row、controls-row；chip 的 state 變更直接寫進 searchSession 綁的那份 model。
//
// 兩個 caller：
//   - SearchPanel：editing 模式下可拖出 chip → TagBar
//   - SearchPopup：read-only（editing=false），純當「當前搜尋狀態」的視窗
import { TagState } from '@/types'

// Off 給 explicit class（即使沒對應 style）：給 e2e / 外部觀察者可正面 assert，
// 避免 negate 推論在新 state 加入時靜默漏掉。SearchPanel 的歷史 chip 刷選預覽也用這份
export const TERM_STATE_CLASS: Record<TagState, string> = {
  [TagState.Include]: 'eqt-search-panel__button--include',
  [TagState.Or]:      'eqt-search-panel__button--or',
  [TagState.Exclude]: 'eqt-search-panel__button--exclude',
  [TagState.Off]:     'eqt-search-panel__button--off',
}
</script>

<script setup lang="ts">
import { computed, ref } from 'vue'
import DndZone from '@/dnd/DndZone.vue'
import { parseTerm, serializeTerm, type Prefix } from '@/services/search/searchSyntax'
import { PICK_OF_STATE } from '@/services/search/tagState'
import { pressTerm, termState } from '@/services/search/searchSession'
import type { Selection } from '@/services/tagPick'
import type { ChipRef } from '@/services/gallery/dragSelectMachine'
import { useDragSelect } from '@/composables/useDragSelect'
import { DEFAULT_NS_ORDER, findEntryByNsTag, tagDbVersion } from '@/services/tags/tagDb'
import { t } from '@/composables/useI18n'
import { EQT_TAGS_GROUP } from '@/utils/drag'
import { useBilingualWrap } from '@/composables/useBilingualWrap'
import { useDisplayConfig } from '@/composables/useDisplayConfig'
import { searchPanelShowRaw, searchPanelTitleCase, tagBarZoom } from '@/services/store'
import { tagIconWidth } from '@/utils/tagIcon'
import TagIcon from '@/components/TagIcon.vue'
import type { TermEntry } from '@/services/search/sessionState'
import type { IntroTag } from '@/composables/useIntroPanel'
import type { TagButton } from '@/types'

const props = defineProps<{
  sessionTerms: TermEntry[]
  editing?: boolean
  // flat=true 時 root 用 display: contents，row label / cells 攤平到 caller 的
  // outer grid——SearchPanel 用此模式讓 namespace label 跟 history label 跨 row
  // 對齊。SearchPopup 不傳（自帶 grid，獨立的工作區視窗）
  flat?: boolean
}>()

const emit = defineEmits<{
  // 游標正在處理的 chip，跟 tagging list 的說明面板同一個時機；沒有 namespace 的詞不算標籤、不發
  inspect: [tag: IntroTag]
}>()

// MISC_KEY = null：沒 namespace 的 term 落這組。typed null 比字串 sentinel 安全，
// 強迫每個 consumer 顯式 handle 而不是被「e站新增名為 __misc__ 的 namespace」偷襲
const MISC_KEY = null

const { friendlyName } = useDisplayConfig()

interface TermInfo {
  positive: string
  state: TagState
  displayShort: string  // namespace row 用：譯名狀態 = 譯名或首字大寫名稱（無 ns）、原文狀態 = 原生 token literal
  displayFull: string   // misc row 用：原生 token literal（state prefix + tag + suffix）
  literal: string       // raw search-syntax token，給 drag-clone 用
  cloneLabel: string    // chip 當前顯示文字
  iconUrl?: string
  measureZh: string
  measureEn: string
}

interface TermGroup {
  key: string | null
  label: string
  terms: TermInfo[]
}

const STATE_PREFIX: Record<TagState, Prefix> = {
  [TagState.Include]: null,
  [TagState.Or]:      '~',
  [TagState.Exclude]: '-',
  [TagState.Off]:     null,
}

const groups = computed<TermGroup[]>(() => {
  // tagDbVersion 是 async loadTagDb 完成的 reactive signal——沒這條的話，URL 帶
  // ?f_search 進頁面時 findEntryByNsTag 第一輪回 undefined，DB 載完後 computed
  // 因為沒有依賴變動不會重算，中文名定格在英文 raw
  void tagDbVersion.value

  const buckets = new Map<string | null, TermInfo[]>()

  function pushTerm(positive: string, state: TagState): void {
    const parsed = parseTerm(positive)
    const groupKey: string | null = parsed.namespace ?? MISC_KEY
    const prefix = STATE_PREFIX[state]
    const prefixStr = prefix ?? ''
    const literal = serializeTerm({ ...parsed, prefix })

    // 沒有 namespace 的是自由文字或 uploader: 這類 qualifier，照原樣顯示
    const zhText = prefixStr + (parsed.namespace ? friendlyName(parsed.namespace, parsed.tag, searchPanelTitleCase.value ? 'title' : 'lower') : parsed.tag)
    const enText = literal
    const displayShort = searchPanelShowRaw.value ? enText : zhText
    const displayFull = literal

    const isMisc = groupKey === MISC_KEY
    const cloneLabel = isMisc ? displayFull : displayShort
    const term: TermInfo = {
      positive, state, displayShort, displayFull, literal, cloneLabel,
      iconUrl: parsed.namespace ? findEntryByNsTag(parsed.namespace, parsed.tag)?.iconUrl : undefined,
      measureZh: isMisc ? literal : zhText,
      measureEn: isMisc ? literal : enText,
    }
    if (!buckets.has(groupKey)) buckets.set(groupKey, [])
    buckets.get(groupKey)!.push(term)
  }

  // sessionTerms 順序 = 顯示順序。entry.active 決定 state 來源：true 走 termState 推導、
  // false 固定顯示 Off。Off entry 全部顯示（本 session 內手動 Off 過的 term 應該維持
  // 灰 chip 讓使用者一鍵 reactivate）
  for (const entry of props.sessionTerms) {
    if (entry.active) {
      pushTerm(entry.positive, termState(entry.positive))
    } else {
      pushTerm(entry.positive, TagState.Off)
    }
  }

  const result: TermGroup[] = []
  for (const ns of DEFAULT_NS_ORDER) {
    if (buckets.has(ns)) {
      result.push({ key: ns, label: t(`ns.${ns}`), terms: buckets.get(ns)! })
      buckets.delete(ns)
    }
  }
  for (const [key, terms] of buckets) {
    if (key === MISC_KEY) continue
    result.push({ key, label: key, terms })
  }
  if (buckets.has(MISC_KEY)) {
    result.push({ key: MISC_KEY, label: t('tagbar.miscRow'), terms: buckets.get(MISC_KEY)! })
  }
  return result
})

const containerRef = ref<HTMLElement | null>(null)

const { chunkBilingual } = useBilingualWrap({
  containerRef,
  itemSelector: '.eqt-search-panel__button',
  rowSelector: '.eqt-search-panel__cells',
  itemRowSelector: '.eqt-search-panel__cells-row',
  itemsSignal: () => groups.value,
})

interface TermGroupRows {
  key: string | null
  label: string
  rows: TermInfo[][]
}

const iconWidth = computed(() => tagIconWidth(12 * tagBarZoom.value / 100))
const groupRows = computed<TermGroupRows[]>(() => {
  return groups.value.map(g => ({
    key: g.key,
    label: g.label,
    rows: chunkBilingual(g.terms, c => c.measureZh, c => c.measureEn, c => c.iconUrl ? iconWidth.value : 0),
  }))
})

// editing 時 chip 只負責被拖拽，不再切態——避免「拖之前不小心點到變 Off」
function onPress(positive: string, key: Selection): void {
  if (!props.editing) pressTerm(positive, key)
}

// 搜尋欄的 chip 也能刷：跟 tagging list 同一台拖曳狀態機，chip 和 rows 裡的空白處都能起筆，
// 放開時才生效
const termByPositive = computed(() => new Map(groups.value.flatMap(group => group.terms.map(term => [term.positive, term]))))

function chipAt(x: number, y: number): ChipRef | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-term]')
  const term = el && containerRef.value?.contains(el) ? termByPositive.value.get(el.dataset.term!) : undefined
  return term ? { id: term.positive, state: PICK_OF_STATE[term.state] } : null
}

const { onAreaMouseDown } = useDragSelect({
  chipAt,
  applySelection: onPress,
  setPanelTag: (positive) => {
    const { namespace, tag } = parseTerm(positive)
    if (namespace) emit('inspect', { ns: namespace, raw: tag, nsRaw: `${namespace}:${tag}` })
  },
})

function onRowsMouseDown(event: MouseEvent): void {
  if (!props.editing) onAreaMouseDown(event)
}

function cloneToButton({ literal, cloneLabel }: { literal: string; cloneLabel: string }): TagButton {
  return { kind: 'tag', tags: [literal], label: cloneLabel }
}
</script>

<template>
  <div
    ref="containerRef"
    class="eqt-search-panel-rows"
    :class="{ 'eqt-search-panel-rows--editing': editing, 'eqt-search-panel-rows--flat': flat }"
    @mousedown="onRowsMouseDown"
    @contextmenu.prevent
  >
    <div
      v-for="group in groupRows"
      :key="group.key ?? '__misc__'"
      class="eqt-search-panel__row"
    >
      <div class="eqt-search-panel__label"><span class="eqt-search-panel__button-label">{{ group.label }}:</span></div>
      <div class="eqt-search-panel__cells">
        <DndZone
          v-for="(row, rowIdx) in group.rows"
          :key="rowIdx"
          v-slot="{ view }"
          :list="() => row"
          :type="EQT_TAGS_GROUP"
          pull="clone"
          :put="false"
          :sort="false"
          :convert="cloneToButton"
          :disabled="!editing"
          class="eqt-search-panel__cells-row"
        >
          <button
            v-for="{ id, item: term } in view"
            :key="id"
            class="eqt-search-panel__button"
            :class="TERM_STATE_CLASS[term.state]"
            type="button"
            :data-term="term.positive"
            @click="$event.detail === 0 && onPress(term.positive, 'positive')"
          ><TagIcon :url="term.iconUrl" /><span class="eqt-search-panel__button-label">{{ group.key === MISC_KEY ? term.displayFull : term.displayShort }}</span></button>
        </DndZone>
      </div>
    </div>
  </div>
</template>

<style lang="scss">
@use '../../styles/buttons' as *;
@use '../../styles/tag-chip' as *;

// .eqt-search-panel-rows 預設自帶 grid（SearchPopup 場景：獨立工作區視窗）。
// flat 模式（SearchPanel 場景）改 display: contents，把 row 攤到 caller 的
// outer grid，namespace label 跟 history label 跨 row 共用 column 自動對齊
//
// 視覺契約 class（__row / __label / __cells / __button）保留 eqt-search-panel__*
// 前綴：跟 SearchPanel 內 history row 共用一套 CSS、修動時兩處都看到效果
.eqt-search-panel-rows {
  display: grid;
  grid-template-columns: auto 1fr;
  column-gap: 8px;
  row-gap: calc(4px * var(--eqt-tag-scale));
  align-items: start;
}

.eqt-search-panel-rows--flat {
  display: contents;
}

.eqt-search-panel__row {
  display: contents;
}

.eqt-search-panel__label {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  height: var(--eqt-tag-h);
  color: var(--eqt-text-hint);
  font-size: calc(12px * var(--eqt-tag-scale));
  line-height: 1.4;
  white-space: nowrap;
  user-select: none;
}

.eqt-search-panel__cells {
  display: flex;
  flex-direction: column;
  gap: calc(4px * var(--eqt-tag-scale));
  min-height: var(--eqt-tag-h);
  // grid 1fr 預設 minmax(auto, 1fr)，auto = min-content。row 是 flex-wrap: nowrap
  // 容器、min-content = 該 row 所有 item 寬度總和。沒這條的話 chunk 還沒跑或算
  // 偏小時，1fr 欄會被某一 row 的 min-content 撐到大於可用寬度，整列從 panel
  // 右邊視覺溢出。同時也是 useBilingualWrap 量 containerWidth 的取樣對象，
  // 撐爆會讓 chunk 用錯誤寬度連環誤判
  min-width: 0;
}

// JS chunk 切出的「視覺一行」：flex nowrap 強制 term 不自動換行；
// 中英切換時換行點由 chunkByMaxWidth 決定，跟容器 flex-wrap 算法解耦
.eqt-search-panel__cells-row {
  display: flex;
  flex-direction: row;
  flex-wrap: nowrap;
  align-items: center;
  gap: calc(4px * var(--eqt-tag-scale));
}

// term 視覺：跟 TagBar __btn 同一套（Off 灰、Include 綠、Or 黃、Exclude 紅）。
// 左右鍵切態，沒有 × 移除按鈕——term 本身就是 button，Off 變灰留在原位
.eqt-search-panel__button {
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  height: var(--eqt-tag-h);
  padding: 0 calc(8px * var(--eqt-tag-scale));
  border: var(--eqt-tag-border) solid;
  background: var(--eqt-bg-btn);
  color: var(--eqt-text);
  cursor: pointer;
  font-size: calc(12px * var(--eqt-tag-scale));
  line-height: 1.4;
  white-space: nowrap;
  user-select: none;
  @include tag-shape;
  @include tag-hover;
  @include tag-press;

  @each $state in 'include', 'or', 'exclude' {
    &--#{$state} {
      @include tag-state($state);
    }
  }

  // 歷史 ghost term：透明度 + hint 灰色傳達「不在搜尋裡，點一下加回」。
  &--ghost {
    opacity: 0.55;
    background: transparent;
    color: var(--eqt-text-hint);

    &:hover {
      opacity: 1;
      background: var(--eqt-bg-hover);
      color: var(--eqt-text);
    }
  }

  // 拖曳中留在原位的影子（歷史 chip 拖出時）。跟 TagBar __btn--ghost 同一個透明度；
  // --ghost-drag 命名避開上面歷史 chip 用的 --ghost
  &--ghost-drag {
    opacity: 0.4;
  }
}

.eqt-search-panel__button-label {
  @include btn-label;
}

// editing 時 chip 變 grab cursor 暗示可拖入。click handler 還在，
// 只是滑鼠提示換成拖拽。真正拖起來後跟著游標的複本自己帶 grabbing
.eqt-search-panel-rows--editing .eqt-search-panel__button {
  cursor: grab;
}
</style>
