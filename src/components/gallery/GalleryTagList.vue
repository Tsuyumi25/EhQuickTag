<script setup lang="ts">
// Gallery 詳情頁的 taglist 接管：
//   - 統一 selection Map<nsRaw, Selection>：tagPick 的按法，positive / negative / or
//     對應 1 / -1 / 'or'，0 用 undefined 代表。每顆鍵切到自己的狀態，同一顆鍵再按關回 0
//   - selection 跟 action 解耦——同一份選擇可以送 search（positive=include /
//     negative=exclude / or=~）也可以送 vote（positive=+1 / negative=−1；or 不投）
//   - drag select 走 cohort 模型：drag 只影響跟起點同態的 chip。起點 0 + 左 = 只激活
//     還沒選的、刷不到已經是 1 的；起點 1 + 左 = 只把 1 關回 0；起點 1 + 右 = 把 1 換成 -1
//   - 任何選取動作都 setPanelTag(chip.tag)：對 x tag 的任何操作都繼續顯示定義，
//     直到 selection 全空才 auto close panel
import { ref, shallowRef, computed, watch, onMounted, onBeforeUnmount, inject } from 'vue'
import { GM } from '$'
import { serializeEntry } from '@/services/search/searchSyntax'
import { findEntryByNsTag, DEFAULT_NS_ORDER, tagDbVersion } from '@/services/tags/tagDb'
import { galleryDblClickLeft, galleryDblClickRight, galleryDblClickLeftNewTabActive, galleryDblClickRightNewTabActive, mouseRoles, type GalleryDblClickAction } from '@/services/store'
import { MOUSE_BUTTONS } from '@/services/mouseRoles'
import { MOUSE_LABEL_KEYS } from '@/utils/mouseLabels'
import { loadMyTagsPalette, type MyTagsPalette } from '@/services/mytags/mytagsPalette'
import { useMyTagsPickLink } from '@/composables/useMyTagsPickLink'
import { bestTier, evidenceOf, parseGalleryUrl, withImport, type Imports } from '@/services/gallery/galleryImport'
import { fetchGallery } from '@/composables/useEhGalleryPreview'
import { openSettings, openGlance, GALLERY_SETTINGS_TAB } from '@/services/appOverlays'
import { useDisplayConfig } from '@/composables/useDisplayConfig'
import { t, isZhLocale, locale } from '@/composables/useI18n'
import { batchVote, type VoteState } from '@/services/gallery/galleryVote'
import { useEqtToast } from '@/composables/useEqtToast'
import { useGalleryHost, parseTaglistRoot, type GalleryTag } from '@/composables/useEhGalleryHost'
import { useGalleryIntroPanel } from '@/composables/useIntroPanel'
import { Settings, BookOpen, Tags, TagPlus, ClipboardPaste, ThumbsDown, ThumbsUp, X, ExternalLink, Search, Eye, ChartColumn } from '@lucide/vue'
import { countSelections, pickOf, selectionOf, stepPick, prefixOf, type TagPick, type Selection } from '@/services/tagPick'
import GalleryAddInline from './GalleryAddInline.vue'
import MyTagsEditor from '@/components/mytags/MyTagsEditor.vue'
import { inGlanceFrame, siteLinkTarget } from '@/utils/glanceFrame'
import { useFetchedMyTagsHost } from '@/composables/useFetchedMyTagsHost'
import GalleryIntroPanel from './GalleryIntroPanel.vue'
import GalleryTagListRows, { type GalleryTagListChip, type GalleryTagListGroup } from './GalleryTagListRows.vue'
import type { TagEntry } from '@/services/tags/tagDb'
import TagStatsModal from './TagStatsModal.vue'

type TagTier = 'gt' | 'gtl' | 'gtw'

const host = useGalleryHost()
const settingsTab = inject(GALLERY_SETTINGS_TAB, 'gallery')

const toast = useEqtToast()

const myTagsPalette = shallowRef<MyTagsPalette | null>(null)
onMounted(async () => {
  try {
    myTagsPalette.value = await loadMyTagsPalette()
  } catch {
    toast.error(t('gallery.myTagsColorsFailed'))
  }
})
const myTagsEditorHost = useFetchedMyTagsHost((palette) => { myTagsPalette.value = palette })

