<script setup lang="ts">
import { ref, shallowRef, watch, onMounted, computed } from 'vue'
import { X } from '@lucide/vue'
import { loadTagDb, getFallbackEntries, type TagEntry } from '@/services/tags/tagDb'
import { dblClickLeft, dblClickRight, dblClickLeftNewTabActive, dblClickRightNewTabActive, type DblClickAction } from '@/services/store'
import { openGlance } from '@/services/appOverlays'
import { inGlanceFrame } from '@/utils/glanceFrame'
import { usePageSearch } from '@/composables/usePageSearch'
import { useTagSuggestions } from '@/composables/useTagSuggestions'
import { usePopupBehavior } from '@/composables/usePopupBehavior'
import { parseTerm, serializeEntry } from '@/services/search/searchSyntax'
import { tokenize, tokenIdentity, buildIdentityIndex, nextTagState } from '@/services/search/tagState'
import type { Selection } from '@/services/tagPick'
import { sessionTerms, dismissTerms, recordSubmitAndFlush, setTermsState } from '@/services/search/searchSession'
import { t } from '@/composables/useI18n'
import NamespaceFilter from '@/components/NamespaceFilter.vue'
import SearchTermRows from '@/components/search/SearchTermRows.vue'
import SearchControls from '@/components/search/SearchControls.vue'
import TagIntroPanel from '@/components/TagIntroPanel.vue'
import TagNameModeToggle from './TagNameModeToggle.vue'
import TagWall from './TagWall.vue'
import { createIntroPanel } from '@/composables/useIntroPanel'
import { useMyTagsEntries } from '@/composables/useMyTagsEntries'
import { useMyTagsPalette } from '@/composables/useMyTagsPalette'
import { useMyTagsColors } from '@/composables/useMyTagsColors'
import { TagState } from '@/types'

// === 心智模型 ===
//
// SearchPopup 是「深度編輯 search」的全功能 popup——SearchPanel 提供的功能
// 這裡都有，外加候選池、namespace 篩選與標籤說明。由上到下：
//   - 輸入框、namespace 篩選按鈕（影響候選池內容）
//   - TagWall（候選池，每顆上色顯示當前 search state）
//   - SearchTermRows（當前 search chip）+ SearchControls（clear search / submit）
// 右邊獨立一塊是標籤說明：最後一個按下或刷過的標籤
//
// 這層 toggle 走的 dismissTerms 跟 SearchPanel 內部 chip toggle 是同個 ref，
// 行為等價（共用 services/searchSession 的 state）。
const props = defineProps<{
  modelValue: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  // 帶 action payload：背景雙擊路徑要區分 search / searchNewTab，搜尋送出端
  // 才能走對 branch。SearchControls submit 永遠送 'search'。
  // newTabActive 只在 searchNewTab 有意義：帶觸發側的「切換過去」開關
  search: [action: DblClickAction, newTabActive?: boolean]
  close: []
}>()

const query = ref('')
const inputEl = ref<HTMLInputElement | null>(null)
const popupEl = ref<HTMLElement | null>(null)
// 鍵盤游標，按過上下鍵才有；-1 是沒有
const selectedIdx = ref(-1)
// shallowRef：跟 useTagSuggestions.suggestions 同理，永遠整批 reassign
const fallbackEntries = shallowRef<TagEntry[]>([])

// 篩選按鈕：單選 + 可清除。null = 不篩選（預設，顯示全部 namespace 的 nh 熱榜）；
// 點一個 ns = 只看該 ns；點同一個 = 取消回 null
const selectedNs = ref<string | null>(null)

// 跟其他 popup 同套：onClickOutside + Escape + useScrollLock 一條龍，
// 避免 SearchPopup 開啟時滾輪穿透到背景 EH 列表
usePopupBehavior({ popupEl, onClose: () => emit('close') })
const pageSearch = usePageSearch()

// 自己一份說明面板狀態：在圖庫頁打開時，跟頁面 #gd5 那份互不干擾
const intro = createIntroPanel()
const { openTag: introTag } = intro

function inspectEntry(entry: TagEntry): void {
  intro.setPanelTag({ ns: entry.ns, raw: entry.raw, nsRaw: entry.fullTag })
}

// 跟 /mytags 標籤目錄一樣不另設開關：有 My Tags 配色的標籤就照配色畫，選進搜尋之後改畫搜尋狀態
const palette = useMyTagsPalette()
const chipStyle = useMyTagsColors()
function styleOf(entry: TagEntry) {
  const colors = palette.value?.[entry.fullTag]
  return colors ? chipStyle(colors) : undefined
}

