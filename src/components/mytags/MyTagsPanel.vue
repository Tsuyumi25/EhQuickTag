<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, provide, reactive, shallowRef, watch } from 'vue'
import { until, useElementBounding, useMediaQuery } from '@vueuse/core'
import { ArrowLeftFromLine, ArrowRightFromLine, ExternalLink, Settings } from '@lucide/vue'
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { isZhLocale, t } from '@/composables/useI18n'
import { useEqtToast } from '@/composables/useEqtToast'
import MyTagsTagList from '@/components/mytags/MyTagsTagList.vue'
import MyTagsCatalog from '@/components/mytags/MyTagsCatalog.vue'
import MyTagsEditor from '@/components/mytags/MyTagsEditor.vue'
import MyTagsPreview from '@/components/mytags/MyTagsPreview.vue'
import MyTagsGallery from '@/components/mytags/MyTagsGallery.vue'
import MyTagsEhTopbar from '@/components/mytags/MyTagsEhTopbar.vue'
import EqtNumberField from '@/components/EqtNumberField.vue'
import AnchoredPopover from '@/components/AnchoredPopover.vue'
import { fetchGallery, type GalleryDetail } from '@/composables/useEhGalleryPreview'
import {
  useEhMyTagsHost, fetchTagSet, fetchThresholds,
  type MyTagRow, type TagSetSnapshot,
} from '@/composables/useEhMyTagsHost'
import { fetchListing } from '@/composables/useEhSearchListing'
import { useMyTagsSampleFetcher } from '@/composables/useMyTagsSampleFetcher'
import {
  outcomeOf, enabledTagRows,
  type PreviewItem, type TagFacts, type TagImpact,
} from '@/services/mytags/mytagsScore'
import { createSampleScores, type SampleFilter } from '@/services/mytags/mytagsSampleScores'
import {
  listingUrl,
  type SampleGallery, type Verdict,
} from '@/services/mytags/mytagsSamples'
import {
  createSampleStore,
  importedSamples,
  sampleClearVersion,
} from '@/services/mytags/mytagsSampleStore'
import {
  stage, restage, stateOf, applyTagPatch, effective, unstage, markMovingEdits, reconcileMovedEdits, acknowledgeWrite,
  type EditMap, type TagState,
} from '@/services/mytags/mytagsEdits'
import { emptyBulkDraft, planTagChanges } from '@/services/mytags/mytagsBulk'
import {
  createEditStore, emptyFilter,
  type TagFilter,
} from '@/services/mytags/mytagsEditStore'
import { setUserTag, pageCredentials } from '@/services/mytags/mytagsApi'
import { patchConfig } from '@/services/ehConfig'
import { serializeEntry } from '@/services/search/searchSyntax'
import { myTagsExcludedCategories, myTagsPanelZoom, myTagsLayouts } from '@/services/store'
import { openSettings } from '@/services/appOverlays'
import { askConfirm } from '@/services/confirmDialog'
import { colorUsage, tagColors, type TagAppearance } from '@/services/mytags/mytagsColors'
import { MYTAGS_COLOR_USAGE, useMyTagsColors } from '@/composables/useMyTagsColors'
import { buildMyTagsPalette, saveMyTagsPalette } from '@/services/mytags/mytagsPalette'
import { readLastSeen, saveLastSeen } from '@/services/mytags/mytagsLastSeen'
import { useMyTagsSource } from '@/composables/useMyTagsSource'
import type { TagEntry } from '@/services/tags/tagDb'
import { addedRow, type MyTagsEditorHost, type MyTagsWish, type NewTagSubmission } from '@/services/mytags/mytagsEditorHost'
import { siteLinkTarget } from '@/utils/glanceFrame'

const host = useEhMyTagsHost()!
const tagChipStyle = useMyTagsColors()

const toast = useEqtToast()

const layoutStorage = {
  getItem: (name: string): string | null => myTagsLayouts.value[name] ?? null,
  setItem: (name: string, value: string): void => { myTagsLayouts.value[name] = value },
}

/** 一次「抓取樣本」最多翻幾頁 EH */
const MAX_FETCH = 6
const SIDE_DEFAULT_SIZE = 28
const EDITOR_DEFAULT_SIZE = 45

const liveRows = ref<MyTagRow[]>(host.readRows())
const otherSets = ref<TagSetSnapshot[]>([])
const edits = ref<EditMap>({})
const bulkDraft = ref(emptyBulkDraft())
// 樣本有好幾萬本，深層 reactive 會讓每次讀取逐欄過 Proxy。兩份都只整份替換
const galleries = shallowRef<Record<string, SampleGallery>>({})
const verdicts = shallowRef<Record<string, Verdict>>({})
const editStore = createEditStore()
const sampleStore = createSampleStore()
const storageReady = ref(false)
const ehTopbarOpen = ref(false)
const helpOpen = ref(false)
const helpAnchor = ref<HTMLElement | null>(null)
const topbar = ref<HTMLElement | null>(null)
const { bottom: topbarBottom } = useElementBounding(topbar)
const wikiUrl = computed(() => `https://ehwiki.org/wiki/My_Tags${isZhLocale() ? '/Chinese' : ''}`)
// 說明文案的專有名詞走 placeholder，翻譯只排語序，值與樣式一律由這裡給
const helpTerms = computed<Record<string, string>>(() => ({
  threshold: t('bars.threshold'),
  preview: t('preview.title'),
  blocked: t('preview.filterLeft'),
  shown: t('preview.filterRight'),
  block: t('preview.shouldBlock'),
  keep: t('preview.shouldKeep'),
  anthology: 'other:anthology',
  webtoon: 'other:webtoon',
}))

function helpSegments(text: string): { text: string; term: boolean }[] {
  return text.split(/(\{\w+\})/).filter(Boolean).map((part) => {
    const term = helpTerms.value[part.slice(1, -1)]
    return term ? { text: term, term: true } : { text: part, term: false }
  })
}

const helpUsageLines = computed(() => t('panel.helpUsage').split('\n').map(helpSegments))
const narrowLayout = useMediaQuery('(max-width: 900px)')
const sidePanel = ref<InstanceType<typeof SplitterPanel> | null>(null)
const editorPanel = ref<InstanceType<typeof SplitterPanel> | null>(null)
const catalogTag = ref('')
const previewTarget = ref<string | null>(null)
const editorWish = shallowRef<MyTagsWish | null>(null)

