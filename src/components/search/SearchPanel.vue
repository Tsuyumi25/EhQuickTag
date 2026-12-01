<script setup lang="ts">
import { computed, ref } from 'vue'
import Draggable from 'vuedraggable'
import { parseTerm } from '@/services/search/searchSyntax'
import { tokenize, tokenIdentity, nextTagState } from '@/services/search/tagState'
import { lines, enableHistory, searchPanelShowRaw } from '@/services/store'
import { findEntryByNsTag, tagDbVersion } from '@/services/tags/tagDb'
import { t } from '@/composables/useI18n'
import { baseDragOptions, EQT_TAGS_GROUP } from '@/utils/drag'
import {
  sessionTerms, history, sessionIdentitySet,
  setTermsState, onHistoryChange,
} from '@/services/search/searchSession'
import { useBilingualWrap } from '@/composables/useBilingualWrap'
import { useDisplayConfig } from '@/composables/useDisplayConfig'
import { useDragSelect } from '@/composables/useDragSelect'
import type { ChipRef } from '@/services/gallery/dragSelectMachine'
import type { Selection } from '@/services/tagPick'
import SearchTermRows, { TERM_STATE_CLASS } from '@/components/search/SearchTermRows.vue'
import SearchControls from '@/components/search/SearchControls.vue'
import { inGlanceFrame } from '@/utils/glanceFrame'
import { TagState, type TagButton } from '@/types'

const props = defineProps<{
  modelValue: string
  editing?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  addToSearch: []
  search: []
  // chip drag-out 期間發給 TagBar，跟 TagBar 自己拖按鈕的 tagDragging 接同一個
  // 守衛，擋 drop 後 synthesized click 命中 TagBar 既有按鈕觸發 onConfigure
  'drag-start': []
  'drag-end': []
}>()

// 譯名解析跟 SuggestionList / SearchTermRows 共用一份邏輯（useDisplayConfig）
const { friendlyName } = useDisplayConfig()

// loadTagDb 不在這呼叫——App.vue 已經 setup 階段觸發。historyDisplays computed
// 用 tagDb.tagDbVersion 當 reactive signal，DB ready 時自動 recompute

// button 牆已涵蓋的 identity 集合——visibleHistory 用它扣除重複
const buttonIdentities = computed(() => {
  const set = new Set<string>()
  for (const line of lines) {
    if (line.kind !== 'buttons') continue
    for (const btn of line.buttons) {
      if (btn.kind !== 'tag') continue
      for (const tag of btn.tags) {
        const id = tokenIdentity(tag)
        if (id) set.add(id)
      }
    }
  }
  return set
})

// === History row 量測：獨立一份 useBilingualWrap，container 是 history row 自己 ===
// SearchTermRows 內 namespace rows 各自有量測，跟 history row 互不干擾
const historyContainerRef = ref<HTMLElement | null>(null)

// 歷史 row 顯示用：去掉 sessionTerms 內身份（不論 active 或 off）跟 button 牆身份。
// visibleHistory 純走 cached lookup，history 變動不會 rebuild sessionIdentitySet。
const visibleHistory = computed(() => {
  return history.value.filter(p => {
    const id = tokenIdentity(p)
    if (!id) return false
    if (sessionIdentitySet.value.has(id)) return false
    if (buttonIdentities.value.has(id)) return false
    return true
  })
})