const { dbReady, suggestions: found } = useTagSuggestions({
  query: () => query.value,
  namespaces: () => selectedNs.value ? [selectedNs.value] : undefined,
  emptyFallback: () => fallbackEntries.value,
})

const onlyColored = ref(false)
const coloredEntries = useMyTagsEntries(() => query.value, () => selectedNs.value)

// 標籤牆照 namespace 分段，同一類要排在一起，上下鍵才會照畫面順序走
const suggestions = computed(() => {
  const groups = new Map<string, TagEntry[]>()
  for (const entry of onlyColored.value ? coloredEntries.value : found.value) {
    const group = groups.get(entry.ns)
    if (group) group.push(entry)
    else groups.set(entry.ns, [entry])
  }
  return [...groups.values()].flat()
})

watch(suggestions, () => { selectedIdx.value = -1 })

// 篩選按鈕變動：重抓 fallbackEntries（query 結果由 useTagSuggestions 內部 watcher 處理）
watch(selectedNs, () => {
  if (!dbReady.value) return
  fallbackEntries.value = getFallbackEntries({
    namespaces: selectedNs.value ? [selectedNs.value] : undefined,
  })
})

onMounted(async () => {
  await loadTagDb()
  fallbackEntries.value = getFallbackEntries()
  inputEl.value?.focus()
})

// === state lookup：把 modelValue 解析後給 TagWall 上色 ===
// TagWall 自己不知道 search syntax，靠 stateOf function prop 查狀態。
//
// 為什麼是 function 而不是預算好的 Map：popup 開啟時 suggestions 有四萬多筆，
// 但 TagWall 只畫看得到的幾排、只有那兩百多顆需要 state。預先全量算 Map
// 是 popup 開啟時 long task 的主要結構性 cost（O(N) computed iterate 全部
// suggestions），改成 function 後只對看得到的呼叫
const identityIndex = computed(() => buildIdentityIndex(tokenize(props.modelValue)))

function entryStateOf(entry: TagEntry): TagState {
  const id = tokenIdentity(entry.fullTag)
  if (!id) return TagState.Off
  const present = identityIndex.value.get(id)
  if (!present) return TagState.Off
  const prefix = parseTerm(present).prefix
  if (prefix === '-') return TagState.Exclude
  if (prefix === '~') return TagState.Or
  return TagState.Include
}

// === toggle 路徑：跟 SearchTermRows / TagBar 同邏輯 ===
// Off 直接呼 dismissTerms → markEntriesOff + push history + emit update。
// 其他態走 setTermsState（in-place 替換、保留位置）；筆刷一個事件裡會連改好幾筆，不能拿 prop 算。
// token 走 serializeEntry 而不是裸 entry.fullTag：含空格的 raw 餵 setTagState 會被空格切開
// 成兩個 token、進 misc row（symptom：search panel 看到孤兒 chip）
function applyEntryState(entry: TagEntry, next: TagState): void {
  const token = serializeEntry(entry)
  if (next === TagState.Off) dismissTerms([token])
  else setTermsState([token], next)
}

// 跟 SearchTermRows.pressTerm 同一套按法
function pressEntry(entry: TagEntry, key: Selection): void {
  const cur = entryStateOf(entry)
  const next = nextTagState([entry.fullTag], cur, key)
  if (next !== cur) applyEntryState(entry, next)
}

// === 背景雙擊 action ===
// 白名單只走 search / searchNewTab / glance / clearSearch；toggleEdit / openSearchPopup
// 在 SearchPopup 內無語意（沒有 editing 態、已開啟），none 不動。
//
// 「背景」= popup 內非互動區域。用 closest(INTERACTIVE_SELECTOR) 過濾——
// 用 @dblclick.self 太嚴格（popup 子節點幾乎填滿視覺空間，使用者感知的
// 「背景」其實大多落在 TagWall 等子元素上）。
//
// dblclick 預設會選下層文字，即使 action 不執行也要 preventDefault 殺掉，
// 否則背景雙擊冒出劃詞選單。contextmenu 同理對稱處理
const BG_DBL_ALLOWED: ReadonlySet<DblClickAction> = new Set<DblClickAction>([
  'search', 'searchNewTab', 'glance', 'clearSearch',
])

const INTERACTIVE_SELECTOR =
  'button, a, input, label, select, textarea, [contenteditable], .eqt-search-panel__button, .eqt-intro-panel'

function isInteractive(e: MouseEvent): boolean {
  return !!(e.target as HTMLElement).closest(INTERACTIVE_SELECTOR)
}

