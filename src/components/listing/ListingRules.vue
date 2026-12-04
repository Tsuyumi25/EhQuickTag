<script setup lang="ts">
// 列表頁：選標籤送規則頁，並把規則頁存下來的圖庫規則套回真實圖庫外觀。
import { computed, h, onBeforeUnmount, onMounted, ref, render, shallowRef, watch, watchEffect } from 'vue'
import { useFloating, autoUpdate, flip, offset, shift } from '@floating-ui/vue'
import { Ban, ChevronDown, ExternalLink, Eye, Funnel, ListChecks, Search, Settings, Shapes, Tags, UserRound, X } from '@lucide/vue'
import TagChip from '@/components/TagChip.vue'
import RuleDigestTerm from '@/components/rules/RuleDigestTerm.vue'
import GalleryTagListRows, { type GalleryTagListGroup } from '@/components/gallery/GalleryTagListRows.vue'
import MyTagsEditor from '@/components/mytags/MyTagsEditor.vue'
import { useFetchedMyTagsHost } from '@/composables/useFetchedMyTagsHost'
import { useDragSelect } from '@/composables/useDragSelect'
import type { ChipRef } from '@/services/gallery/dragSelectMachine'
import { useListingRuleHost, type ListingChip } from '@/composables/useListingRuleHost'
import { CHIP_CLASS, installChipIcons, paint, type ChipPaint } from '@/services/listing/listingChipDom'
import { CARD_MODIFIERS, CARD_VARS, cardStyle, installMosaicFilters, prefixStyle } from '@/services/listing/ruleCardStyle'
import { chipBadges, myTagsVars } from '@/services/mytags/chipBadges'
import { useMyTagsColors } from '@/composables/useMyTagsColors'
import { useGalleryRuleStore } from '@/composables/useGalleryRuleStore'
import { useSelfRatedStars } from '@/composables/useSelfRatedStars'
import { parseGalleryRef } from '@/composables/useEhSearchListing'
import { useDisplayConfig } from '@/composables/useDisplayConfig'
import { t } from '@/composables/useI18n'
import { DEFAULT_NS_ORDER, entryForTag, tagDbVersion } from '@/services/tags/tagDb'
import { sortByNamespace } from '@/services/listing/tagGroups'
import { litButtonPicks } from '@/services/listing/searchPicks'
import { usePageSearch } from '@/composables/usePageSearch'
import {
  conditionRange, resolveRuleEffects, type GalleryProbe, type RuleEffects,
} from '@/services/listing/galleryRules'
import type { DigestTerm } from '@/services/listing/ruleDigest'
import { parseTerm, serializeEntry } from '@/services/search/searchSyntax'
import { tokenIdentity } from '@/services/search/tagState'
import { markEntriesOffPure, syncFromSearchPure, type TermEntry } from '@/services/search/sessionState'
import { prefixOf, pickOf, selectionOf, stepPick, type Selection } from '@/services/tagPick'
import { loadMyTagsPalette, type MyTagsPalette } from '@/services/mytags/mytagsPalette'
import { useMyTagsPickLink } from '@/composables/useMyTagsPickLink'
import { openGlance, openRule, openRules, openSettings, rulesCollapsed, showRules } from '@/services/appOverlays'
import {
  lines, listingDockAlwaysVisible, listingMyTagsColorsEnabled, listingMyTagsMarksEnabled,
  listingMyTagsScoresEnabled, listingRulesPaused, listingTagSelectEnabled, listingTagsEnabled,
} from '@/services/store'
import { useEqtToast } from '@/composables/useEqtToast'
import '@/styles/listing-rules.scss'
import { inGlanceFrame, siteLinkTarget } from '@/utils/glanceFrame'