// 解析 history positive → 譯名、原文兩個版本（display 跟著 searchPanelShowRaw 切換）。
// 無條件算兩種文字：display 給 v-render，zh/en 給 chunkByMaxWidth 量測對齊
//
// 原文 = literal（保 suffix）徹底復現原生搜索欄字面。
// 譯名 = `ns_label:名稱`（無 suffix），沒有譯名時名稱是全小寫的英文，不跟 Caps 切換。
// literal 額外存著給 drag-clone 用
function historyEntryTexts(positive: string): { display: string; zh: string; en: string; literal: string } {
  const parsed = parseTerm(positive)
  if (parsed.parseError) return { display: positive, zh: positive, en: positive, literal: positive }
  // history positive 是 canonical 形（dismissTerms 推進來時 prefix 已剝）。
  // Off state 沒 prefix，literal 直接 = positive
  const literal = positive
  if (!parsed.namespace) {
    return { display: literal, zh: literal, en: literal, literal }
  }
  const zhEntry = findEntryByNsTag(parsed.namespace, parsed.tag)
  const enText = literal
  const zhText = `${t(`ns.${parsed.namespace}`)}:${friendlyName(zhEntry, parsed.tag)}`
  const display = searchPanelShowRaw.value ? enText : zhText
  return {
    display,
    zh: zhText,
    en: enText,
    literal,
  }
}

interface HistoryTerm { positive: string; display: string; zh: string; en: string; literal: string; cloneLabel: string }

// computed memoize history display——visibleHistory / showZh 不變就直接拿快取，
// 不在 v-for 內逐項重跑 parseTerm + findEntryByNsTag。
// 跟 da4ae79（identityIndex 從 N 顆按鈕收成 1 張共用 Map）同形式
//
// dbReady 依賴：tagDb 未載入時 findEntryByNsTag 回 undefined → historyEntryTexts
// fallback 到英文。dbReady 翻 true 後要重算才能切到中文翻譯，不然要使用者點
// 兩次 toggle 才會變中文（第一次切走、第二次切回時 tagDb 已載入）
const historyDisplays = computed<HistoryTerm[]>(() => {
  void tagDbVersion.value
  return visibleHistory.value.map(positive => {
    const texts = historyEntryTexts(positive)
    // history chip 沒有 misc / namespace 之分，cloneLabel 跟 display 同源
    return { positive, ...texts, cloneLabel: texts.display }
  })
})

const { chunkBilingual: chunkBilingualHistory } = useBilingualWrap({
  containerRef: historyContainerRef,
  itemSelector: '.eqt-search-panel__button',
  rowSelector: '.eqt-search-panel__cells',
  itemRowSelector: '.eqt-search-panel__cells-row',
  itemsSignal: () => historyDisplays.value,
})

const historyRows = computed<HistoryTerm[][]>(() => {
  return chunkBilingualHistory(historyDisplays.value, c => c.zh, c => c.en)
})

// === Drag options ===
// History chip 走 move 語意（跟 TagBar 內部按鈕重排同一條路徑）——sortablejs
// 把 source DOM 整顆搬走、原位真的不見，跟 namespace chip 的 clone 視覺自然
// 區分。drop 成功時 @change 接 removed 事件、同步把 entry 從 history.value 剔掉、
// schedulePersist。drop 取消（拖到空白處放開）sortablejs 自動 revert source、
// 也不會發 removed，history.value 不動
//
// 視覺三 class 沿用同一套——跟 TagBar 內部 drag 對齊「正常拖拽」觀感。
// 不要對 ghostClass 用 display: none：sortablejs forceFallback 模式下浮動
// ghostEl 是 dragEl.cloneNode 出來的，在 cloneNode 之前 ghostClass 已套到
// dragEl，display:none 讓 dragEl rect=0×0 → ghostEl 跟著拿到 width:0 → 連
// 跟著游標的浮動 ghost 都看不見
const moveDragOptions = {
  ...baseDragOptions,
  group: { name: EQT_TAGS_GROUP, pull: true, put: false },
  sort: false,
  ghostClass: 'eqt-search-panel__button--ghost-drag',
  chosenClass: 'eqt-search-panel__button--chosen',
  dragClass: 'eqt-search-panel__button--drag',
}

// 跟 :item-key 綁的 callback：hoist 成 module-scope 常數，避免 inline arrow
// 每次 template render 生新 function identity ⇒ vuedraggable 的 getKey computed
// 看 itemKey 變 ⇒ 每 render 重跑 computeNodes
const historyItemKey = (h: HistoryTerm): string => h.positive