const currentTags = ref<GalleryTag[]>([...host.tags])
const userVotes = ref<Record<string, VoteState>>({})

function syncUserVotesFromTags(): void {
  const v: Record<string, VoteState> = {}
  for (const tag of currentTags.value) {
    if (/\btup\b/.test(tag.voteClass)) v[tag.nsRaw] = 'up'
    else if (/\btdn\b/.test(tag.voteClass)) v[tag.nsRaw] = 'down'
    else v[tag.nsRaw] = null
  }
  userVotes.value = v
}
syncUserVotesFromTags()

function tierOf(cls: string): TagTier {
  if (/\bgtw\b/.test(cls)) return 'gtw'
  if (/\bgtl\b/.test(cls)) return 'gtl'
  return 'gt'
}

let taglistObserver: MutationObserver | null = null
onMounted(() => {
  taglistObserver = new MutationObserver(() => {
    // batch vote 期間 skip：dispatchBatch 第一封 (ups) 回來會寫入 tagpaneHtml
    // 觸發 mutation，此時 syncUserVotesFromTags 會把第二封 (downs) 的 optimistic
    // 狀態抹掉，造成 UI 短暫閃爍。batch 結束後 finally 會手動補一次 sync
    if (votePending.value) return
    currentTags.value = parseTaglistRoot(host.taglistEl)
    syncUserVotesFromTags()
  })
  taglistObserver.observe(host.taglistEl, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  })
})
onBeforeUnmount(() => {
  taglistObserver?.disconnect()
})

const { translatedNameOf } = useDisplayConfig()
const { setPanelTag, close: closePanel } = useGalleryIntroPanel()

const selection = ref<Map<string, Selection>>(new Map())

// 候選：還不在這本 taglist 上、使用者想投上去的標籤。來源有兩種——picker 手動新增的
// （addedTags），和從別本圖庫導入、這本還沒有的（imports）。候選照 ns 分類，各自一列
// 緊接在同 ns 的真標籤底下，列首和 chip 開頭掛來源記號跟真的標籤區分。
// off 不消失，跟 SearchPanel session terms 同行為；右鍵不能 negative（add 跟 exclude
// 在語意上無關、vote 為本位）
const addedTags = ref<GalleryTag[]>([])
const showAddPopup = ref(false)

// 進 My Tags 模式時拿來決定先編輯哪一顆
const lastTouched = ref('')
function spotlight(tag: GalleryTag): void {
  setPanelTag(tag)
  lastTouched.value = tag.nsRaw
}

// My Tags 模式：動作列翻成 My Tags 編輯列，taglist 改成單選，左鍵點到或刷到哪顆就編輯哪顆。
// 原本的多選先收起來、離開時原樣還回去——進來改個標籤，不該弄丟正準備投票或搜尋的那一批
const myTagsMode = ref(false)
const myTagsTarget = ref('')
let stashedSelection = new Map<string, Selection>()

/** 換編輯對象；選取跟著只剩它。手打的名字不在 taglist 上就不亮任何一顆 */
function pickMyTagsTarget(nsRaw: string): void {
  myTagsTarget.value = nsRaw
  const tag = allTags.value.find(t => t.nsRaw === nsRaw)
  selection.value = tag ? new Map([[nsRaw, 'positive']]) : new Map()
  if (tag) spotlight(tag)
}

function enterMyTags(): void {
  showAddPopup.value = false
  stashedSelection = selection.value
  myTagsMode.value = true
  // 最後碰到的那顆還選著才沿用；選取都清掉了，代表上一個意圖已經結束
  pickMyTagsTarget(selection.value.has(lastTouched.value) ? lastTouched.value : '')
}

function leaveMyTags(): void {
  myTagsMode.value = false
  selection.value = stashedSelection
  stashedSelection = new Map()
}

function onRowSelect(nsRaw: string, mode: Selection): void {
  if (myTagsMode.value) pickMyTagsTarget(nsRaw)
  else setSelection(nsRaw, mode)
}