const { items, chips } = useListingRuleHost({ tagsEnabled: () => listingTagsEnabled.value })
// 圖庫規則是圖庫列表強化的一部分：關掉時規則也不套用，跟暫停一樣
const rulesActive = computed(() => listingTagsEnabled.value && !listingRulesPaused.value)
// 選取做在 chip 上：標籤沒換成 chip 時沒有東西可選
const tagSelectEnabled = computed(() => listingTagsEnabled.value && listingTagSelectEnabled.value)
const { translatedName } = useDisplayConfig()
const toast = useEqtToast()
const myTagsPalette = shallowRef<MyTagsPalette | null>(null)
const myTagsEditorHost = useFetchedMyTagsHost((palette) => { myTagsPalette.value = palette })
let paletteLoading = false
watch(() => items.value.length > 0, async available => {
  if (!available || myTagsPalette.value || paletteLoading) return
  paletteLoading = true
  try {
    myTagsPalette.value = await loadMyTagsPalette()
  } catch {
    toast.error(t('gallery.myTagsColorsFailed'))
  } finally {
    paletteLoading = false
  }
})
const { rules, error: rulesError } = useGalleryRuleStore()
const selfRatedStars = useSelfRatedStars(items, rules, () => toast.error(t('rulePage.selfRatedFailed')))
const searchHovered = ref(false)
const searchPinned = ref(false)
const searchMenu = computed(() => searchPinned.value || searchHovered.value)
function closeSearchMenu() {
  searchPinned.value = false
  searchHovered.value = false
}
const dock = shallowRef<HTMLElement | null>(null)
const searchPanel = ref<HTMLElement | null>(null)
const selection = ref(new Map<string, Selection>())
const dockSessionTerms = ref<TermEntry[]>([])
// My Tags 模式：dock 翻成 My Tags 編輯列，列表上的標籤改成單選，點或刷到哪顆就編輯哪顆。
// 原本的選取（連同搜尋選單裡的歷史詞）先收起來、離開時原樣還回去
const myTagsMode = ref(false)
const myTagsTarget = ref('')

const { floatingStyles: searchFloatingStyles } = useFloating(dock, searchPanel, {
  placement: 'top',
  strategy: 'absolute',
  middleware: [flip(), shift({ padding: 8 })],
  whileElementsMounted: autoUpdate,
})

const labels = computed(() => {
  void tagDbVersion.value
  const names = new Set(items.value.flatMap(item => item.tags.map(tag => tag.name)))
  return new Map([...names].map(full => {
    const entry = entryForTag(full)
    return [full, translatedName(entry) ?? entry.raw]
  }))
})
function display(full: string): string {
  const known = labels.value.get(full)
  if (known) return known
  const entry = entryForTag(full)
  return translatedName(entry) ?? entry.raw
}

const tagChipStyle = useMyTagsColors()

function colorVars(personal: NonNullable<MyTagsPalette[string]>): Record<string, string> {
  return myTagsVars(tagChipStyle(personal))
}

// My Tags 模式改的就是配色、權重、標記；外觀關著的話改完 chip 不會變，編輯期間暫時全開，不寫回設定
const appearance = computed(() => myTagsMode.value
  ? { colors: true, scores: true, marks: true }
  : { colors: listingMyTagsColorsEnabled.value, scores: listingMyTagsScoresEnabled.value, marks: listingMyTagsMarksEnabled.value })

function chipPaint(chip: ListingChip): ChipPaint {
  const personal = myTagsPalette.value?.[chip.name]
  return {
    display: display(chip.name),
    selection: selection.value.get(chip.name),
    colors: appearance.value.colors && personal ? colorVars(personal) : undefined,
    siteColors: appearance.value.colors,
    ...chipBadges({
      weight: personal?.weight, hidden: personal?.hidden ?? false, watch: personal?.watch ?? false,
      showScore: appearance.value.scores, showMarks: appearance.value.marks,
    }),
  }
}

// 列表一頁頁接下去會有上萬顆 chip。調色盤、設定、名稱這些少見的變動才全部重畫一次；
// 選取時只重畫狀態有變的那幾個名稱。paint 只寫有變的部分，重畫沒變的 chip 不會動到 DOM
const chipsByName = computed(() => {
  const grouped = new Map<string, ListingChip[]>()
  for (const chip of chips.value) {
    const list = grouped.get(chip.name)
    if (list) list.push(chip)
    else grouped.set(chip.name, [chip])
  }
  return grouped
})
watch(
  [chips, myTagsPalette, labels, appearance],
  () => {
    for (const chip of chips.value) paint(chip.element, chipPaint(chip))
  },
  { immediate: true },
)
watch(selection, (next, previous) => {
  for (const name of new Set([...next.keys(), ...previous.keys()])) {
    if (next.get(name) === previous.get(name)) continue
    for (const chip of chipsByName.value.get(name) ?? []) paint(chip.element, chipPaint(chip))
  }
})