const filterThreshold = ref<number | null>(null)
/** EH 上現在的門檻。跟 filterThreshold 不一樣就代表這格也還沒送出去 */
const savedThreshold = ref<number | null>(null)
const markedOnly = ref(false)
const expungedOnly = ref(false)
const writeBusy = ref('')
function acceptSamples(samples: SampleGallery[]): void {
  const next = { ...galleries.value }
  for (const gallery of samples) next[String(gallery.gid)] = gallery
  galleries.value = next
}
const currentFetcher = useMyTagsSampleFetcher({
  fetchPage: (tag, cursor, signal) => fetchListing(listingUrl(term(tag), location.origin, cursor), signal),
  accept: acceptSamples,
  maxPages: MAX_FETCH,
})
const expungedFetcher = useMyTagsSampleFetcher({
  fetchPage: (tag, cursor, signal) => fetchListing(listingUrl(term(tag), location.origin, cursor, true), signal),
  accept: acceptSamples,
  maxPages: MAX_FETCH,
})

/** 攤開在預覽下方的那一本。整頁抓回來，判斷才有一張封面以外的依據 */
const openedGallery = ref<GalleryDetail | null>(null)
const galleryBusy = ref(false)
/** 同一本不用抓第二次 */
const galleryCache = new Map<number, GalleryDetail>()

const filter = ref<TagFilter>(emptyFilter())
const pickHash = ref(location.hash)
const { tags: pickedTags, message: pickMessage } = useMyTagsSource(pickHash)
function refreshPickHash(): void { pickHash.value = location.hash }


// ---- 合併所有標籤集 ----

// ⚠️ 同一個標籤可能同時存在於兩組。清單裡列兩次、計分只採一份的話，畫面會說一套、
// 算另一套——所以這裡就去重，當前組那份優先（它是頁面上活的那個）
const rows = computed<MyTagRow[]>(() => {
  const byName = new Map<string, MyTagRow>()
  for (const r of [...otherSets.value.flatMap((s) => s.rows), ...liveRows.value]) {
    byName.set(r.full, r)
  }
  return [...byName.values()]
})

const setColors = computed<Record<string, string>>(() => {
  const out: Record<string, string> = { [host.currentSet]: host.defaultColor }
  for (const s of otherSets.value) out[s.value] = s.defaultColor
  return out
})

/** API 已接受，但原生輸入框還停在舊值——重讀原生時要蓋回去，否則已存狀態會倒退 */
const accepted = new Map<number, TagState>()

/** API 已接受後，直接更新 rows 這份已儲存狀態。 */
function acceptWrite(id: number, state: TagState): void {
  accepted.set(id, state)
  liveRows.value = liveRows.value.map((row) => row.id === id ? { ...row, ...state } : row)
  otherSets.value = otherSets.value.map((set) => ({
    ...set,
    rows: set.rows.map((row) => row.id === id ? { ...row, ...state } : row),
  }))
}

const setOrder = host.tagSets.map((set) => set.value)
const account = pageCredentials()?.apiuid
/** 這次開頁還沒從 EH 讀到的標籤集 */
const unread = ref(setOrder.filter((value) => value !== host.currentSet))
/** 沒讀到的那幾組，手上有上次的內容 */
const recalled = ref(false)
const refreshing = ref(true)

/** 缺一組標籤集也算得出名單，看起來完整，去向卻是錯的，所以到齊才算 */
const previewStatus = computed(() => {
  if (unread.value.length && !recalled.value) return refreshing.value ? 'loading' : 'failed'
  return refreshing.value && activeThreshold.value === null ? 'loading' : 'ready'
})

/** 換上這幾組。沒啟用的不進計分，所以不留；同一顆標籤在兩組都有時後面的優先，順序得跟著 EH */
function replaceSets(sets: readonly TagSetSnapshot[]): void {
  const byValue = new Map(otherSets.value.map((set) => [set.value, set]))
  for (const set of sets) byValue.set(set.value, set)
  byValue.delete(host.currentSet)
  otherSets.value = setOrder.flatMap((value) => byValue.get(value) ?? []).filter((set) => set.enabled)
}

const paletteSets = computed<TagSetSnapshot[]>(() => {
  const current: TagSetSnapshot = {
    value: host.currentSet,
    name: host.tagSets.find((s) => s.selected)?.name ?? host.currentSet,
    enabled: host.enabled,
    defaultColor: host.defaultColor,
    rows: liveRows.value,
  }
  const byValue = new Map<string, TagSetSnapshot>([[current.value, current]])
  for (const set of otherSets.value) byValue.set(set.value, set)
  const order = setOrder.length ? setOrder : [current.value]
  return order.flatMap((value) => byValue.get(value) ?? [])
})

/** 搬移或刪除沒有成功的回應，手上的標籤列不一定跟 EH 一致 */
let setsStale = false

/** 把目前這份存起來，給圖庫那邊配色、也給下次開頁先用。有一組不是這次從 EH 讀到的就不存 */
function publishPalette(): void {
  if (unread.value.length || setsStale) return
  if (account) saveLastSeen(account, { order: setOrder, threshold: savedThreshold.value, sets: paletteSets.value })
  void saveMyTagsPalette(buildMyTagsPalette(paletteSets.value))
    .catch((error: unknown) => { console.error('palette save failed', error) })
}

const rowMap = computed(() => new Map(rows.value.map((r) => [r.full, r])))
const editPlan = computed(() => planTagChanges(rows.value, edits.value, bulkDraft.value))

function view(row: MyTagRow): TagState {
  return effective(row, editPlan.value.edits)
}

const colorRows = computed(() => rows.value.map((r) => ({ full: r.full, color: view(r).color })))
// 清單裡還沒套用的顏色也算，換到下一個標籤時就能直接沿用
provide(MYTAGS_COLOR_USAGE, computed(() => colorUsage(colorRows.value)))

const selectedSaved = computed(() => (
  previewTarget.value && rowMap.value.has(previewTarget.value) ? previewTarget.value : null
))

function sameFacts(a: TagFacts | null, b: TagFacts | null): boolean {
  return a === b || (!!a && !!b
    && a.weight === b.weight && a.hidden === b.hidden && a.watch === b.watch)
}

const scoringRows = computed(() => enabledTagRows([
  ...otherSets.value,
  { enabled: host.enabled, rows: liveRows.value },
]))
const scoringIds = computed(() => new Set(scoringRows.value.map((row) => row.id)))