// async 因為 search / searchNewTab 路徑要先 await recordSubmitAndFlush——
// 跟 TagBar.execDblClickAction / SearchControls.onSearchClick 同邏輯，避免
// form.submit() navigate 跑在 GM_setValue 100ms debounce 寫入前面
async function execBgDblClick(action: DblClickAction, newTabActive?: boolean): Promise<void> {
  if (!BG_DBL_ALLOWED.has(action)) return
  if (action === 'clearSearch') {
    emit('update:modelValue', '')
  } else if (action === 'glance') {
    openGlance(pageSearch.href())
  } else {
    await recordSubmitAndFlush()
    // 同 TagBar：旗標只跟 searchNewTab 走，其他 action 不帶
    emit('search', action, action === 'searchNewTab' ? newTabActive : undefined)
  }
}

function onBgDblClick(e: MouseEvent): void {
  if (isInteractive(e)) return
  e.preventDefault()
  window.getSelection()?.removeAllRanges()
  execBgDblClick(dblClickLeft.value, dblClickLeftNewTabActive.value)
}

let lastRightClickTime = 0
function onBgContextMenu(e: MouseEvent): void {
  if (isInteractive(e)) return
  // preventDefault 先呼叫——whitelist 失敗也要擋原生 context menu，跟
  // onBgDblClick 永遠 preventDefault 對稱（action='none' 等也不冒選單）
  e.preventDefault()
  const action = dblClickRight.value
  if (!BG_DBL_ALLOWED.has(action)) return
  const now = Date.now()
  if (now - lastRightClickTime < 500) {
    execBgDblClick(action, dblClickRightNewTabActive.value)
    lastRightClickTime = 0
  } else {
    lastRightClickTime = now
  }
}

// Escape 走 usePopupBehavior 統一處理；這裡只 handle 清單導覽 + Enter 沿用左鍵語意
function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    if (selectedIdx.value < suggestions.value.length - 1) selectedIdx.value++
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    if (selectedIdx.value > 0) selectedIdx.value--
  } else if (e.key === 'Enter') {
    e.preventDefault()
    // 沒用上下鍵挑過，打了字就取最相關的第一顆；什麼都沒打時畫面上看不出會選到誰，不動作
    const entry = suggestions.value[selectedIdx.value] ?? (query.value.trim() ? suggestions.value[0] : undefined)
    if (!entry) return
    pressEntry(entry, 'positive')
    inspectEntry(entry)
  }
}
</script>

<template>
  <div class="eqt-popup-overlay">
    <div
      ref="popupEl"
      class="eqt-popup eqt-search-popup"
      @keydown="onKeydown"
      @dblclick="onBgDblClick"
      @contextmenu="onBgContextMenu"
    >
      <div class="eqt-search-popup__bar">
        <input
          ref="inputEl"
          v-model="query"
          class="eqt-popup__input eqt-search-popup__input"
          type="text"
          :placeholder="t('tagConfig.searchPlaceholder')"
          autocomplete="off"
          spellcheck="false"
        />
        <label class="eqt-search-popup__only-colored">
          <!-- 勾完接著打字縮小範圍，焦點還給輸入框 -->
          <input v-model="onlyColored" type="checkbox" :disabled="!palette" @change="inputEl?.focus()" />
          {{ t('rulePage.onlyMyTagsColored') }}
        </label>
        <TagNameModeToggle class="eqt-search-popup__names" />
        <button
          class="eqt-search-popup__close"
          type="button"
          :aria-label="t('settings.close')"
          :title="t('settings.close')"
          @click="emit('close')"
        ><X :size="18" aria-hidden="true" /></button>
      </div>
      <NamespaceFilter v-model="selectedNs" class="eqt-search-popup__filter" />
      <TagWall
        v-if="suggestions.length"
        class="eqt-search-popup__pool"
        :suggestions="suggestions"
        :selected-idx="selectedIdx"
        :state-of="entryStateOf"
        :style-of="styleOf"
        @select="pressEntry"
        @inspect="inspectEntry"
      />
      <div v-else class="eqt-search-popup__pool eqt-search-popup__empty">
        {{ dbReady ? t('tagConfig.noResult') : '' }}
      </div>
      <div class="eqt-search-popup__terms">
        <div class="eqt-search-popup__chips-scroll">
          <SearchTermRows
            class="eqt-search-popup__chips"
            :model-value="modelValue"
            :session-terms="sessionTerms"
            :identity-index="identityIndex"
            @inspect="intro.setPanelTag"
          />
        </div>
      </div>
      <SearchControls
        class="eqt-search-popup__actions"
        show-clear-search
        show-search
        :show-glance="!inGlanceFrame"
        @search="emit('search', 'search')"
      />
      <div class="eqt-search-popup__intro">
        <TagIntroPanel :panel="intro" />
        <p v-if="!introTag" class="eqt-search-popup__intro-hint">{{ t('intro.pickHint') }}</p>
      </div>
    </div>
  </div>