const tagTiers = computed(() => new Map(chips.value.map(chip => [chip.name, chip.tier])))
const DOCK_NS_ORDER: readonly string[] = [...DEFAULT_NS_ORDER, 'uploader']
function dockGroups(keys: readonly string[]): GalleryTagListGroup[] {
  void tagDbVersion.value
  const groups = new Map<string, GalleryTagListGroup>()
  for (const full of keys) {
    const entry = entryForTag(full)
    let group = groups.get(entry.ns)
    if (!group) {
      group = {
        key: entry.ns,
        label: DEFAULT_NS_ORDER.includes(entry.ns) ? t(`ns.${entry.ns}`) : entry.ns === 'uploader' ? t('rulePage.uploader') : entry.ns,
        candidate: false,
        chips: [],
      }
      groups.set(entry.ns, group)
    }
    const tier = tagTiers.value.get(full) ?? 'gt'
    group.chips.push({
      tag: { tagid: 0, ns: entry.ns, raw: entry.raw, nsRaw: full, tierClass: tier, voteClass: '' },
      token: full,
      display: translatedName(entry) ?? entry.raw,
      selected: selection.value.get(full),
      tier,
      iconUrl: entry.iconUrl,
      personalTag: myTagsPalette.value?.[full],
      candidate: null,
      evidence: null,
      sources: '',
    })
  }
  return sortByNamespace([...groups.values()], group => group.key, DOCK_NS_ORDER)
}

// tagbar 上亮著的按鈕留在搜尋框裡的標籤，在 dock 裡另成一組「目前搜尋」。每次進頁面都不選，
// 要的人用那一組的勾選框一次帶進來，再一顆顆調整；帶進來之後就是普通的選取
const { searchText } = usePageSearch()
const searchPicks = computed(() => litButtonPicks(lines, searchText.value))
const searchKeys = computed(() => new Set(searchPicks.value.map(pick => pick.key)))
const searchGroups = computed(() => dockGroups(searchPicks.value.map(pick => pick.key)))
const pickedSearchCount = computed(() => searchPicks.value.filter(pick => selection.value.has(pick.key)).length)

function toggleSearchPicks(): void {
  const next = new Map(selection.value)
  if (pickedSearchCount.value === searchPicks.value.length) {
    for (const { key } of searchPicks.value) next.delete(key)
  } else {
    for (const { key, selection: state } of searchPicks.value) if (!next.has(key)) next.set(key, state)
  }
  selection.value = next
}

const sessionGroups = computed(() => dockGroups(dockSessionTerms.value.flatMap(term => {
  const parsed = parseTerm(term.positive)
  // 上傳者在搜尋語法裡是 uploader: 限定詞，沒有 namespace；選取的 key 跟列表上的 chip 一樣寫成 uploader:名稱
  const full = parsed.qualifier === 'uploader' ? `uploader:${parsed.tag}` : `${parsed.namespace}:${parsed.tag}`
  return searchKeys.value.has(full) ? [] : [full]
})))
// dock 開不開跟選取分開：選了第一個標籤時打開，取消選取不會收起來，只有關閉會——關閉一律連選取一起清掉。
// 規則頁開著時 dock 一直在：預覽、返回與關閉都在這裡，沒選標籤也要按得到
const dockOpen = ref(false)
watch(() => selection.value.size, (size, before) => {
  if (size > 0 && before === 0) dockOpen.value = true
})
// 規則頁的 dock 是規則介面的一部分，不受列表的標籤選取設定影響
const dockVisible = computed(() => showRules.value || myTagsMode.value
  || (items.value.length > 0 && tagSelectEnabled.value && (dockOpen.value || listingDockAlwaysVisible.value)))