// ⭐ 顏色不參與計分，但它跟權重擠在同一份 edits 裡。拖色盤每一格都會換掉 editPlan，
// 讓預覽、影響分佈把所有樣本 × 標籤重算一遍——樣本一多，色盤就卡。所以計分只讀這份
// 事實表，內容沒變時沿用舊的 Map，下游的 computed 就不會被喚醒。
function factsByTag(source: readonly MyTagRow[], previous?: Map<string, TagFacts>): Map<string, TagFacts> {
  const next = new Map<string, TagFacts>()
  for (const r of source) {
    if (editPlan.value.deletedIds.has(r.id)) continue
    const v = view(r)
    next.set(r.full, { weight: v.weight, hidden: v.hidden, watch: v.watch })
  }
  if (!previous || previous.size !== next.size) return next
  for (const [tag, facts] of next) {
    if (!sameFacts(previous.get(tag) ?? null, facts)) return next
  }
  return previous
}
const scoringFacts = computed<Map<string, TagFacts>>((previous) => factsByTag(scoringRows.value, previous))

// 預覽每一顆依序看：編輯單元手上的修改 → 清單的待套用 → EH 現況。單元手上只有一顆，
// 隨時能改能撤，蓋過清單那份也隨時看得回來。顏色一樣不進這份，理由同上
const wishFacts = computed<{ full: string; facts: TagFacts } | null>((previous) => {
  const wish = editorWish.value
  if (!wish) return null
  const facts = { weight: wish.state.weight, hidden: wish.state.hidden, watch: wish.state.watch }
  return previous?.full === wish.full && sameFacts(previous.facts, facts) ? previous : { full: wish.full, facts }
})

const previewFacts = computed<Map<string, TagFacts>>(() => {
  const wish = wishFacts.value
  if (!wish) return scoringFacts.value
  const row = rowMap.value.get(wish.full)
  if (row && !scoringIds.value.has(row.id)) return scoringFacts.value
  return new Map(scoringFacts.value).set(wish.full, wish.facts)
})

function appearance(state: TagState, tagSet: string): TagAppearance {
  return {
    colors: tagColors({
      color: state.color,
      setColor: setColors.value[tagSet] ?? '',
      weight: state.weight,
      hidden: state.hidden,
    }),
    weight: state.weight,
    hidden: state.hidden,
    watch: state.watch,
  }
}

/** chip 的外觀跟計分同一個順序，不讀已存檔的 palette——改了顏色、還沒送出去也要當場看得到 */
function appearanceOf(tag: string): TagAppearance | null {
  const wish = editorWish.value
  if (wish?.full === tag) return appearance(wish.state, wish.tagSet)
  const row = rowMap.value.get(tag)
  if (!row || editPlan.value.deletedIds.has(row.id)) return null
  return appearance(view(row), row.tagSet)
}

const candidateColors = (entry: TagEntry) => appearanceOf(entry.fullTag)?.colors

// 標籤牆照分數與標記的寬度排版；跟計分一樣不讀顏色，拖色盤時整面牆才不必重排。
// 停用的標籤集不計分，標籤還是在清單裡，分數照樣看得到
const listedFacts = computed<Map<string, TagFacts>>((previous) => factsByTag(rows.value, previous))
function candidateFacts(entry: TagEntry): TagFacts | undefined {
  const wish = wishFacts.value
  return wish?.full === entry.fullTag ? wish.facts : listedFacts.value.get(entry.fullTag)
}

// NumberField 暫時沒有有限數字時，不讓空值經 JS coercion 混進計分。
const activeThreshold = computed<number | null>(() => {
  const raw = filterThreshold.value
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null
})

// ---- 樣本 → 兩欄 ----

const sampleScores = createSampleScores()
const scores = computed(() => sampleScores.update(galleries.value, previewFacts.value))

const switches = computed<SampleFilter>(() => ({
  only: markedOnly.value ? verdicts.value : null,
  expunged: expungedOnly.value,
}))
const excludedCategories = computed(() => new Set(myTagsExcludedCategories.value))

/** 能拿來算去向的門檻；標籤集沒到齊時是 null */
const previewThreshold = computed(() => (previewStatus.value === 'ready' ? activeThreshold.value : null))

const previewSides = computed(() => {
  const threshold = previewThreshold.value
  if (threshold === null) return { left: new Uint32Array(), right: new Uint32Array() }
  return scores.value.sides({
    ...switches.value, tag: previewTarget.value, withoutCategories: excludedCategories.value,
  }, threshold)
})

/** 每顆的加減分只有看得到的那幾格要列，輪到才算 */
const itemOf = computed(() => {
  const facts = previewFacts.value
  const threshold = activeThreshold.value ?? 0
  return (gid: number): PreviewItem => {
    const gallery = galleries.value[gid]
    return { gallery, outcome: outcomeOf(gallery.tags, (tag) => facts.get(tag) ?? null, threshold) }
  }
})

const catalogImpact = computed<TagImpact>(() => {
  const threshold = previewThreshold.value
  const impact = catalogTag.value && threshold !== null
    ? scores.value.impact({ ...switches.value, tag: catalogTag.value }, threshold)
    : undefined
  return impact ?? { total: 0, left: 0, right: 0 }
})

const previewSelectedStyle = computed(() => {
  const at = previewTarget.value ? appearanceOf(previewTarget.value) : null
  return at ? tagChipStyle(at.colors) : null
})

/** 一顆標籤在目前樣本裡的去向分佈。清單只畫看得到的那幾列，輪到才算 */
const impactOf = computed(() => {
  const at = scores.value
  const threshold = previewThreshold.value
  const seen = new Map<string, TagImpact | undefined>()
  return (tag: string): TagImpact | undefined => {
    if (threshold === null) return undefined
    if (!seen.has(tag)) seen.set(tag, at.impact({ tag }, threshold))
    return seen.get(tag)
  }
})

// ⭐ 標籤集是主要的篩選，也是唯一會改變「清單裡有哪些標籤」的那個
const sidebarRows = computed(() => (filter.value.set === 'all'
  ? rows.value
  : rows.value.filter((r) => r.tagSet === filter.value.set)))


// ---- 編輯 ----


/** 丟掉所有還沒送出的東西，門檻那格也要跟著回到 EH 上的值 */
function discard(): void {
  edits.value = unstage(edits.value, Object.keys(edits.value).map(Number))
  bulkDraft.value = emptyBulkDraft()
  filterThreshold.value = savedThreshold.value
}

function patch(row: MyTagRow, p: Partial<TagState>): void {
  edits.value = stage(edits.value, row, p)
}

function retireBulk(ids: number[]): void {
  const removed = new Set(ids)
  const remaining = bulkDraft.value.ids.filter(id => !removed.has(id))
  bulkDraft.value = remaining.length
    ? { ...bulkDraft.value, ids: remaining }
    : emptyBulkDraft()
}