</template>

<style lang="scss">
@use '../../styles/buttons' as *;

// 尺寸要壓過 popup.scss 的 .eqt-popup：同權重時它排在後面，寬高會被它蓋掉
.eqt-popup.eqt-search-popup {
  // 主視窗跟說明是兩塊，加起來置中
  --sp-intro: clamp(15rem, 23vw, 28rem);
  --sp-gap: 10px;
  position: relative;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: calc(clamp(48rem, 80vw, 100rem) - var(--sp-intro) - var(--sp-gap));
  height: calc(100vh - 32px);
  min-height: 0;
  max-height: none;
  margin-right: calc(var(--sp-intro) + var(--sp-gap));
  padding: 10px;
  overflow: visible;
}

.eqt-search-popup__bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
}

.eqt-search-popup .eqt-search-popup__input {
  box-sizing: border-box;
  flex: 1;
  height: 34px;
  margin: 0;
  padding: 0 10px;

  // 旁邊的按鈕跟它齊高
  ~ * {
    height: 34px;
  }
}

.eqt-search-popup__only-colored {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0 6px;
  font-size: var(--eqt-fs-md);
  white-space: nowrap;
  cursor: pointer;
  user-select: none;

  > input {
    margin: 0;
  }

  &:has(> :disabled) {
    opacity: 0.5;
    cursor: default;
  }
}

.eqt-search-popup__names {
  @include btn-toned;
  // btn-toned 是 flex，會把切換鈕疊在同一格的兩種字攤成並排
  display: inline-grid;
  flex: none;
  padding: 0 10px;
}

.eqt-search-popup__close {
  @include btn-icon;
  flex: none;
  width: 34px;
}

.eqt-search-popup .eqt-search-popup__filter {
  flex-flow: row wrap;
  gap: 4px;

  .eqt-namespace-filter__button {
    padding: 3px 10px;
    font-size: var(--eqt-fs-md);
  }
}

.eqt-search-popup__pool {
  flex: 1;
  min-height: 0;
}

.eqt-search-popup__empty {
  padding: 12px;
  color: var(--eqt-text-hint);
  font-size: var(--eqt-fs-md);
  text-align: center;
}

// 放在標籤牆底下：條件變多時縮的是牆的下緣，游標底下的標籤不會移位
.eqt-search-popup__terms {
  flex: none;
  box-sizing: border-box;
  display: flex;
  min-height: 3.5rem;
  max-height: 30%;
  border-radius: var(--eqt-radius-md);
  background: color-mix(in srgb, var(--eqt-text) 5%, var(--eqt-bg));
}

// 外 wrap 負責 scroll、內 chips 只當 grid container——兩者拆開避免 flex item
// 預設 min-height: auto 讓高度限制失效造成內部 row 重疊（無 scrollbar）
.eqt-search-popup__chips-scroll {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
}

.eqt-search-popup__chips {
  padding: 6px 4px 2px;
}

.eqt-search-popup .eqt-search-popup__actions {
  flex: none;
  justify-content: flex-end;
  --controls-height: 30px;
}

.eqt-search-popup__intro {
  position: absolute;
  inset-block: calc(-1 * var(--eqt-border-width));
  left: calc(100% + var(--eqt-border-width) + var(--sp-gap));
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  width: var(--sp-intro);
  border: var(--eqt-border-width) solid var(--eqt-border);
  border-radius: 0.5rem;
  background: var(--eqt-bg);
  box-shadow: var(--eqt-shadow);

  > .eqt-intro-panel {
    flex: 1;
    min-height: 0;
    border-radius: inherit;
  }

  // 中間的縫算 popup 裡面，手滑點到不會把整個視窗關掉
  &::before {
    content: "";
    position: absolute;
    inset-block: 0;
    right: calc(100% + var(--eqt-border-width));
    width: var(--sp-gap);
  }
}

.eqt-search-popup__intro-hint {
  margin: auto;
  padding: 12px;
  color: var(--eqt-text-hint);
  font-size: var(--eqt-fs-md);
  text-align: center;
}
</style>