// 導入不替使用者選任何一顆。這本已經有的標籤不重複列出，改在 chip 開頭掛佐證記號：
// 別本是實線 / 虛線，就是這個標籤在別處站得住腳的程度；這本已經是實線的就不必了
const imports = shallowRef<Imports>(new Map())
const importBusy = ref(false)

const currentNsRaws = computed(() => new Set(currentTags.value.map(t => t.nsRaw)))

// tagid=0 placeholder：batchVote 只用 nsRaw、native vote() 路徑不會走到候選 chip
function candidateTag(nsRaw: string, tierClass = 'gt'): GalleryTag {
  const colon = nsRaw.indexOf(':')
  return {
    tagid: 0,
    ns: colon > 0 ? nsRaw.slice(0, colon) : '',
    raw: colon > 0 ? nsRaw.slice(colon + 1) : nsRaw,
    nsRaw,
    tierClass,
    voteClass: '',
  }
}

/**
 * 不在原 taglist 上的候選，每個 nsRaw 一份。導入的照別本最穩的線型畫 chip 邊框，
 * 點線也照畫；手動新增的沒有來源可參考，用預設的實線
 */
const candidates = computed<GalleryTag[]>(() => {
  const out = new Map<string, GalleryTag>()
  for (const [nsRaw, sources] of imports.value) {
    if (currentNsRaws.value.has(nsRaw)) continue
    out.set(nsRaw, candidateTag(nsRaw, bestTier(sources)))
  }
  for (const tag of addedTags.value) {
    if (!currentNsRaws.value.has(tag.nsRaw) && !out.has(tag.nsRaw)) out.set(tag.nsRaw, tag)
  }
  return [...out.values()]
})

/** 原 taglist + 候選，每個 nsRaw 一份。送出、查詢都走這份 */
const allTags = computed(() => [...currentTags.value, ...candidates.value])

function buildChipView(tag: GalleryTag, isCandidate: boolean): GalleryTagListChip {
  const token = serializeEntry({ ns: tag.ns, raw: tag.raw })
  const entry = findEntryByNsTag(tag.ns, tag.raw)
  const sources = imports.value.get(tag.nsRaw) ?? []
  const tier = tierOf(tag.tierClass)
  return {
    tag,
    token,
    display: translatedNameOf(tag.ns, tag.raw) ?? tag.raw,
    selected: selection.value.get(tag.nsRaw),
    tier,
    iconUrl: entry?.iconUrl,
    personalTag: myTagsPalette.value?.[tag.nsRaw],
    candidate: !isCandidate ? null : imports.value.has(tag.nsRaw) ? 'imported' : 'added',
    evidence: evidenceOf(tag.nsRaw, sources, isCandidate ? null : tier),
    sources: sources.map(s => s.title).join('\n'),
  }
}

// 每個 ns 先一列真標籤，候選緊接一列在它底下；這本沒有的 ns 只有候選列，照預設順序
// 接在後面，未知的殿後
const groups = computed<GalleryTagListGroup[]>(() => {
  void tagDbVersion.value

  const real = new Map<string, GalleryTagListChip[]>()
  for (const tag of currentTags.value) {
    if (!real.has(tag.ns)) real.set(tag.ns, [])
    real.get(tag.ns)!.push(buildChipView(tag, false))
  }
  const pending = new Map<string, GalleryTagListChip[]>()
  for (const tag of candidates.value) {
    if (!pending.has(tag.ns)) pending.set(tag.ns, [])
    pending.get(tag.ns)!.push(buildChipView(tag, true))
  }
  const order = [
    ...real.keys(),
    ...[...pending.keys()].filter(ns => !real.has(ns)).sort((a, b) => nsRank(a) - nsRank(b)),
  ]

  const knownNs = new Set(DEFAULT_NS_ORDER)
  const result: GalleryTagListGroup[] = []
  for (const ns of order) {
    const label = knownNs.has(ns) ? t(`ns.${ns}`) : ns
    const chips = real.get(ns)
    if (chips) result.push({ key: ns, label, candidate: false, chips })
    const extra = pending.get(ns)
    if (extra) result.push({ key: `${ns}__candidates`, label: chips ? '' : label, candidate: true, chips: extra })
  }
  return result
})

