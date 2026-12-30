<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import DndZone from '@/dnd/DndZone.vue'
import { AlignHorizontalSpaceBetween, ArrowLeftRight, ExternalLink, GripVertical, Pencil, Check, Settings, Plus, Info, X } from '@lucide/vue'
import TagBarProfileSwitcher from './TagBarProfileSwitcher.vue'
import TagBarLines from './TagBarLines.vue'
import SearchPanel from '@/components/search/SearchPanel.vue'
import TagNameModeToggle from '@/components/search/TagNameModeToggle.vue'
import TagConfigPopup from './TagConfigPopup.vue'
import UrlConfigPopup from './UrlConfigPopup.vue'
import SearchControls from '@/components/search/SearchControls.vue'
import { inGlanceFrame } from '@/utils/glanceFrame'
import type { Line, SpacerButton } from '@/types'
import { dblClickLeft, dblClickRight, dblClickLeftNewTabActive, dblClickRightNewTabActive, tagBarDisplay, tagBarZoom, searchPanelDisplay, separatorLineTextAlign, searchPanelShowRaw, searchPanelTitleCase, type DblClickAction } from '@/services/store'
import { openSettings, openSearchPopup, openGlance, tagBarPopup } from '@/services/appOverlays'
import { EQT_TAGS_GROUP, EQT_LINES_GROUP } from '@/utils/drag'
import { createRightDoubleClick } from '@/utils/rightDoubleClick'
import { recordSubmitAndFlush } from '@/services/search/searchSession'
import { t } from '@/composables/useI18n'
import { useTagButtonEditor } from '@/composables/useTagButtonEditor'
import { useEhFormHost, useEhTagBarHost } from '@/composables/useEhFormHost'
import { useSearchBoxPopup } from '@/composables/useSearchBoxPopup'
import { usePageSearch } from '@/composables/usePageSearch'
import { DEFAULT_SPACER_WIDTH } from '@/services/tagbar/spacerResize'

const ACTION_KEYS: Record<DblClickAction, string> = {
  search: 'tagbar.search',
  searchNewTab: 'tagbar.searchNewTab',
  glance: 'settings.actionSearchGlance',
  clearSearch: 'tagbar.clearSearch',
  toggleEdit: 'tagbar.toggleEdit',
  openSearchPopup: 'tagbar.browseTag',
  none: 'tagbar.none',
}

const host = useEhTagBarHost()!
const { searchText, search, href: searchHref } = usePageSearch()

const {
  tagPopupValue,
  urlPopupValue,
  editingLineColor,
  pendingAdd,
  onConfigure: openButtonEditor,
  onAdd,
  onSave,
  onClose,
} = useTagButtonEditor()

const editing = ref(false)
const onCreationPage = ref(false)
const editToggleEl = ref<HTMLButtonElement | null>(null)
// 按鈕長在 zones 的 v-for 裡，字串 ref 會被收成陣列；同時只有一份
function setEditToggleEl(el: unknown): void {
  editToggleEl.value = el as HTMLButtonElement | null
}

function setPopupEl(el: unknown): void {
  tagBarPopup.value = el as HTMLElement | null
}

const { input } = useEhFormHost()!
const { visible: popupVisible, open: openPopup, close: closePopup } = useSearchBoxPopup({
  input,
  searchArea: host.searchArea,
  enabled: computed(() => tagBarDisplay.value === 'onSearch' || searchPanelDisplay.value === 'onSearch'),
})

// 雙擊頁面上的搜尋面板也能進編輯，標籤列收著時要一起叫出來；標籤列一不在畫面上就結束編輯，
// 不然搜尋面板會留在編輯模式、按了沒反應
watch(editing, (on) => { if (on && tagBarDisplay.value === 'onSearch') openPopup() })
watch(() => tagBarDisplay.value === 'onSearch' && !popupVisible.value, (hidden) => { if (hidden) editing.value = false })