/**
 * 門檻也算一筆未送出的改動。
 *
 * ⚠️ 讀不到 EH 上的原值（savedThreshold 是 null）就不能送——那時候我們不知道自己
 * 在覆蓋什麼，而 /uconfig.php 是整份覆蓋。
 */
const thresholdDirty = computed(() =>
  savedThreshold.value !== null
  && typeof filterThreshold.value === 'number'
  && filterThreshold.value !== savedThreshold.value)

const pendingTotal = computed(() =>
  editPlan.value.changes.length + (thresholdDirty.value ? 1 : 0))

async function flush(): Promise<void> {
  if (storageReady.value) await editStore.save(edits.value)
}

function reportStorageError(error: unknown): void {
  console.error('My Tags storage failed', error)
  toast.error(t('panel.localStorageFailed'))
}

/**
 * 逐一送出，不分標籤集。
 *
 * ⭐ `setusertag` 的參數裡沒有 tagset，`tagid` 本身就是全域唯一的——所以「哪一組」
 * 對寫入沒有意義，一次按下去就能把所有組的改動送完。
 *
 * 逐一而不是併發：EH 那邊本來就是單線的，而且它自己的鎖在失敗後不會放掉。順序和
 * 錯誤都自己管，一筆失敗就停下來，不要把後面的也一起吞掉。
 */
async function apply(): Promise<void> {
  if (writeBusy.value || !pendingTotal.value) return
  let todo = editPlan.value.changes
  const credentials = pageCredentials()
  if (todo.some(change => change.write) && !credentials) {
    toast.error(t('panel.noCredentials')); return
  }
  const deletes = todo.filter(change => change.remove)
  if (deletes.length && !await askConfirm(t('panel.deleteConfirmMany', { n: deletes.length }), t('panel.labelDelete'))) return

  const done = new Set<number>()
  let failed = false
  writeBusy.value = t('panel.working')
  try {
    if (!await readBeforeWrite(todo.map((change) => change.row.tagSet))) {
      toast.error(t('panel.applyFailed', { tag: todo[0].row.full, error: 'tagset-unavailable' }))
      return
    }
    todo = editPlan.value.changes
    for (const [i, change] of todo.entries()) {
      if (!change.write || !credentials) continue
      writeBusy.value = t('panel.applying', { i: i + 1, n: todo.length })
      const res = await setUserTag({ id: change.row.id, ...change.state }, credentials)
      if (!res.ok) {
        toast.error(t('panel.applyFailed', { tag: change.row.full, error: res.error }))
        failed = true
        break
      }
      const remaining = acknowledgeWrite(edits.value, change.row.id, change.state, view(change.row))
      acceptWrite(change.row.id, change.state)
      edits.value = remaining
      if (!change.moveTo) {
        done.add(change.row.id)
        retireBulk([change.row.id])
      }
    }

    if (!failed) {
      const actions = new Map<string, MyTagRow[]>()
      for (const change of todo) {
        const target = change.remove ? '0' : change.moveTo
        if (!target) continue
        const batch = actions.get(target)
        if (batch) batch.push(change.row)
        else actions.set(target, [change.row])
      }
      for (const [target, batch] of actions) {
        const result = await executeMass(batch, target)
        result.done.forEach(id => done.add(id))
        if (!result.ok) { failed = true; break }
      }
    }

    if (!failed) {
      bulkDraft.value = emptyBulkDraft()
      if (thresholdDirty.value) await applyThreshold()
    }
  } finally {
    await flush()
    publishPalette()
    writeBusy.value = ''
  }
  if (done.size) toast.success(t('panel.applied', { n: done.size }))
}

/**
 * 門檻住在 /uconfig.php，而那個頁面是整份覆蓋的。
 *
 * ⚠️ `clobbered` 非空代表我們漏收了欄位、把使用者別的設定一起改掉了。那是我們的
 * bug，不是操作失誤，所以要把欄位名原原本本報出來而不是含糊帶過。
 */
async function applyThreshold(): Promise<void> {
  writeBusy.value = t('panel.applyingThreshold')
  const sentThreshold = filterThreshold.value
  const res = await patchConfig('ft', 'ft', String(sentThreshold))
  if (!res.ok) {
    toast.error(t('panel.thresholdFailed', { error: res.error }))
    return
  }
  savedThreshold.value = sentThreshold
  if (res.clobbered.length) {
    toast.warning(t('panel.thresholdClobbered', { fields: res.clobbered.join(', ') }))
  } else {
    toast.success(t('panel.thresholdApplied', { n: sentThreshold ?? 0 }))
  }
}


/**
 * 各組目前有幾列。原生頁面上的數字只在載入當下準，送出後以回應為準，否則滿了的組
 * 還能選、沒滿的組反而被擋
 */
const usedAfter = ref<Record<string, number>>({})
const tagSets = computed(() => host.tagSets.map((set) => (
  set.value in usedAfter.value ? { ...set, used: usedAfter.value[set.value] } : set
)))

/** 送出後把那一組的標籤列換成最新的。當前組住在 liveRows，其餘住在 otherSets */
function absorb(tagSet: string, next: MyTagRow[]): void {
  usedAfter.value = { ...usedAfter.value, [tagSet]: next.length }
  if (tagSet === host.currentSet) { liveRows.value = next; return }
  otherSets.value = otherSets.value.map((s) => (s.value === tagSet ? { ...s, rows: next } : s))
}

/** 已經讀進來的那一組；沒啟用的組不進計分，所以不在這裡 */
function loadedRows(tagSet: string): MyTagRow[] | undefined {
  return tagSet === host.currentSet
    ? liveRows.value
    : otherSets.value.find((s) => s.value === tagSet)?.rows
}

/**
 * 批次刪除 / 搬移。
 *
 * ⭐ 表單認的是 URL 上的 `?tagset=`，不是當前頁面——所以按組拆開分別 POST 就能一次
 * 處理跨組的選取，而且不刷新。`target` 是 `0`（刪除）或目標組。
 */