function closeDock() {
  leaveMyTags()
  clearSelection()
  dockOpen.value = false
}
// 規則頁不論從哪裡關（dock 上的關閉、規則頁右上角、Esc），都跟 dock 的關閉同一件事。
// 從圖庫上的規則名稱直接開規則頁時，dock 要讓給規則介面，My Tags 模式先收掉
watch(showRules, (open, wasOpen) => {
  if (open) leaveMyTags()
  if (wasOpen && !open) closeDock()
})
watch(dockVisible, visible => {
  if (visible) return
  closeSearchMenu()
})

const effects = computed(() => {
  const resolved = new Map<number, RuleEffects>()
  for (const item of items.value) {
    const rating = item.selfRated ? selfRatedStars.value.get(parseGalleryRef(item.href)?.gid ?? -1) ?? null : item.rating
    const probe: GalleryProbe = {
      tags: item.tagSet, complete: item.complete, rating, pages: item.pages, category: item.category, uploader: item.uploader,
    }
    resolved.set(item.id, resolveRuleEffects(rulesActive.value ? rules.value : [], probe))
  }
  return resolved
})

const labelTargets = computed(() => items.value.flatMap(item => {
  const labels = effects.value.get(item.id)?.labels ?? []
  return item.labelAnchor && labels.length ? [{ id: item.id, anchor: item.labelAnchor, labels }] : []
}))

const prefixTargets = computed(() => items.value.flatMap(item => {
  const prefixes = effects.value.get(item.id)?.prefixes ?? []
  return item.titleAnchor && prefixes.length ? [{ id: item.id, anchor: item.titleAnchor, prefixes }] : []
}))

function toneStyle(tone: string | null) {
  return tone ? { '--eqt-listing-rules-tone': tone } : undefined
}

// 命中原因：滑鼠停在（或鍵盤移到）圖庫上的規則名稱時浮出來
type ShownLabel = RuleEffects['labels'][number]
const whyAnchor = shallowRef<HTMLElement | null>(null)
const whyLabel = shallowRef<ShownLabel | null>(null)
const whyPanel = ref<HTMLElement | null>(null)
const { floatingStyles: whyFloatingStyles } = useFloating(whyAnchor, whyPanel, {
  placement: 'bottom',
  middleware: [offset(4), flip(), shift({ padding: 8 })],
  whileElementsMounted: autoUpdate,
})
function showWhy(event: Event, label: ShownLabel) {
  whyAnchor.value = event.currentTarget as HTMLElement
  whyLabel.value = label
}
function hideWhy() {
  whyAnchor.value = null
  whyLabel.value = null
}
// 點規則名稱會打開規則頁，關掉時規則頁把焦點還給這顆（RulePage 的 opener）。那一下是歸還焦點、
// 不是使用者移過來，不浮說明；之後滑鼠移進來或用 Tab 移過來照常
let returningFocusTo: HTMLElement | null = null
function pickLabel(ruleId: number) {
  returningFocusTo = whyAnchor.value
  hideWhy()
  openRule(ruleId)
}
function focusLabel(event: FocusEvent, label: ShownLabel) {
  if (event.currentTarget === returningFocusTo) {
    returningFocusTo = null
    return
  }
  showWhy(event, label)
}
// 命中的條件用規則頁摘要那一套 chip 畫，跟規則頁、列表上的標籤是同一種樣子
const whyTerms = computed<DigestTerm[]>(() => {
  const evidence = whyLabel.value?.evidence
  if (!evidence) return []
  return [
    ...evidence.categories.map(category => ({ kind: 'category', category, exclude: false }) as const),
    ...evidence.uploaders.map(uploader => ({ kind: 'uploader', uploader, exclude: false }) as const),
    ...evidence.tags.map(tag => ({ kind: 'tag', tag, exclude: false }) as const),
    ...evidence.ranges.map(condition => ({ kind: 'range', field: condition.kind, range: conditionRange(condition), exclude: false }) as const),
  ]
})
watch(labelTargets, targets => {
  if (whyAnchor.value && !targets.some(target => target.anchor.contains(whyAnchor.value))) hideWhy()
})

function clearEffects(item: { root: HTMLElement }) {
  item.root.classList.remove(...CARD_MODIFIERS.map(name => `eqt-listing-rules__gallery--${name}`))
  for (const name of CARD_VARS) item.root.style.removeProperty(name)
}