// History chip 拖出 → TagButton（source 已把 literal + cloneLabel 算好）
function cloneToButton({ literal, cloneLabel }: { literal: string; cloneLabel: string }): TagButton {
  return { kind: 'tag', tags: [literal], label: cloneLabel }
}

// 歷史 chip 都不在搜尋裡（Off），按法跟搜尋 chip 同一套：哪顆鍵就加回成那顆鍵的狀態。
// editing 時鎖住、只剩拖拽路徑
function pressHistory(positive: string, key: Selection): void {
  if (props.editing) return
  const next = nextTagState([positive], TagState.Off, key)
  if (next !== TagState.Off) setTermsState([positive], next)
}

// 加回搜尋的 chip 會離開歷史列，邊刷邊套會讓後面的 chip 補位滑進游標底下，所以放開才套
function historyChipAt(x: number, y: number): ChipRef | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-history]')
  return el && historyContainerRef.value?.contains(el) ? { id: el.dataset.history!, state: 0 } : null
}

const { onAreaMouseDown: onHistoryMouseDown, pending: pendingHistory } = useDragSelect({
  chipAt: historyChipAt,
  applySelection: pressHistory,
  deferApply: true,
})

function onHistoryCellsMouseDown(event: MouseEvent): void {
  if (!props.editing) onHistoryMouseDown(event)
}

function historyClass(positive: string): string {
  const key = pendingHistory.value.get(positive)
  const preview = key ? nextTagState([positive], TagState.Off, key) : TagState.Off
  return preview === TagState.Off ? 'eqt-search-panel__button--ghost' : TERM_STATE_CLASS[preview]
}
</script>

<template>
  <div
    class="eqt-search-panel"
    :class="{ 'eqt-search-panel--editing': editing }"
  >
    <SearchTermRows
      flat
      :model-value="modelValue"
      :session-terms="sessionTerms"
      :editing="editing"
      @drag-start="emit('drag-start')"
      @drag-end="emit('drag-end')"
    />

    <div
      v-if="enableHistory && historyDisplays.length"
      ref="historyContainerRef"
      class="eqt-search-panel__row"
    >
      <div class="eqt-search-panel__label">{{ t('tagbar.history') }}:</div>
      <div class="eqt-search-panel__cells" @mousedown="onHistoryCellsMouseDown" @contextmenu.prevent>
        <Draggable
          v-for="(row, rowIdx) in historyRows"
          :key="rowIdx"
          v-bind="moveDragOptions"
          tag="div"
          class="eqt-search-panel__cells-row"
          :model-value="row"
          :item-key="historyItemKey"
          :clone="cloneToButton"
          :disabled="!editing"
          @start="emit('drag-start')"
          @end="emit('drag-end')"
          @change="onHistoryChange"
        >
          <template #item="{ element: item }">
            <button
              class="eqt-search-panel__button"
              :class="historyClass((item as HistoryTerm).positive)"
              type="button"
              :data-history="(item as HistoryTerm).positive"
              @click="$event.detail === 0 && pressHistory((item as HistoryTerm).positive, 'positive')"
            >{{ (item as HistoryTerm).display }}</button>
          </template>
        </Draggable>
      </div>
    </div>

    <SearchControls
      class="eqt-search-panel__controls"
      show-clear-history
      show-add-to-search
      show-clear-search
      show-search
      :show-glance="!inGlanceFrame"
      @add-to-search="emit('addToSearch')"
      @search="emit('search')"
    />
  </div>
</template>

<style lang="scss">
// Panel root 是 outer grid auto 1fr：SearchTermRows（flat 模式）攤平內部 namespace
// row、history row（display: contents）、controls-row（跨欄）全部共用同一 grid
// column，label 跨 row 自動對齊
.eqt-search-panel {
  display: grid;
  grid-template-columns: auto 1fr;
  column-gap: 8px;
  row-gap: 4px;
  align-items: start;
}

// SearchControls 在 outer grid 內當第三個 row，跨整列。視覺樣式由 SearchControls
// 自家 CSS 負責，這層只給跨欄定位
.eqt-search-panel__controls {
  grid-column: 1 / -1;
}
</style>