async function executeMass(rows2: MyTagRow[], target: string): Promise<{ done: number[]; ok: boolean }> {
  await flush()
  const bySet = new Map<string, number[]>()
  for (const row of rows2) {
    const ids = bySet.get(row.tagSet)
    if (ids) ids.push(row.id)
    else bySet.set(row.tagSet, [row.id])
  }

  writeBusy.value = t('panel.working')
  const done: number[] = []
  let ok = true
  for (const [set, ids] of bySet) {
    if (target !== '0') {
      edits.value = markMovingEdits(edits.value, rows2.filter(row => row.tagSet === set), target)
      await flush()
    }
    const next = target === '0'
      ? await host.deleteTags(ids, set)
      : await host.moveTags(ids, target, set)
    if (!next) {
      setsStale = true
      toast.error(t('panel.massFailed'))
      ok = false
      break
    }
    absorb(set, next)
    const remaining = new Set(next.map(row => row.id))
    const applied = ids.filter(id => !remaining.has(id))
    done.push(...applied)
    if (target === '0') edits.value = unstage(edits.value, applied)
    retireBulk(applied)
    if (applied.length !== ids.length) {
      toast.error(t('panel.massFailed'))
      ok = false
      break
    }
  }
  if (target !== '0' && done.length) {
    const got = await fetchTagSet(target)
    if (got) {
      absorb(target, got.rows)
      edits.value = reconcileMovedEdits(edits.value, [
        ...liveRows.value,
        ...otherSets.value.flatMap(set => set.rows),
        ...got.rows,
      ])
    } else {
      setsStale = true
      toast.error(t('panel.massFailed'))
      ok = false
    }
  }
  return { done, ok }
}

/** 立即搬移或刪除（`to` 是 `0`）；編輯區的按鈕走這條，不經 dock */
async function massNow(target: MyTagRow[], to: string): Promise<void> {
  if (!to || writeBusy.value || !target.length) return
  writeBusy.value = t('panel.working')
  try {
    await executeMass(target, to)
  } finally {
    await flush()
    publishPalette()
    writeBusy.value = ''
  }
}


// ---- 樣本 ----

function term(full: string): string {
  const colon = full.indexOf(':')
  return serializeEntry({ ns: full.slice(0, colon), raw: full.slice(colon + 1) })
}

async function grabTag(tag: string, expunged = false): Promise<void> {
  const selected = expunged ? expungedFetcher : currentFetcher
  const other = expunged ? currentFetcher : expungedFetcher
  other.stop()
  markedOnly.value = false
  try {
    await selected.start(tag)
  } catch {
    toast.error(t('panel.sampleFetchFailed'))
  }
}

async function refreshPreview(expunged = false): Promise<void> {
  const tag = previewTarget.value
  if (!tag) { toast.info(t('panel.pickTagFirst')); return }
  await grabTag(tag, expunged)
}

/** 直接指定，不用一格一格輪。只認 gid——判斷本來就綁圖庫不綁設定 */
function setVerdict(gid: number, want: Verdict | null): void {
  const next = { ...verdicts.value }
  if (want) next[String(gid)] = want
  else delete next[String(gid)]
  verdicts.value = next
}

async function openGallery(g: SampleGallery): Promise<void> {
  if (openedGallery.value?.gid === g.gid) { openedGallery.value = null; return }
  const cached = galleryCache.get(g.gid)
  if (cached) { openedGallery.value = cached; return }
  const version = sampleClearVersion.value
  galleryBusy.value = true
  const got = await fetchGallery(g.gid, g.token)
  if (version !== sampleClearVersion.value) return
  galleryBusy.value = false
  if (!got) { toast.error(t('gallery.failed')); return }
  galleryCache.set(g.gid, got)
  openedGallery.value = got
}

/** 攤開的那一本在目前預覽條件下的去向，跟格子上顯示的是同一份 */
const openedOutcome = computed(() => {
  const gid = openedGallery.value?.gid
  if (!gid || !galleries.value[gid] || previewThreshold.value === null) return null
  return itemOf.value(gid).outcome
})

/** 跟計分同一份來源 */
const openedAppearance = computed(() => {
  const out = new Map<string, TagAppearance>()
  const detail = openedGallery.value
  if (!detail) return out
  for (const tag of detail.tags) {
    const at = appearanceOf(tag.full)
    if (at) out.set(tag.full, at)
  }
  return out
})

function select(tag: string): void {
  catalogTag.value = tag
  previewTarget.value = previewTarget.value === tag ? null : tag
  openedGallery.value = null
  if (previewTarget.value && !currentFetcher.hasFetched(tag)) void grabTag(tag)
}

function setCatalogFull(full: string): void {
  catalogTag.value = full
  previewCatalog()
}

/** 編輯區與預覽都在看的那顆，標籤牆上有框；再點一下就兩邊一起卸下 */
const viewedTag = computed(() => (previewTarget.value === catalogTag.value ? catalogTag.value : ''))

function pickCandidate(entry: TagEntry): void {
  if (viewedTag.value === entry.fullTag) {
    setCatalogFull('')
    return
  }
  setCatalogFull(entry.fullTag)
  if (!currentFetcher.hasFetched(entry.fullTag)) void grabTag(entry.fullTag)
}

function previewCatalog(): void {
  previewTarget.value = catalogTag.value || null
  openedGallery.value = null
}

function clearPreviewTarget(): void {
  previewTarget.value = null
  openedGallery.value = null
}

function toggleEhTopbar(): void {
  ehTopbarOpen.value = !ehTopbarOpen.value
}

/**
 * `setusertag` 每次都要送齊權重、隱藏、關注、顏色。手上還是上次記住的那幾組，沒改的欄位
 * 可能早就在別處改過，直接送會蓋掉，所以先從 EH 讀新的
 */
async function readBeforeWrite(tagSets: Iterable<string>): Promise<boolean> {
  const stale = [...new Set(tagSets)].filter((value) => unread.value.includes(value))
  if (!stale.length) return true
  const sets = (await Promise.all(stale.map(fetchTagSet))).filter((set) => set !== null)
  replaceSets(sets)
  const got = new Set(sets.map((set) => set.value))
  unread.value = unread.value.filter((value) => !got.has(value))
  return got.size === stale.length
}

async function saveTag(row: MyTagRow, wanted: TagState): Promise<boolean> {
  if (writeBusy.value) return false
  const credentials = pageCredentials()
  if (!credentials) { toast.error(t('panel.noCredentials')); return false }
  writeBusy.value = t('panel.working')
  try {
    const changed = restage(stateOf(row), undefined, wanted)
    const current = await readBeforeWrite([row.tagSet])
      ? loadedRows(row.tagSet)?.find((r) => r.id === row.id)
      : undefined
    if (!current) { toast.error(t('panel.applyFailed', { tag: row.full, error: 'tagset-unavailable' })); return false }
    const state = applyTagPatch(stateOf(current), changed ?? {})
    const res = await setUserTag({ id: row.id, ...state }, credentials)
    if (!res.ok) { toast.error(t('panel.applyFailed', { tag: row.full, error: res.error })); return false }
    acceptWrite(row.id, state)
    publishPalette()
    return true
  } finally {
    writeBusy.value = ''
  }
}