watchEffect(() => {
  for (const item of items.value) {
    const { modifiers, vars } = cardStyle(effects.value.get(item.id)!)
    for (const name of CARD_MODIFIERS) item.root.classList.toggle(`eqt-listing-rules__gallery--${name}`, modifiers[name])
    for (const name of CARD_VARS) {
      const value = vars[name]
      if (value === null) item.root.style.removeProperty(name)
      else if (item.root.style.getPropertyValue(name) !== value) item.root.style.setProperty(name, value)
    }
  }
})
watch(rulesError, key => {
  if (key) toast.error(t(key))
})

let lastTouched = ''
function selectTag(tag: string, press: Selection) {
  const current = selection.value.get(tag)
  const state = selectionOf(stepPick(pickOf(current), press))
  if (state === current) return
  const next = new Map(selection.value)
  if (!state) {
    const id = tokenIdentity(serializeEntry(entryForTag(tag)))
    if (id) dockSessionTerms.value = markEntriesOffPure(dockSessionTerms.value, new Set([id]))
    next.delete(tag)
  } else {
    next.set(tag, state)
    lastTouched = tag
  }
  selection.value = next
}

let stashed: { selection: Map<string, Selection>; terms: TermEntry[] } | null = null

/** 換編輯對象；選取跟著只剩它。手打的名字這一頁沒有就不亮任何一顆 */
function pickMyTagsTarget(tag: string) {
  myTagsTarget.value = tag
  selection.value = chipsByName.value.has(tag) ? new Map([[tag, 'positive']]) : new Map()
}
// 列表會一路接下一頁：手打的名字當時這一頁沒有，之後長出來了就補亮
watch(() => myTagsMode.value && chipsByName.value.has(myTagsTarget.value), (present) => {
  if (present) pickMyTagsTarget(myTagsTarget.value)
})

function enterMyTags() {
  closeSearchMenu()
  stashed = { selection: selection.value, terms: dockSessionTerms.value }
  myTagsMode.value = true
  // 最後碰到的那顆還選著才沿用；選取都清掉了，代表上一個意圖已經結束
  pickMyTagsTarget(selection.value.has(lastTouched) ? lastTouched : '')
}

function leaveMyTags() {
  if (!myTagsMode.value) return
  myTagsMode.value = false
  if (!stashed) return
  selection.value = stashed.selection
  // 選取一換，searchDraft 的 watch 會同步改寫歷史詞；要等它跑完再蓋回去
  dockSessionTerms.value = stashed.terms
  stashed = null
}

function pressTag(tag: string, press: Selection) {
  if (myTagsMode.value) pickMyTagsTarget(tag)
  else selectTag(tag, press)
}

const chipByElement = computed(() => new Map(chips.value.map(chip => [chip.element, chip])))
const tagAreas = computed(() => new Set(chips.value.map(chip => chip.area)))
let suppressContextMenu = false

function chipFor(target: EventTarget | null) {
  if (!(target instanceof Element)) return undefined
  const element = target.closest<HTMLElement>(`.${CHIP_CLASS}`)
  return element ? chipByElement.value.get(element) : undefined
}

function chipAt(x: number, y: number): ChipRef | null {
  const chip = chipFor(document.elementFromPoint(x, y))
  if (!chip) return null
  return { id: chip.name, state: pickOf(selection.value.get(chip.name)) }
}

const { onAreaMouseDown } = useDragSelect({
  chipAt,
  applySelection: pressTag,
  takeOver: true,
  single: () => myTagsMode.value,
})

function ownsTagArea(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || target.closest('.eqt-listing-rules')) return false
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (tagAreas.value.has(element as HTMLElement)) return true
    if (element.matches('a, button, input, select, textarea, [contenteditable]')) return false
  }
  return false
}