const barEl = ref<HTMLElement | null>(null)
const popupStyle = ref<Record<string, string>>({})
function measurePopup(): void {
  if (!popupVisible.value || !barEl.value) return
  const bar = barEl.value.getBoundingClientRect()
  const area = host.searchArea.getBoundingClientRect()
  const row = input.parentElement!.getBoundingClientRect()
  popupStyle.value = {
    '--eqt-popup-top': `${row.bottom - bar.top}px`,
    '--eqt-popup-left': `${area.left - bar.left}px`,
    '--eqt-popup-width': `${area.width}px`,
    '--eqt-popup-cover': `${area.bottom - row.bottom}px`,
    '--eqt-popup-row-inset': `${row.left - area.left}px`,
  }
}
watch(popupVisible, measurePopup, { flush: 'sync' })
// 挑標籤會讓底下常駐的搜尋面板長高，浮層的下緣要跟著蓋住；上緣掛在搜尋框，標籤不會移動
useResizeObserver(host.searchArea, measurePopup)

// 選「常駐」的留在頁面上，選「點擊時」的一起放進浮層。
// 設定按鈕在頁面上留著的那份右下角；標籤列叫出來會蓋住它，所以標籤列的浮層也有一顆
const zones = computed(() => {
  const inline = { popup: false, tags: tagBarDisplay.value === 'always', panel: searchPanelDisplay.value === 'always' }
  const popup = { popup: true, tags: tagBarDisplay.value === 'onSearch', panel: searchPanelDisplay.value === 'onSearch' }
  const hasInline = inline.tags || inline.panel
  return [{ ...inline, settings: hasInline }, { ...popup, settings: popup.tags || !hasInline }]
    // 浮層收起時整份不掛上去：搜尋面板掛載時就要量寬度來分行，藏著量到的是 0
    .filter(zone => (zone.tags || zone.panel) && (!zone.popup || popupVisible.value))
})

const isRightDoubleClick = createRightDoubleClick()

function isInteractive(e: MouseEvent) {
  return (e.target as HTMLElement).closest('button, a, input')
}

function onBarDblClick(e: MouseEvent) {
  if (isInteractive(e)) return
  const action = dblClickLeft.value
  // editing 時只允許 toggleEdit 走（拿來退出編輯）；其他 action 仍然不能在編輯時觸發，
  // 避免「拖標籤途中誤觸搜尋」
  if (editing.value && action !== 'toggleEdit') return
  e.preventDefault()
  e.stopPropagation()
  window.getSelection()?.removeAllRanges()
  execDblClickAction(action, dblClickLeftNewTabActive.value)
}

function onBarContextMenu(e: MouseEvent) {
  if (isInteractive(e)) return
  const action = dblClickRight.value
  if (editing.value && action !== 'toggleEdit') return
  e.preventDefault()
  if (isRightDoubleClick(e)) execDblClickAction(action, dblClickRightNewTabActive.value)
}

// 編輯模式的整個 TagBar 都是自訂操作面：capture phase 先封住瀏覽器原生
// context menu，但不阻止事件往子層走，tag 仍可接手開啟自己的 ContextMenu。
// 文字輸入元素（分隔線 label 的 contenteditable、profile 改名 input）除外——
// 它們需要原生選單做貼上 / 拼字建議，且沒有自訂選單可替代。
function preventNativeContextMenuWhileEditing(e: MouseEvent): void {
  if (!editing.value) return
  if ((e.target as HTMLElement).closest('input, textarea, [contenteditable]')) return
  e.preventDefault()
}

async function execDblClickAction(action: DblClickAction, newTabActive?: boolean) {
  if (action === 'none') return
  if (action === 'toggleEdit') {
    editing.value = !editing.value
    return
  }
  if (action === 'openSearchPopup') {
    openSearchPopup()
    return
  }
  // 預覽不換頁，搜尋框的內容留著；網址照原生表單組，分類與進階選項跟真的送出時一樣
  if (action === 'glance') {
    openGlance(searchHref())
    return
  }
  if (action === 'clearSearch') {
    searchText.value = ''
  } else {
    // await flush 確保 navigate 前 GM_setValue resolve。
    await recordSubmitAndFlush()
    // 旗標只跟 searchNewTab 走：其他 action 不帶，避免隱藏的側設定值漏進
    // 搜尋送出端（那裡收不到旗標時走寫死的切換）
    search(action, action === 'searchNewTab' ? newTabActive : undefined)
  }
}