async function createTag(submission: NewTagSubmission): Promise<MyTagRow | null> {
  if (writeBusy.value) return null
  writeBusy.value = t('panel.working')
  try {
    return await submitTag(submission)
  } finally {
    writeBusy.value = ''
  }
}

async function submitTag(submission: NewTagSubmission): Promise<MyTagRow | null> {
  if (!await readBeforeWrite([submission.tagSet])) { toast.error(t('panel.createFailed')); return null }
  // 認「回應裡多出來的那一列」要跟同一組送出前的列比：EH 可能把輸入的名稱正規化，
  // 不能比對名稱；沒啟用的組沒讀進來，先抓一次
  const before = loadedRows(submission.tagSet) ?? (await fetchTagSet(submission.tagSet))?.rows
  if (!before) { toast.error(t('panel.createFailed')); return null }
  const next = await host.createTag(submission.tagSet, submission)
  if (!next) { toast.error(t('panel.createFailed')); return null }
  absorb(submission.tagSet, next)
  publishPalette()
  const added = addedRow(before, next)
  if (!added) { toast.error(t('panel.createRejected')); return null }
  const wasPreviewed = previewTarget.value === catalogTag.value
  if (rowMap.value.get(added.full)?.id !== added.id) {
    // 沒啟用的組不在清單裡，編輯區留著也改不到它
    const name = host.tagSets.find((set) => set.value === added.tagSet)?.name ?? added.tagSet
    toast.success(t('panel.createdInDisabledSet', { set: name }))
    catalogTag.value = ''
    if (wasPreviewed) clearPreviewTarget()
    return null
  }
  if (wasPreviewed) previewTarget.value = added.full
  return added
}

const editorHost: MyTagsEditorHost = reactive({
  status: 'ready' as const,
  busy: computed(() => !!writeBusy.value),
  sets: tagSets,
  setColors,
  defaultSet: computed(() => host.currentSet),
  colorRows,
  rowOf: (full: string) => rowMap.value.get(full) ?? null,
  // 現況就是這一頁本身，沒有另外要讀的
  load: () => {},
  save: saveTag,
  create: createTag,
  move: (row: MyTagRow, target: string) => massNow([row], target),
  remove: (row: MyTagRow) => massNow([row], '0'),
})

// ---- 封面預載：當前和接下來的先進快取，往下捲就不用等網路 ----

const warmed = new Set<string>()
watch(previewSides, ({ left, right }) => {
  for (const gid of [...left.subarray(0, 36), ...right.subarray(0, 36)]) {
    const url = galleries.value[gid].thumb
    if (!url || warmed.has(url)) continue
    warmed.add(url)
    new Image().src = url
  }
}, { immediate: true })

// ---- 生命週期 ----

function reread(): void {
  liveRows.value = host.readRows().map((row) => {
    const state = accepted.get(row.id)
    return state ? { ...row, ...state } : row
  })
  publishPalette()
}

/**
 * 面板接管原生表單；MyTagsEhTopbar 自己管理 #nb / #lb 的借位與歸還。
 *
 * ⚠️ `overflow: hidden` 動的是宿主頁面的全域狀態，一定要還原乾淨。
 */
function setAppMode(on: boolean): void {
  if (!on) host.restoreEhTopbar()
  host.coverNative(on)
  for (const el of [document.documentElement, document.body]) el.style.overflow = on ? 'hidden' : ''
}

let writes = 0
watch(writeBusy, (label) => { if (label) writes += 1 }, { flush: 'sync' })

async function fetchRemote() {
  for (;;) {
    await until(writeBusy).toBe('')
    const before = writes
    const [{ filter: threshold }, sets] = await Promise.all([
      fetchThresholds(),
      Promise.all(unread.value.map(fetchTagSet)),
    ])
    // 途中送出過修改，讀回來的可能是送出前的樣子，蓋上去會把剛改的倒退回去
    if (writes === before) return { threshold, sets: sets.filter((set) => set !== null) }
  }
}

function applyRemote({ threshold, sets }: Awaited<ReturnType<typeof fetchRemote>>): void {
  if (threshold !== null) {
    // 使用者已經動過那一格，就留著他填的
    if (activeThreshold.value === null || activeThreshold.value === savedThreshold.value) filterThreshold.value = threshold
    savedThreshold.value = threshold
  }
  replaceSets(sets)
  const got = new Set(sets.map((set) => set.value))
  unread.value = unread.value.filter((value) => !got.has(value))
  // 只拿這次讀到的來對：上次記住的那份，標籤可能還在搬走之前的位置
  edits.value = reconcileMovedEdits(edits.value, [
    ...liveRows.value,
    ...otherSets.value.filter((set) => !unread.value.includes(set.value)).flatMap((set) => set.rows),
    ...sets.flatMap((set) => set.rows),
  ])
  refreshing.value = false
  if (recalled.value && (unread.value.length || threshold === null)) toast.warning(t('panel.showingLastSeen'))
  publishPalette()
}

async function reloadRemote(): Promise<void> {
  refreshing.value = true
  applyRemote(await fetchRemote())
}

async function recall(): Promise<void> {
  if (!account) return
  const seen = await readLastSeen(account, setOrder)
  // EH 先回應了就用不到
  if (!seen || !refreshing.value) return
  // 途中新增標籤時已經從 EH 讀過的那一組，不能再退回上次的
  replaceSets(seen.sets.filter((set) => unread.value.includes(set.value)))
  recalled.value = true
  if (savedThreshold.value === null) {
    filterThreshold.value = activeThreshold.value ?? seen.threshold
    savedThreshold.value = seen.threshold
  }
}

let unbind: (() => void) | null = null

onMounted(async () => {
  // 三邊互不相干，同時開始
  const remote = fetchRemote()
  void recall()
  unbind = host.onChange(reread)
  setAppMode(true)
  window.addEventListener('hashchange', refreshPickHash)
  refreshPickHash()
  const version = sampleClearVersion.value
  try {
    const [samples, savedEdits] = await Promise.all([sampleStore.load(), editStore.load()])
    // 載入途中匯入的，讀的時候可能還不在
    const loaded = version === sampleClearVersion.value ? samples.galleries : {}
    galleries.value = { ...importedSamples.value, ...loaded }
    verdicts.value = samples.verdicts
    if (samples.galleriesError) reportStorageError(samples.galleriesError)
    edits.value = savedEdits
    storageReady.value = true
  } catch (error) {
    reportStorageError(error)
  }
  applyRemote(await remote)
})