function nsRank(ns: string): number {
  const at = DEFAULT_NS_ORDER.indexOf(ns)
  return at < 0 ? DEFAULT_NS_ORDER.length : at
}

const selectionCounts = computed(() => countSelections(selection.value.values()))
const selectedCount = computed(() => selection.value.size)
const selectionBadges = computed(() => [
  { kind: 'positive', text: `+${selectionCounts.value.positive}`, n: selectionCounts.value.positive },
  { kind: 'or', text: `~${selectionCounts.value.or}`, n: selectionCounts.value.or },
  { kind: 'negative', text: `-${selectionCounts.value.negative}`, n: selectionCounts.value.negative },
].filter(b => b.n > 0))

const votePending = ref(false)
// 按鈕上只看得到贊成、反對各幾個，看不出反對要用哪顆鍵選；鍵位跟著使用者自己的滑鼠設定
const voteHint = computed(() => {
  const keyOf = (role: Selection) => t(MOUSE_LABEL_KEYS[MOUSE_BUTTONS.find(button => mouseRoles.value[button] === role)!])
  return t('gallery.voteHint', { up: keyOf('positive'), down: keyOf('negative') })
})

// 每份標籤區（/g/ 頁、閱讀器浮層、預覽框）各管各的標籤數據視窗。登入帳號的 UID 從投票憑證拿：
// /g/ 頁讀頁面上的 apiuid，閱讀器讀抓回來的那份 /g/ 頁；沒登入時是 -1
const statsOpen = ref(false)
const statsUid = ref<number | null>(null)
function openStats(): void {
  const uid = host.voteContext()?.apiuid
  statsUid.value = uid !== undefined && uid > 0 ? uid : null
  statsOpen.value = true
}

// === selection update ===
// target 是按下的鍵；落點由 tagPick 決定。
// 「新增」row 的 chip 不能停在 -1——只有這本已經有的標籤能投反對，純候選 add 跟 exclude 在語意上無關
const CANDIDATE_PICKS: ReadonlySet<TagPick> = new Set<TagPick>([0, 1, 'or'])
function setSelection(nsRaw: string, target: Selection): void {
  const cur = pickOf(selection.value.get(nsRaw))
  const allowed = currentNsRaws.value.has(nsRaw) ? undefined : CANDIDATE_PICKS
  const nextSelection = selectionOf(stepPick(cur, target, allowed))
  if (nextSelection === selection.value.get(nsRaw)) return

  const next = new Map(selection.value)
  if (nextSelection) next.set(nsRaw, nextSelection)
  else next.delete(nsRaw)
  selection.value = next
}

// === GalleryAddInline picker 對接 ===
function onPickFromAdd(entry: TagEntry, mode: Selection): void {
  // dedup：先看是不是已在原 taglist 或候選；若是直接改原 chip，不重複加進 addedTags
  const tag = allTags.value.find(t => t.nsRaw === entry.fullTag)

  if (tag) {
    // 面板要在任何 click 都刷到當前 tag：即使 selection 沒變（缺格原地不動）
    // 使用者仍然是「在看這個 tag」，面板該同步過去
    spotlight(tag)
    setSelection(tag.nsRaw, mode)
    return
  }

  // 全新 entry 會變成候選，候選停不了 -1
  if (mode === 'negative') return

  const newAdded = candidateTag(entry.fullTag)
  addedTags.value = [...addedTags.value, newAdded]
  const next = new Map(selection.value)
  next.set(newAdded.nsRaw, mode)
  selection.value = next
  spotlight(newAdded)
}

const CLIPBOARD_ECHO_LIMIT = 80