// 底部工具箱：四種新元素都靠拖曳落位，不再有「新增到預設位置」的點擊入口。
// 兩箱分屬不同 type——行工具落進 line-rows,行內工具落進某一行的 buttons。
// 模板本身是唯讀樣板,落地時深拷貝一份才交給目標清單,否則拖出去的物件會跟
// 工具箱裡那個共用參考。
const lineTools: Line[] = [
  { kind: 'buttons', buttons: [] },
  { kind: 'separator' },
]

const spacerTools: SpacerButton[] = [
  { kind: 'spacer', mode: 'fixed', width: DEFAULT_SPACER_WIDTH },
  { kind: 'spacer', mode: 'flex' },
]

function cloneTool<T>(tool: T): T {
  return JSON.parse(JSON.stringify(tool)) as T
}

// 說明面板列的可拖曳項目直接由工具箱資料推導，增減或改名時不會漏改說明
const dragToolNames = computed(() => [
  ...lineTools.map(tool => t(tool.kind === 'separator' ? 'tagbar.addSeparatorLine' : 'tagbar.addButtonLine')),
  ...spacerTools.map(tool => t(tool.mode === 'flex' ? 'tagbar.spacerModeFlex' : 'tagbar.spacerModeFixed')),
].join(t('tagbar.infoListSeparator')))
</script>