function captureTagEvent(event: MouseEvent) {
  const chip = chipFor(event.target)
  const owned = !!chip || ownsTagArea(event.target)
  // tag 區裡的左、中、右鍵都歸我們；tag 區外面照原生行為
  const ours = event.button === 0 || event.button === 1 || event.button === 2
  if (event.type === 'mousedown') {
    if (!ours) return
    suppressContextMenu = owned && event.button === 2
    if (owned) onAreaMouseDown(event)
    return
  }
  if (event.type === 'contextmenu' && suppressContextMenu) {
    suppressContextMenu = false
    event.preventDefault()
    event.stopImmediatePropagation()
    return
  }
  if (!owned || !ours) return
  if (event.type === 'pointerdown' || event.type === 'pointerup') {
    event.stopImmediatePropagation()
    return
  }
  if (event.type === 'click' && event.detail === 0 && chip) {
    pressTag(chip.name, 'positive')
  }
  event.preventDefault()
  event.stopImmediatePropagation()
}

// auxclick 是中鍵放開時的那一下：chip 包在連結裡時，不攔它瀏覽器會照樣開新分頁
const capturedEvents = ['mousedown', 'pointerdown', 'pointerup', 'click', 'auxclick', 'dblclick', 'contextmenu', 'dragstart'] as const
function clearSelection() {
  selection.value = new Map()
  dockSessionTerms.value = []
}
function keydown(event: KeyboardEvent) {
  if (!items.value.length) return
  if (event.key === 'Escape') closeSearchMenu()
}
const selectedTerms = computed(() => [...selection.value].map(([tag, state]) =>
  `${prefixOf(state)}${serializeEntry(entryForTag(tag))}`))
const searchDraft = computed(() => selectedTerms.value.join(' '))
watch(searchDraft, text => {
  dockSessionTerms.value = syncFromSearchPure(text, dockSessionTerms.value)
}, { flush: 'sync' })
const myTagsPick = useMyTagsPickLink(() => selectedTerms.value, () => toast.error(t('gallery.myTagsOpenFailed')))
const myTagsHref = myTagsPick.href
// 左鍵與中鍵開完才清選取，晚一拍是為了不讓 href 在導航前就被換掉；右鍵選單開的分頁抓不到時機，選取留著
function clearAfterOpen(event: MouseEvent): void {
  if (event.type === 'auxclick' && event.button !== 1) return
  setTimeout(clearSelection)
}
// 跟搜尋一樣，送出這次選取就清掉；網址先交出去再清，清完 searchHref 就變 null 了
function glanceAndClear(): void {
  if (searchHref.value) openGlance(searchHref.value)
  clearSelection()
}
function openRulesEditor() {
  openRules(selectedTerms.value)
  clearSelection()
}
const searchHref = computed(() => {
  if (!selection.value.size) return null
  const url = new URL('/', location.origin)
  url.searchParams.set('f_search', searchDraft.value)
  return url.href
})
// 關掉標籤選取時不攔任何事件，點標籤照原生行為；已經選了的一併清掉，不然標籤上的選取色會留著
function listenTagEvents(enabled: boolean) {
  for (const name of capturedEvents) {
    if (enabled) document.addEventListener(name, captureTagEvent, true)
    else document.removeEventListener(name, captureTagEvent, true)
  }
}
watch(tagSelectEnabled, enabled => {
  listenTagEvents(enabled)
  if (!enabled) closeDock()
})
function svgOf(icon: typeof Eye): string {
  const holder = document.createElement('div')
  render(h(icon), holder)
  const svg = holder.innerHTML
  render(null, holder)
  return svg
}

onMounted(() => {
  installMosaicFilters(document)
  installChipIcons({ eye: svgOf(Eye), ban: svgOf(Ban), user: svgOf(UserRound) })
  document.addEventListener('keydown', keydown)
  listenTagEvents(tagSelectEnabled.value)
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', keydown)
  listenTagEvents(false)
  for (const item of items.value) clearEffects(item)
})
</script>