async function importFromClipboard(): Promise<void> {
  if (importBusy.value) return
  let text: string
  try {
    text = (await navigator.clipboard.readText()).trim()
  } catch {
    toast.error(t('gallery.importPasteFailed'))
    return
  }
  const target = parseGalleryUrl(text)
  if (!target) {
    const echo = text.length > CLIPBOARD_ECHO_LIMIT ? `${text.slice(0, CLIPBOARD_ECHO_LIMIT)}…` : text
    toast.error(text ? t('gallery.importNotGallery', { text: echo }) : t('gallery.importClipboardEmpty'))
    return
  }
  importBusy.value = true
  // 網址是哪個站都只取 gid / token、抓目前這個站：跨站 fetch 會被 CORS 擋，而同一本在
  // 兩站的 gid、token 和 taglist 是同一份。只在 exhentai 上的本子從 e-hentai 抓不到，
  // 會落到下面的失敗提示
  const detail = await fetchGallery(target.gid, target.token)
  importBusy.value = false
  if (!detail) {
    toast.error(t('gallery.importFailed'))
    return
  }
  imports.value = withImport(imports.value, detail)
}

function setPanelTagById(nsRaw: string): void {
  const tag = allTags.value.find(t => t.nsRaw === nsRaw)
  if (tag) spotlight(tag)
}

// Gallery Tagging guide：中文 locale 走 /Chinese 分頁、韓文走 /Korean、其他走英文 root
// （ehwiki 沒有 /Japanese，所以日文也落英文 root）
const wikiUrl = computed(() => {
  if (isZhLocale()) return 'https://ehwiki.org/wiki/Gallery_Tagging/Chinese'
  if (locale.value === 'ko') return 'https://ehwiki.org/wiki/Gallery_Tagging/Korean'
  return 'https://ehwiki.org/wiki/Gallery_Tagging'
})

// === Taglist 背景雙擊 action ===
// 跟 TagBar / SearchPopup 同 pattern：@dblclick 走左鍵；右鍵沒有原生 dblclick
// event，靠 contextmenu 500ms threshold 手動偵測
let lastRightClickTime = 0

// 排除 chip（保留 single-click cycle）跟 ns label（純視覺元素、不該當 target）
function isInteractiveTaglist(e: MouseEvent): boolean {
  return !!(e.target as HTMLElement).closest('.eqt-gallery-chip, .eqt-gallery-taglist__label')
}

function onTaglistDblClick(e: MouseEvent): void {
  if (isInteractiveTaglist(e)) return
  e.preventDefault()
  window.getSelection()?.removeAllRanges()
  execGalleryDblClickAction(galleryDblClickLeft.value, galleryDblClickLeftNewTabActive.value)
}

function onTaglistContextMenu(e: MouseEvent): void {
  // preventDefault 一律呼叫——gallery 對 chip 右鍵已有「negative select via drag
  // machine」的設計，browser context menu 該全域擋掉才不會跟變紅的 chip 打架
  // （跟原本 @contextmenu.prevent 同語意；不採 TagBar / SearchPopup 的 guard-first
  // pattern，那兩個場景沒有 chip right-click 的既有語意）
  e.preventDefault()
  if (isInteractiveTaglist(e)) return
  const now = Date.now()
  if (now - lastRightClickTime < 500) {
    execGalleryDblClickAction(galleryDblClickRight.value, galleryDblClickRightNewTabActive.value)
    lastRightClickTime = 0
  } else {
    lastRightClickTime = now
  }
}

function execGalleryDblClickAction(action: GalleryDblClickAction, newTabActive: boolean): void {
  // My Tags 模式的選取只是「正在編輯哪一顆」，拿去搜尋或投票都不是使用者要的
  if (myTagsMode.value) return
  switch (action) {
    case 'none': return
    case 'search': onSearchCurrent(); return
    case 'searchNewTab': doSearchNewTab(newTabActive); return
    case 'glance': if (searchHref.value) glanceAndClear(); return
    case 'vote': onSendBatchVotes(); return
    case 'clearSelection': onClearSelection(); return
    case 'openAdd': showAddPopup.value = !showAddPopup.value; return
  }
}

function selectedTerms(): string[] {
  const tokens: string[] = []
  for (const group of groups.value) {
    for (const chip of group.chips) {
      if (chip.selected) tokens.push(`${prefixOf(chip.selected)}${chip.token}`)
    }
  }
  return tokens
}