onUnmounted(() => {
  window.removeEventListener('hashchange', refreshPickHash)
  currentFetcher.stop()
  expungedFetcher.stop()
  unbind?.()
  setAppMode(false)
})
watch(sampleClearVersion, () => {
  currentFetcher.reset()
  expungedFetcher.reset()
  galleries.value = {}
  galleryCache.clear()
  warmed.clear()
  openedGallery.value = null
  galleryBusy.value = false
}, { flush: 'sync' })
watch(importedSamples, (added) => {
  sampleStore.markSaved(added)
  if (storageReady.value) galleries.value = { ...added, ...galleries.value }
}, { flush: 'sync' })
watch(galleries, (next) => {
  if (storageReady.value) void sampleStore.saveGalleries(next).catch(reportStorageError)
})
watch(verdicts, (next) => {
  if (storageReady.value) void sampleStore.saveVerdicts(next).catch(reportStorageError)
})
watch(edits, () => { void flush().catch(reportStorageError) }, { deep: true })
</script>

<template>
  <section class="eqt-panel" :inert="!storageReady" :style="{ zoom: myTagsPanelZoom / 100, '--eqt-panel-zoom': myTagsPanelZoom / 100 }">
    <SplitterGroup
      :direction="narrowLayout ? 'vertical' : 'horizontal'"
      auto-save-id="eqt-mytags-workspace"
      :storage="layoutStorage"
      class="eqt-panel__workspace"
    >
      <SplitterPanel
        id="eqt-mytags-side"
        ref="sidePanel"
        v-slot="{ isCollapsed }"
        class="eqt-panel__side-panel"
        collapsible
        :collapsed-size="0"
        :min-size="0"
        :default-size="SIDE_DEFAULT_SIZE"
      >
    <header ref="topbar" class="eqt-panel__topbar" :aria-label="t('panel.navLabel')" :inert="isCollapsed" :aria-hidden="isCollapsed || undefined">
      <div class="eqt-panel__tools">
        <button
          type="button" class="eqt-panel__btn eqt-panel__btn--settings"
          @click="openSettings('mytags')"
        >
          <Settings :size="14" aria-hidden="true" />
          {{ t('settings.title') }}
        </button>
        <button
          type="button"
          class="eqt-panel__btn eqt-panel__eh-toggle"
          :aria-expanded="ehTopbarOpen"
          aria-controls="eqt-eh-topbar"
          @click="toggleEhTopbar"
        >{{ t('panel.ehTopbar') }}</button>
        <button
          ref="helpAnchor"
          type="button"
          class="eqt-panel__btn"
          :aria-expanded="helpOpen"
          aria-controls="eqt-mytags-help"
          @click="helpOpen = !helpOpen"
          @keydown.esc="helpOpen = false"
        >{{ t('panel.help') }}</button>
        <AnchoredPopover v-model:open="helpOpen" :anchor="helpAnchor">
          <section
            id="eqt-mytags-help"
            class="eqt-panel__help"
            aria-labelledby="eqt-mytags-help-title"
            @keydown.esc="helpOpen = false"
          >
            <header class="eqt-panel__help-head">
              <h2 id="eqt-mytags-help-title">{{ t('panel.help') }}</h2>
              <button type="button" class="eqt-panel__btn" @click="helpOpen = false">
                {{ t('settings.close') }}
              </button>
            </header>
            <ol>
              <li>
                {{ t('panel.helpFeedback') }}
                <ul>
                  <li v-for="(segs, i) in helpUsageLines" :key="i">
                    <template v-for="(seg, j) in segs" :key="j">
                      <code v-if="seg.term" class="eqt-panel__help-term">{{ seg.text }}</code>
                      <template v-else>{{ seg.text }}</template>
                    </template>
                  </li>
                </ul>
              </li>
              <li>{{ t('panel.helpTagSets') }}</li>
              <li>
                <template v-for="(part, i) in t('panel.helpLanguageFiltering').split(/(\{settings\})/)" :key="i">
                  <a v-if="part === '{settings}'" href="/uconfig.php" :target="siteLinkTarget" rel="noopener noreferrer">
                    {{ t('panel.helpSettingsPage') }}
                  </a>
                  <template v-else>{{ part }}</template>
                </template>
              </li>
              <li>
                <template v-for="(seg, i) in helpSegments(t('panel.helpQueryExemption'))" :key="i">
                  <code v-if="seg.term" class="eqt-panel__help-term">{{ seg.text }}</code>
                  <template v-else>{{ seg.text }}</template>
                </template>
                <p>
                  <template v-for="(seg, i) in helpSegments(t('panel.helpQueryExample'))" :key="i">
                    <code v-if="seg.term" class="eqt-panel__help-term">{{ seg.text }}</code>
                    <template v-else>{{ seg.text }}</template>
                  </template>
                </p>
              </li>
            </ol>
        <a
          class="eqt-panel__btn eqt-panel__btn--wiki"
          :href="wikiUrl"
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink :size="12" aria-hidden="true" />
          {{ t('panel.wiki') }}
        </a>
          </section>
        </AnchoredPopover>
      </div>


      <label class="eqt-panel__field">
        {{ t('preview.panelZoom') }}
        <EqtNumberField
          v-model="myTagsPanelZoom"
          :min="50"
          :max="150"
          :step="5"
          :label="t('preview.panelZoom')"
        />
        <span>%</span>
      </label>
    </header>

      <aside class="eqt-panel__side" :inert="isCollapsed" :aria-hidden="isCollapsed || undefined">
        <!-- 清單吃掉側欄剩下的高度，自己捲。側欄本身貼著視窗，所以底下那條永遠在 -->
        <MyTagsTagList
          v-model:filter="filter"
          v-model:bulk-draft="bulkDraft"
          :rows="sidebarRows" :total-count="rows.length" :edits="editPlan.edits" :selected="selectedSaved"
          :sets="tagSets" :current-set="host.currentSet"
          :impact-of="impactOf" :set-colors="setColors"
          :busy="!!writeBusy"
          @patch="patch" @select="select"
        />

        <!-- 底部只留下 pending edits 的取消與套用 -->
        <footer class="eqt-panel__dock">
          <!-- 兩顆都常駐。沒有未送出的改動時灰掉，位置固定才不用每次找 -->
          <div class="eqt-panel__commitbar">
            <button
              type="button" class="eqt-panel__btn"
              :disabled="!pendingTotal || !!writeBusy"
              @click="discard"
            >{{ t('panel.discard') }}</button>
            <button
              type="button" class="eqt-panel__btn eqt-panel__btn--primary"
              :disabled="!pendingTotal || !!writeBusy" @click="apply"
            >{{ writeBusy || t('panel.applyN', { n: pendingTotal }) }}</button>
          </div>
        </footer>
      </aside>
      </SplitterPanel>
      <div class="eqt-panel__divider" :data-orientation="narrowLayout ? 'vertical' : 'horizontal'">
        <button
          type="button"
          class="eqt-panel__panel-toggle eqt-panel__panel-toggle--side"
          :aria-expanded="!sidePanel?.isCollapsed"
          :aria-label="t(sidePanel?.isCollapsed ? 'panel.expandTagList' : 'panel.collapseTagList')"
          :title="t(sidePanel?.isCollapsed ? 'panel.expandTagList' : 'panel.collapseTagList')"
          @mousedown.stop
          @touchstart.stop
          @click="sidePanel?.isCollapsed ? sidePanel.expand() : sidePanel?.collapse()"
        >
          <ArrowRightFromLine v-if="sidePanel?.isCollapsed" :size="14" aria-hidden="true" />
          <ArrowLeftFromLine v-else :size="14" aria-hidden="true" />
        </button>
        <SplitterResizeHandle
          class="eqt-panel__resize-handle eqt-panel__resize-handle--side"
          :aria-label="t('panel.resizeTagList')"
          :title="t('panel.resizeTagList')"
        >
          <span class="eqt-panel__resize-grip" aria-hidden="true" />
        </SplitterResizeHandle>
      </div>

      <SplitterPanel id="eqt-mytags-main" :min-size="30" :default-size="100 - SIDE_DEFAULT_SIZE" class="eqt-panel__main-panel">
      <SplitterGroup direction="horizontal" auto-save-id="eqt-mytags-editor" :storage="layoutStorage" class="eqt-panel__splitter">
        <SplitterPanel id="eqt-mytags-preview-stack" :min-size="30" :default-size="100 - EDITOR_DEFAULT_SIZE" class="eqt-panel__preview-stack">
          <MyTagsPreview
            v-model:marked-only="markedOnly"
            v-model:expunged-only="expungedOnly"
            :expunged-busy="expungedFetcher.busy.value"
            :left="previewSides.left" :right="previewSides.right" :item-of="itemOf"
            :verdicts="verdicts"
            :selected="previewTarget" :selected-style="previewSelectedStyle"
            :refresh-busy="currentFetcher.busy.value" :threshold="activeThreshold"
            :status="previewStatus" @reload="reloadRemote"
            :opened-gid="openedGallery?.gid ?? null"
            @clear-tag="clearPreviewTarget" @refresh="refreshPreview" @set-verdict="setVerdict"
            @refresh-expunged="refreshPreview(true)"
            :appearance-of="appearanceOf"
            @open="openGallery" @pick-tag="select"
          />
        </SplitterPanel>
        <div class="eqt-panel__divider">
          <button
            type="button"
            class="eqt-panel__panel-toggle eqt-panel__panel-toggle--editor"
            :aria-expanded="!editorPanel?.isCollapsed"
            :aria-label="t(editorPanel?.isCollapsed ? 'panel.expandEditor' : 'panel.collapseEditor')"
            :title="t(editorPanel?.isCollapsed ? 'panel.expandEditor' : 'panel.collapseEditor')"
            @mousedown.stop
            @touchstart.stop
            @click="editorPanel?.isCollapsed ? editorPanel.expand() : editorPanel?.collapse()"
          >
            <ArrowLeftFromLine v-if="editorPanel?.isCollapsed" :size="14" aria-hidden="true" />
            <ArrowRightFromLine v-else :size="14" aria-hidden="true" />
          </button>
          <SplitterResizeHandle
            class="eqt-panel__resize-handle eqt-panel__resize-handle--editor"
            :aria-label="t('panel.resizeEditor')"
            :title="t('panel.resizeEditor')"
          >
            <span class="eqt-panel__resize-grip" aria-hidden="true" />
          </SplitterResizeHandle>
        </div>
        <SplitterPanel
          id="eqt-mytags-editor"
          ref="editorPanel"
          v-slot="{ isCollapsed }"
          class="eqt-panel__editor-panel"
          collapsible
          :collapsed-size="0"
          :min-size="0"
          :default-size="EDITOR_DEFAULT_SIZE"
        >
      <label class="eqt-panel__field" :class="{ 'eqt-panel__field--dirty': thresholdDirty }" :inert="isCollapsed" :aria-hidden="isCollapsed || undefined">
        {{ t('bars.threshold') }}
        <EqtNumberField
          v-model="filterThreshold"
          :max="0"
          :label="t('bars.threshold')"
        />
      </label>
          <p v-if="pickMessage" class="eqt-panel__hint" role="status">{{ t(pickMessage) }}</p>
          <MyTagsCatalog
            id="eqt-tag-catalog"
            :inert="isCollapsed"
            :aria-hidden="isCollapsed || undefined"
            :colors-of="candidateColors"
            :facts-of="candidateFacts"
            :viewed="viewedTag"
            :picked="pickedTags"
            @pick="pickCandidate"
          >
            <MyTagsEditor
              :tag="catalogTag"
              :host="editorHost"
              :impact="catalogImpact"
              :previewed="!!viewedTag"
              @update:tag="setCatalogFull"
              @preview="previewCatalog"
              @confirm="refreshPreview"
              @wish="editorWish = $event"
            />
          </MyTagsCatalog>
        </SplitterPanel>
      </SplitterGroup>
      </SplitterPanel>
    </SplitterGroup>
    <MyTagsEhTopbar
      v-if="ehTopbarOpen"
      :host="host"
      :style="{ '--eqt-eh-topbar-top': `${topbarBottom / (myTagsPanelZoom / 100)}px` }"
    />
    <MyTagsGallery
      v-if="openedGallery"
      :detail="openedGallery" :outcome="openedOutcome" :appearance="openedAppearance"
      :verdict="verdicts[String(openedGallery.gid)]" :loading="galleryBusy"
      :threshold="activeThreshold"
      @close="openedGallery = null"
      @pick-tag="select"
      @set-verdict="(v) => openedGallery && setVerdict(openedGallery.gid, v)"
    />
  </section>
</template>