<template>
  <Teleport v-for="target in labelTargets" :key="target.id" :to="target.anchor">
    <TagChip
      v-for="label in target.labels" :key="label.ruleId"
      class="eqt-listing-rules__label" :class="{ 'eqt-listing-rules__label--toned': label.tone }"
      :full="label.text" :display="label.text" :show-score="false" :show-marks="false" :style="toneStyle(label.tone)"
      @pick="pickLabel(label.ruleId)"
      @mouseenter="showWhy($event, label)" @mouseleave="hideWhy" @focusin="focusLabel($event, label)" @focusout="hideWhy"
    ><template #lead><Funnel aria-hidden="true" /></template></TagChip>
  </Teleport>

  <Teleport v-for="target in prefixTargets" :key="target.id" :to="target.anchor">
    <span
      v-for="prefix in target.prefixes" :key="prefix.ruleId" class="eqt-listing-rules__prefix" :style="prefixStyle(prefix)"
    >{{ prefix.text }}</span>
  </Teleport>

  <Teleport to="body">
    <div
      v-if="whyLabel" ref="whyPanel" class="eqt-listing-rules eqt-listing-rules__why" :style="[whyFloatingStyles, toneStyle(whyLabel.tone)]"
      role="tooltip" translate="no"
    >
      <span class="eqt-listing-rules__why-title"><Funnel aria-hidden="true" />{{ whyLabel.text }}</span>
      <RuleDigestTerm v-for="(term, index) in whyTerms" :key="index" :term="term" />
    </div>
  </Teleport>

  <Teleport to="body">
    <aside v-if="dockVisible" ref="dock" class="eqt-listing-rules__floating" translate="no">
      <!-- My Tags 模式時 dock 整條翻成編輯列，跟圖庫頁翻動作列同一件事；關掉就翻回原本的 dock -->
      <MyTagsEditor
        v-if="myTagsMode"
        class="eqt-listing-rules__mytags-editor"
        row
        :tag="myTagsTarget"
        :host="myTagsEditorHost"
        @update:tag="pickMyTagsTarget"
        @close="leaveMyTags"
      />
      <div v-else class="eqt-listing-rules__dock">
        <div class="eqt-listing-rules__dock-tools">
          <template v-if="!showRules">
            <button type="button" class="eqt-listing-rules__settings" @click="openSettings('listing')"><Settings aria-hidden="true" />{{ t('settings.title') }}</button>
            <span class="eqt-listing-rules__separator" aria-hidden="true" />
          </template>
          <!-- 兩種 dock 都把取消選取放在選取數的左邊，跟它操作的東西貼在一起 -->
          <button
            type="button" class="eqt-listing-rules__deselect" :title="t('gallery.clearSelection')"
            :disabled="selection.size === 0" @click="clearSelection"
          >
            <X aria-hidden="true" />{{ t('common.clear') }}
          </button>
          <div
            class="eqt-listing-rules__search-menu"
            @mouseenter="searchHovered = true"
            @mouseleave="searchHovered = false"
          >
            <button
              type="button" class="eqt-listing-rules__selection-count"
              :aria-expanded="searchMenu" :aria-pressed="searchPinned"
              aria-live="polite" @click="searchPinned = !searchPinned"
            >
              <ListChecks aria-hidden="true" />
              <span>{{ t('listingRules.selectedCount', { n: selection.size }) }}</span>
              <ChevronDown class="eqt-listing-rules__menu-chevron" aria-hidden="true" />
            </button>
            <div
              v-if="searchMenu" ref="searchPanel"
              class="eqt-listing-rules__search-popover"
              :style="searchFloatingStyles" translate="no"
            >
              <section class="eqt-listing-rules__panel eqt-listing-rules__search-panel">
                <header class="eqt-listing-rules__header">
                  <strong>{{ t('listingRules.selectedCount', { n: selection.size }) }}</strong>
                  <label v-if="searchPicks.length" class="eqt-listing-rules__search-picks">
                    <input
                      type="checkbox"
                      :checked="pickedSearchCount === searchPicks.length"
                      :indeterminate="pickedSearchCount > 0 && pickedSearchCount < searchPicks.length"
                      @change="toggleSearchPicks"
                    />
                    <span>{{ t('listingRules.currentSearch') }}</span>
                  </label>
                  <button type="button" :aria-label="t('listingRules.close')" @click="closeSearchMenu">×</button>
                </header>
                <template v-if="searchPicks.length">
                  <GalleryTagListRows
                    :groups="searchGroups"
                    scene="listing"
                    @select="selectTag"
                    @contextmenu.prevent
                  />
                  <hr v-if="sessionGroups.length" class="eqt-listing-rules__panel-divider" />
                </template>
                <GalleryTagListRows
                  :groups="sessionGroups"
                  scene="listing"
                  @select="selectTag"
                  @contextmenu.prevent
                />
              </section>
            </div>
          </div>
          <span class="eqt-listing-rules__separator" aria-hidden="true" />
          <!-- 規則介面開著時 dock 只做規則的事；右端的關閉跟規則介面的關閉同一件事，關掉之後才回到平常的 dock -->
          <template v-if="showRules">
            <!-- 預覽排在 dock 正中間；預覽中這顆換成回到規則介面，圖示與「圖庫規則」同一個漏斗 -->
            <button
              type="button" class="eqt-listing-rules__preview" :aria-pressed="rulesCollapsed" aria-keyshortcuts="Space"
              @click="rulesCollapsed = !rulesCollapsed"
            >
              <span class="eqt-listing-rules__preview-labels">
                <span :class="{ 'eqt-listing-rules__preview-spare': rulesCollapsed }">
                  <Eye aria-hidden="true" />{{ t('rulePage.preview') }}
                </span>
                <span :class="{ 'eqt-listing-rules__preview-spare': !rulesCollapsed }">
                  <Funnel aria-hidden="true" />{{ t('rulePage.backToRules') }}
                </span>
              </span>
              <kbd class="eqt-listing-rules__kbd">{{ t('rulePage.spaceKey') }}</kbd>
            </button>
            <button
              type="button" class="eqt-listing-rules__carry" :disabled="selection.size === 0" @click="openRulesEditor"
            ><Shapes aria-hidden="true" />{{ t('listingRules.carryToMaterials') }}</button>
          </template>
          <template v-else>
            <button type="button" class="eqt-listing-rules__rules-toggle" @click="openRulesEditor"><Funnel aria-hidden="true" />{{ t('listingRules.rules') }}</button>
            <span class="eqt-listing-rules__separator" aria-hidden="true" />
            <button type="button" class="eqt-listing-rules__mytags" :title="t('gallery.myTagsPanel')" @click="enterMyTags">
              <Tags aria-hidden="true" />{{ t('gallery.myTags') }}
            </button>
            <a
              v-if="myTagsHref" class="eqt-listing-rules__mytags-open" :href="myTagsHref" :target="siteLinkTarget" rel="noopener" :title="t('gallery.openInMyTags')"
              @pointerdown="myTagsPick.persist" @keydown.enter="myTagsPick.persist" @click="clearAfterOpen" @auxclick="clearAfterOpen"
            ><ExternalLink aria-hidden="true" />{{ selection.size }}</a>
            <button v-else type="button" class="eqt-listing-rules__mytags-open" :title="t('gallery.openInMyTags')" disabled>
              <ExternalLink aria-hidden="true" />{{ selection.size }}
            </button>
            <span class="eqt-listing-rules__separator" aria-hidden="true" />
            <a
              v-if="searchHref" class="eqt-listing-rules__search" :href="searchHref" :target="siteLinkTarget" rel="noopener noreferrer"
              @click="clearAfterOpen" @auxclick="clearAfterOpen"
            ><Search aria-hidden="true" />{{ t('tagbar.search') }}</a>
            <button v-else type="button" class="eqt-listing-rules__search" disabled><Search aria-hidden="true" />{{ t('tagbar.search') }}</button>
            <!-- 預覽框裡的列表也有 dock，那裡不給預覽入口，免得一層套一層 -->
            <button
              v-if="!inGlanceFrame" type="button" class="eqt-listing-rules__glance" :disabled="!searchHref"
              :title="t('gallery.glanceHint')" @click="glanceAndClear"
            ><Eye aria-hidden="true" />{{ t('gallery.glance') }}</button>
          </template>
        </div>
        <!-- 規則頁開著時關的是規則頁，showRules 的 watch 會接著關 dock；兩種情況選取都會清掉。
             設成始終顯示時，普通 dock 關不掉，清選取交給左邊的取消選取 -->
        <template v-if="showRules || !listingDockAlwaysVisible">
          <span class="eqt-listing-rules__separator" aria-hidden="true" />
          <button type="button" class="eqt-listing-rules__close" @click="showRules ? showRules = false : closeDock()">
            <X aria-hidden="true" />{{ t('listingRules.close') }}
          </button>
        </template>
      </div>
    </aside>
  </Teleport>
</template>