function buildSearchUrl(): string | null {
  const tokens = selectedTerms()
  if (!tokens.length) return null
  const url = new URL('/', window.location.href)
  url.searchParams.set('f_search', tokens.join(' '))
  return url.href
}

function doSearchNewTab(activate: boolean): void {
  const href = buildSearchUrl()
  if (!href) return
  Promise.resolve(GM.openInTab(href, { active: activate })).catch(() => {})
  onClearSelection()
}

const searchHref = computed(buildSearchUrl)

// 連結交給瀏覽器開：左鍵與中鍵開完才清選取，晚一拍是為了不讓 href 在導航前就被換掉。
// 右鍵選單開的分頁抓不到時機，選取留著
function clearAfterOpen(event: MouseEvent): void {
  if (event.type === 'auxclick' && event.button !== 1) return
  setTimeout(onClearSelection)
}

// 跟搜尋一樣，送出這次選取就清掉；網址先交出去再清，清完 searchHref 就變 null 了
function glanceAndClear(): void {
  if (searchHref.value) openGlance(searchHref.value)
  onClearSelection()
}

function onSearchCurrent(): void {
  const href = buildSearchUrl()
  if (!href) return
  window.location.href = href
  // navigation 觸發，component 即將卸載——不用 clearSelection
}

const myTagsPick = useMyTagsPickLink(selectedTerms, () => toast.error(t('gallery.myTagsOpenFailed')))
const myTagsHref = computed(() => selectedTerms().length ? myTagsPick.href.value : galleryMyTagsUrl.href)

const galleryRef = parseGalleryUrl(host.galleryUrl)
const galleryMyTagsUrl = new URL('/mytags', location.origin)
if (galleryRef) {
  galleryMyTagsUrl.hash = new URLSearchParams({
    eqt_gid: String(galleryRef.gid),
    eqt_token: galleryRef.token,
  }).toString()
}

function tagsFor(target: Selection): GalleryTag[] {
  // 原 taglist + 候選都要收：vote batch / search 兩條都共用這個
  return allTags.value
    .filter(t => selection.value.get(t.nsRaw) === target)
}

async function onSendBatchVotes(): Promise<void> {
  if (votePending.value) return
  const ups = tagsFor('positive')
  const downs = tagsFor('negative')
  if (ups.length === 0 && downs.length === 0) return

  votePending.value = true
  // EH 是 delta model：對已 down 的 tag 投 +1 是「撤銷 down」而非「變 up」，
  // 對已 up 的 tag 投 -1 是「撤銷 up」。cross-direction 時 optimistic 設 null
  // 等 server tagpaneHtml 回來再 sync 真實狀態
  for (const tag of ups) {
    const cur = userVotes.value[tag.nsRaw]
    userVotes.value[tag.nsRaw] = cur === 'down' ? null : 'up'
  }
  for (const tag of downs) {
    const cur = userVotes.value[tag.nsRaw]
    userVotes.value[tag.nsRaw] = cur === 'up' ? null : 'down'
  }

  // 記下這個 batch 涵蓋了哪些「新增」placeholder：vote 成功後 EH server 會
  // 把新 tag 寫進 gallery taglist，回傳的 tagpaneHtml 一刷 currentTags 就會包含，
  // 我們可以清掉 placeholder（保留會導致同一 nsRaw 在 currentTags + 候選雙列）。
  // imports 不動：它記的是別本的 taglist，投上去之後就改當這個標籤的佐證
  const addedBefore = new Set(addedTags.value.map(t => t.nsRaw))
  const votedAddedIds = [...ups, ...downs]
    .map(t => t.nsRaw)
    .filter(id => addedBefore.has(id))

  try {
    let allOk = true
    if (ups.length) allOk = (await dispatchBatch(ups, 1)) && allOk
    if (downs.length) allOk = (await dispatchBatch(downs, -1)) && allOk
    if (allOk) {
      if (votedAddedIds.length) {
        const removed = new Set(votedAddedIds)
        addedTags.value = addedTags.value.filter(t => !removed.has(t.nsRaw))
      }
      // 成功才清 selection：失敗時保留讓使用者可以直接 retry
      onClearSelection()
    }
  } finally {
    votePending.value = false
    // batch 期間 MutationObserver 都 skip 了，補一次把 server 最終狀態收回來
    currentTags.value = parseTaglistRoot(host.taglistEl)
    syncUserVotesFromTags()
  }
}