<template>
  <div
    ref="barEl"
    class="eqt-tag-bar"
    :class="{ 'eqt-tag-bar--popup-only': tagBarDisplay !== 'always' && searchPanelDisplay !== 'always' }"
    data-eqt-dnd-root
    @dblclick="onBarDblClick"
    @contextmenu.capture="preventNativeContextMenuWhileEditing"
    @contextmenu="onBarContextMenu"
  >
    <!-- info hover 觸發的覆蓋層，樣式定義在 .eqt-tag-bar__overlay -->
    <div v-if="tagBarDisplay === 'always'" class="eqt-tag-bar__overlay"></div>
    <div
      v-for="zone in zones"
      :key="zone.popup ? 'popup' : 'inline'"
      :ref="zone.popup ? setPopupEl : undefined"
      class="eqt-tag-bar__lines"
      :class="{ 'eqt-tag-bar__lines--popup': zone.popup, 'eqt-tag-bar__lines--popup-tags': zone.popup && zone.tags }"
      :style="zone.popup ? popupStyle : undefined"
      :data-eqt-dnd-cover="zone.popup || undefined"
    >
      <div v-if="zone.popup && zone.tags" class="eqt-tag-bar__overlay"></div>
      <TagBarProfileSwitcher v-if="zone.tags" v-model:on-creation-page="onCreationPage" :editing="editing">
        <span class="eqt-tag-bar__info"><Info :size="16" /><span class="eqt-tag-bar__info-text">
          <span class="eqt-tag-bar__info-section">{{ t('tagbar.infoPreviewSection') }}</span>
          <span class="eqt-tag-bar__info-row">{{ t('tagbar.infoPreviewLeft', { action: t(ACTION_KEYS[dblClickLeft]) }) }}</span>
          <span class="eqt-tag-bar__info-row">{{ t('tagbar.infoPreviewRight', { action: t(ACTION_KEYS[dblClickRight]) }) }}</span>
          <span class="eqt-tag-bar__info-hint">{{ t('tagbar.infoHint') }}</span>
          <span class="eqt-tag-bar__info-section">{{ t('tagbar.infoEditSection') }}</span>
          <span class="eqt-tag-bar__info-row">{{ t('tagbar.infoEditLeft') }}</span>
          <span class="eqt-tag-bar__info-row">{{ t('tagbar.infoEditRight') }}</span>
          <span class="eqt-tag-bar__info-row">{{ t('tagbar.infoEditDrag', { tools: dragToolNames }) }}</span>
        </span></span>
      </TagBarProfileSwitcher>

      <TagBarLines
        v-if="zone.tags"
        :editing="editing"
        :on-creation-page="onCreationPage"
        @configure="openButtonEditor"
        @focus-edit-toggle="editToggleEl?.focus()"
      />

      <div v-if="zone.panel" class="eqt-tag-bar__search-area">
        <span class="eqt-tag-bar__search-area-label"><span class="eqt-tag-bar__label">{{ t('tagbar.searchPanel') }}</span></span>
        <!-- 原文狀態顯示的是搜尋語法本身，大小寫不能動，大小寫切換跟著收起；它在靠右那排的左端，
             收起時語言切換留在原位。兩種字疊在同一格，切換時寬度不跳 -->
        <div class="eqt-tag-bar__search-area-corner">
          <button
            v-if="!searchPanelShowRaw"
            type="button"
            class="eqt-tag-bar__search-area-corner-btn eqt-tag-bar__case-toggle"
            :title="t('tagbar.titleCase')"
            @click="searchPanelTitleCase = !searchPanelTitleCase"
          >
            <span :class="{ 'eqt-tag-bar__case-hidden': !searchPanelTitleCase }">{{ t('tagbar.caseUpper') }}</span>
            <span :class="{ 'eqt-tag-bar__case-hidden': searchPanelTitleCase }">{{ t('tagbar.caseLower') }}</span>
          </button>
          <TagNameModeToggle class="eqt-tag-bar__search-area-corner-btn" />
        </div>
        <!-- 換行點照量到的字寬算，縮放一變就整個重量 -->
        <SearchPanel
          :key="tagBarZoom"
          :editing="editing && tagBarDisplay !== 'off'"
          @add-to-search="openSearchPopup"
          @search="search('search')"
        />
      </div>
      <!-- 搜尋面板沒有常駐，或被這份浮層蓋住時，它的操作列改放在標籤列這邊 -->
      <SearchControls
        v-if="!zone.panel && (zone.popup || searchPanelDisplay !== 'always')"
        show-add-to-search
        show-clear-search
        show-search
        :show-glance="!inGlanceFrame"
        @add-to-search="openSearchPopup"
        @search="search('search')"
      />
      <div v-if="zone.tags || zone.settings" class="eqt-tag-bar__bottom-row">
        <DndZone
          v-if="editing && zone.tags"
          v-slot="{ view }"
          :list="() => lineTools"
          :type="EQT_LINES_GROUP"
          pull="clone"
          :put="false"
          :sort="false"
          :convert="cloneTool"
          class="eqt-tag-bar__line-add"
        >
          <template v-for="{ id, item: tool } in view" :key="id">
            <div class="eqt-tag-bar__tool" :class="`eqt-tag-bar__tool--${tool.kind === 'separator' ? 'separator' : 'row'}`">
              <span class="eqt-tag-bar__tool-face">
                <GripVertical :size="12" />
                <span class="eqt-tag-bar__label">{{ t(tool.kind === 'separator' ? 'tagbar.addSeparatorLine' : 'tagbar.addButtonLine') }}</span>
              </span>
              <div class="eqt-tag-bar__tool-object eqt-tag-bar__line-wrap eqt-tag-bar__line-wrap--placeholder" aria-hidden="true">
                <div
                  v-if="tool.kind === 'separator'"
                  class="eqt-tag-bar__line eqt-tag-bar__line--separator eqt-tag-bar__line--separator-solid eqt-tag-bar__line--separator-pos-middle"
                  :class="`eqt-tag-bar__line--separator-align-${separatorLineTextAlign}`"
                />
                <div v-else class="eqt-tag-bar__line eqt-tag-bar__tool-empty-line" />
              </div>
            </div>
          </template>
        </DndZone>
        <!-- 空位加的是行內物而不是行，所以不併進左邊那條 split -->
        <DndZone
          v-if="editing && zone.tags"
          v-slot="{ view }"
          :list="() => spacerTools"
          :type="EQT_TAGS_GROUP"
          pull="clone"
          :put="false"
          :sort="false"
          :convert="cloneTool"
          class="eqt-tag-bar__item-add"
        >
          <template v-for="{ id, item: tool } in view" :key="id">
            <div class="eqt-tag-bar__tool" :class="`eqt-tag-bar__tool--spacer-${tool.mode}`">
              <span class="eqt-tag-bar__tool-face">
                <component :is="tool.mode === 'flex' ? AlignHorizontalSpaceBetween : ArrowLeftRight" :size="12" />
                <span class="eqt-tag-bar__label">{{ t(tool.mode === 'flex' ? 'tagbar.spacerModeFlex' : 'tagbar.spacerModeFixed') }}</span>
              </span>
              <div
                class="eqt-tag-bar__tool-object eqt-tag-bar__spacer eqt-tag-bar__spacer--editing"
                :class="`eqt-tag-bar__spacer--${tool.mode}`"
                :style="tool.mode === 'fixed' ? { width: `${tool.width}px` } : undefined"
                aria-hidden="true"
              >
                <span class="eqt-tag-bar__spacer-body">{{ tool.mode === 'flex' ? `⇤ ${t('tagbar.spacerFlexLabel')} ⇥` : '↔' }}</span>
              </div>
            </div>
          </template>
        </DndZone>
        <div class="eqt-tag-bar__controls">
          <div v-if="zone.tags" class="eqt-tag-bar__ctrl-split">
            <button
              class="eqt-tag-bar__ctrl-split-btn"
              type="button"
              @click="onAdd('tag')"
            ><Plus :size="12" /><span class="eqt-tag-bar__label">{{ t('tagbar.addTag') }}</span></button>
            <button
              class="eqt-tag-bar__ctrl-split-btn"
              type="button"
              @click="onAdd('url')"
            ><ExternalLink :size="12" /><span class="eqt-tag-bar__label">{{ t('tagbar.addUrl') }}</span></button>
          </div>

          <button
            v-if="zone.tags"
            :ref="setEditToggleEl"
            class="eqt-tag-bar__ctrl eqt-tag-bar__ctrl--toggle"
            :class="{ 'is-active': editing }"
            type="button"
            @click="editing = !editing"
          ><span :class="{ 'eqt-tag-bar__ctrl-hidden': !editing }"><Check :size="12" /><span class="eqt-tag-bar__label">{{ t('tagbar.done') }}</span></span><span :class="{ 'eqt-tag-bar__ctrl-hidden': editing }"><Pencil :size="12" /><span class="eqt-tag-bar__label">{{ t('tagbar.edit') }}</span></span></button>

          <button
            v-if="zone.settings"
            class="eqt-tag-bar__ctrl"
            type="button"
            @click="openSettings()"
          ><Settings :size="12" /><span class="eqt-tag-bar__label">{{ t('tagbar.settings') }}</span></button>
        </div>
      </div>
      <button
        v-if="zone.popup"
        class="eqt-tag-bar__popup-close"
        type="button"
        :aria-label="t('tagbar.close')"
        :title="t('tagbar.close')"
        @click="closePopup"
      ><X :size="16" /></button>
    </div>
  </div>

  <!-- TagBar 整棵樹被 teleport 到 host 的 #eqt-bar-anchor，那裡的 stacking
       context 與字體 reset 都跟著 host search row 走。popup 再 teleport 回
       #eqt-app，維持與其他 overlay 相同的定位基準、字體與 translate=no 保護。 -->
  <Teleport to="#eqt-app">
    <TagConfigPopup
      v-if="tagPopupValue"
      :tag="tagPopupValue"
      :line-color="editingLineColor"
      :is-add="pendingAdd"
      @save="onSave"
      @close="onClose"
    />

    <UrlConfigPopup
      v-if="urlPopupValue"
      :tag="urlPopupValue"
      :line-color="editingLineColor"
      @save="onSave"
      @close="onClose"
    />
  </Teleport>
</template>