async function dispatchBatch(tags: GalleryTag[], voteValue: 1 | -1): Promise<boolean> {
  const response = await batchVote(host.voteContext(), tags, voteValue)
  if (response.tagpaneHtml) {
    host.taglistEl.innerHTML = response.tagpaneHtml
  } else if (response.error) {
    syncUserVotesFromTags()
  }
  if (response.error) toast.error(response.error)
  if (response.needsLogin) toast.warning(t('gallery.sessionExpired'))
  if (response.redirect) toast.info(`Redirect: ${response.redirect}`)
  return !response.error && !response.needsLogin
}

function onClearSelection(): void {
  selection.value = new Map()
}

// selection 全空時 auto close panel（user 也可 panel 內 close button 手動關）
watch(selection, () => {
  if (selection.value.size === 0) closePanel()
})
</script>

<template>
  <GalleryTagListRows
    :groups="groups"
    scene="gallery"
    :user-votes="userVotes"
    :single="myTagsMode"
    :reveal-my-tags="myTagsMode"
    @select="onRowSelect"
    @inspect="setPanelTagById"
    @dblclick="onTaglistDblClick"
    @contextmenu="onTaglistContextMenu"
  />

  <!-- My Tags 模式時動作列翻成編輯列：同一個位置、同一個時間只做一件事 -->
  <MyTagsEditor
    v-if="myTagsMode"
    class="eqt-gallery-mytags"
    row
    :tag="myTagsTarget"
    :host="myTagsEditorHost"
    @update:tag="pickMyTagsTarget"
    @close="leaveMyTags"
  />
  <!-- Action 區：排法與分組寫在 gallery-taglist.scss 的 .eqt-gallery-actions；導入讀剪貼簿裡的圖庫網址 -->
  <div v-else class="eqt-gallery-actions">
    <div class="eqt-gallery-actions__split eqt-gallery-actions__split--search">
      <component
        :is="searchHref ? 'a' : 'button'"
        class="eqt-gallery-actions__split-btn eqt-gallery-actions__split-btn--search"
        v-bind="searchHref ? { href: searchHref, target: siteLinkTarget, rel: 'noopener' } : { type: 'button', disabled: true }"
        @click="clearAfterOpen"
        @auxclick="clearAfterOpen"
      >
        <span class="eqt-gallery-actions__icon-label">
          <Search :size="14" />
          <span>{{ t('tagbar.search') }}</span>
        </span>
        <span v-if="selectionBadges.length" class="eqt-gallery-actions__badges">
          <span
            v-for="b in selectionBadges"
            :key="b.kind"
            class="eqt-gallery-actions__badge"
            :class="`eqt-gallery-actions__badge--${b.kind}`"
          >{{ b.text }}</span>
        </span>
      </component>
      <button
        v-if="!inGlanceFrame"
        type="button"
        class="eqt-gallery-actions__split-btn eqt-gallery-actions__split-btn--glance"
        :title="t('gallery.glanceHint')"
        :disabled="!searchHref"
        @click="glanceAndClear"
      >
        <Eye :size="14" />
        <span>{{ t('gallery.glance') }}</span>
      </button>
    </div>

    <button
      type="button"
      class="eqt-gallery-actions__btn eqt-gallery-actions__btn--clear"
      :title="t('gallery.clearSelection')"
      :disabled="selectedCount === 0"
      @click="onClearSelection"
    >
      <X :size="14" />
      <span>{{ t('common.clear') }}</span>
    </button>

    <div class="eqt-gallery-actions__split eqt-gallery-actions__split--tools">
      <a
        class="eqt-gallery-actions__split-btn eqt-gallery-actions__split-btn--wiki"
        :href="wikiUrl"
        target="_blank"
        rel="noopener noreferrer"
        :title="t('gallery.wiki')"
      >
        <BookOpen :size="14" />
        <span>{{ t('gallery.wiki') }}</span>
      </a>
      <button
        type="button"
        class="eqt-gallery-actions__split-btn eqt-gallery-actions__split-btn--settings"
        :title="t('settings.title')"
        @click="openSettings(settingsTab)"
      >
        <Settings :size="14" />
        <span>{{ t('settings.title') }}</span>
      </button>
    </div>

    <button
      type="button"
      class="eqt-gallery-actions__btn eqt-gallery-actions__btn--stats"
      :title="t('gallery.statsTitle')"
      @click="openStats"
    >
      <ChartColumn :size="14" />
      <span>{{ t('gallery.stats') }}</span>
    </button>

    <!-- 新增與導入都是往這本加標籤，切成同一格的兩半，跟下排 My Tags 那格對齊 -->
    <div class="eqt-gallery-actions__split eqt-gallery-actions__split--add">
      <button
        type="button"
        class="eqt-gallery-actions__split-btn eqt-gallery-actions__split-btn--half eqt-gallery-actions__split-btn--add"
        :title="t('gallery.addTags')"
        @click="showAddPopup = !showAddPopup"
      >
        <TagPlus :size="14" />
        <span>{{ t('gallery.addShort') }}</span>
      </button>
      <button
        type="button"
        class="eqt-gallery-actions__split-btn eqt-gallery-actions__split-btn--half eqt-gallery-actions__split-btn--import"
        :title="t('gallery.importHint')"
        :disabled="importBusy"
        @click="importFromClipboard"
      >
        <ClipboardPaste :size="14" />
        <span>{{ t('gallery.importShort') }}</span>
      </button>
    </div>

    <!-- My Tags 一格兩用：左邊在封面位開編輯區，右邊照舊帶著選取開 /mytags -->
    <div class="eqt-gallery-actions__split eqt-gallery-actions__split--mytags">
      <button
        type="button"
        class="eqt-gallery-actions__split-btn eqt-gallery-actions__split-btn--panel"
        :title="t('gallery.myTagsPanel')"
        @click="enterMyTags"
      >
        <Tags :size="14" />
        <span>{{ t('gallery.myTags') }}</span>
      </button>
      <a
        v-if="myTagsHref"
        class="eqt-gallery-actions__split-btn eqt-gallery-actions__split-btn--open"
        :href="myTagsHref"
        :target="siteLinkTarget"
        rel="noopener"
        :title="t('gallery.openInMyTags')"
        @pointerdown="myTagsPick.persist"
        @keydown.enter="myTagsPick.persist"
        @click="clearAfterOpen"
        @auxclick="clearAfterOpen"
      >
        <ExternalLink :size="14" />
        <span>{{ selectedCount || t('gallery.myTagsAll') }}</span>
      </a>
      <button
        v-else
        type="button"
        class="eqt-gallery-actions__split-btn eqt-gallery-actions__split-btn--open"
        :title="t('gallery.openInMyTags')"
        disabled
      >
        <ExternalLink :size="14" />
        <span>{{ selectedCount }}</span>
      </button>
    </div>

    <button
      type="button"
      class="eqt-gallery-actions__btn eqt-gallery-actions__btn--vote"
      :title="voteHint"
      :disabled="selectedCount === 0 || votePending"
      @click="onSendBatchVotes"
    >
      <span class="eqt-gallery-actions__tally">
        <span class="eqt-gallery-actions__icon-label">
          <ThumbsUp :size="13" /><span class="eqt-gallery-actions__count">{{ selectionCounts.positive }}</span>
        </span>
        <span class="eqt-gallery-actions__icon-label">
          <ThumbsDown :size="13" /><span class="eqt-gallery-actions__count">{{ selectionCounts.negative }}</span>
        </span>
      </span>
      <span>{{ t('gallery.vote') }}</span>
    </button>
  </div>
  <TagStatsModal v-if="statsOpen" :uid="statsUid" @close="statsOpen = false" />

  <GalleryAddInline
    v-if="showAddPopup"
    :selection="selection"
    @pick="onPickFromAdd"
    @close="showAddPopup = false"
  />
  <GalleryIntroPanel />
</template>
