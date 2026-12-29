import { ref } from 'vue'
import { GM } from '$'
import { isASCII, toCN, toJP } from '@/services/tags/cjkDict'
import { getTagCount, tagCountVersion } from '@/services/tags/tagCount'
import { hasGMXHR } from '@/services/gmStorage'
import { readDownload, saveDownload } from '@/services/downloadCache'

export type TagDbMirror = 'jsdelivr' | 'fastly' | 'gcore' | 'github'

export const TAG_DB_MIRRORS: Record<TagDbMirror, { label: string; url: string }> = {
  jsdelivr: { label: 'jsDelivr', url: 'https://cdn.jsdelivr.net/gh/EhTagTranslation/DatabaseReleases@master/db.html.json' },
  fastly: { label: 'jsDelivr (Fastly)', url: 'https://fastly.jsdelivr.net/gh/EhTagTranslation/DatabaseReleases@master/db.html.json' },
  gcore: { label: 'jsDelivr (Gcore)', url: 'https://gcore.jsdelivr.net/gh/EhTagTranslation/DatabaseReleases@master/db.html.json' },
  github: { label: 'GitHub Raw', url: 'https://raw.githubusercontent.com/EhTagTranslation/DatabaseReleases/master/db.html.json' },
}

// 抓 db.html.json：name 欄位含 <img> 取出當 iconUrl，intro/links 的 <abbr title="...">
// cross-reference 由 buildIntroSearch 攤進 introSearch（textContent 拿不到屬性值）
const CACHE_KEY = 'eqt_tag_db_v3'

/** Fields persisted to cache. */
interface StoredEntry {
  fullTag: string
  ns: string
  raw: string
  name: string
  /**
   * EhTagTranslation 提供的 icon webp URL（從 name 欄位的 <img src> 抽出）。
   * 僅 parody / female / male 等少數 ns 有，多數 entry 不存。
   */
  iconUrl?: string
  /** EhTagTranslation intro 欄位的原始 HTML（intro panel 用，僅有 intro 的 entry 才存） */
  introHtml?: string
  /** EhTagTranslation links 欄位的原始 HTML（intro panel footer 用） */
  linksHtml?: string
  /**
   * EhTagTranslation 的 intro + links 欄位 stripped + lowercased，用 \0 串接。
   *
   * 為什麼搜這欄：intro 通常寫 cross-reference，例如 `thigh high boots` 的 intro
   * 提到 stockings，使得 query `stock` 能命中相關 tag（跟 EhSyringe 一致）。
   *
   * 舊版（commit 458d707 之前）有，後來砍掉是基於「搜尋只需 raw+name」假設，
   * 現在反例出現，加回。
   */
  introSearch: string
}

/** StoredEntry + pre-computed search fields (never serialized to cache). */
export interface TagEntry extends StoredEntry {
  /** raw.toLowerCase() — pre-computed to avoid per-keystroke allocation */
  rawLow: string
  /** name.toLowerCase() — pre-computed to avoid per-keystroke allocation */
  nameLow: string
  /** words in rawLow after index 0 (index 0 covered by prefix check); null for single-word tags */
  rawWords: string[] | null
  /** 目前載入的日韓譯名（setLocaleNames）；沒有就是空字串 */
  localName: string
  /** localName.toLowerCase() */
  localNameLow: string
}

let entries: TagEntry[] | null = null

/**
 * Reactive version counter——loadTagDb / refreshTagDb 完成時 bump。
 *
 * 用途：findEntryByNsTag 純函數沒 reactive signal，當 tagDb async 載入完，
 * 依賴它輸出的 computed 不會自動 invalidate（典型症狀：URL 帶 ?f_search 進
 * 頁面時 chip 顯示英文 raw，等了一秒 DB 載完 chip 還是英文，要 user 動別的
 * 東西才會翻成中文）。caller 在 computed 內 `void tagDbVersion.value`
 * 建立依賴，DB ready 時自然重算
 */
export const tagDbVersion = ref(0)

/** `{namespace: {raw: name}}`，scripts/gen-locale-tags.py 的輸出格式 */
export type LocaleNames = Record<string, Record<string, string>>
export type LocaleNamesLanguage = 'ja' | 'ko'

/** 已套進 entries 的日韓譯名是哪個語言；沒載入就是 null */
export const localeNamesLanguage = ref<LocaleNamesLanguage | null>(null)

// key 是 `${ns}:${rawLow}`，跟 _entryIndex 同一套
let _localeNameIndex: Map<string, string> | null = null

// --- HTML / text processing ---

const _domParser = new DOMParser()

/**
 * Parse name HTML：抽 <img src> 當 iconUrl，textContent 當 plain name（含 emoji）。
 * html 版的 name 結構為 `<p><img src=...>文字</p>` 或 `<p>文字 emoji</p>`，最多一個 img。
 */
function processName(html: string): { name: string; iconUrl?: string } {
  const doc = _domParser.parseFromString(html, 'text/html')
  const iconUrl = doc.querySelector('img')?.getAttribute('src') ?? undefined
  const name = (doc.body.textContent ?? '').trim()
  return iconUrl ? { name, iconUrl } : { name }
}

/**
 * 把 intro / links HTML 攤成搜尋字串。textContent 拿不到 <abbr title="..."> 屬性裡的
 * cross-reference 詞（例如「芙拉蒂蕾娜·米利杰」對應的 title="vladilena milize"），
 * 額外用 querySelector 抽 abbr title 補進去。
 */
function buildIntroSearch(html: string): string {
  const doc = _domParser.parseFromString(html, 'text/html')
  const text = (doc.body.textContent ?? '').toLowerCase()
  const titles: string[] = []
  doc.querySelectorAll('abbr[title]').forEach(a => {
    titles.push(a.getAttribute('title')!.toLowerCase())
  })
  return titles.length ? text + '\0' + titles.join('\0') : text
}

// --- index building ---

interface DbJson {
  data: {
    namespace: string
    data: Record<string, { name: string; intro: string; links: string }>
  }[]
}

function addSearchFields(stored: StoredEntry): TagEntry {
  const rawLow = stored.raw.toLowerCase()
  const words = rawLow.split(' ')
  const localName = _localeNameIndex?.get(`${stored.ns}:${rawLow}`) ?? ''
  return {
    ...stored,
    rawLow,
    nameLow: stored.name.toLowerCase(),
    rawWords: words.length > 1 ? words.slice(1) : null,
    localName,
    localNameLow: localName.toLowerCase(),
  }
}

/**
 * 換掉日韓譯名並寫回現有 entries。譯名跟 tagDb 各自非同步載入、誰先到都可能，
 * 所以兩邊都要能套：先到的譯名存在 _localeNameIndex，等 addSearchFields 建 entry
 * 時讀；後到的就在這裡逐筆改。
 */
export function setLocaleNames(loaded: { language: LocaleNamesLanguage; names: LocaleNames } | null): void {
  _localeNameIndex = null
  if (loaded) {
    _localeNameIndex = new Map()
    for (const [ns, section] of Object.entries(loaded.names)) {
      for (const [raw, name] of Object.entries(section)) _localeNameIndex.set(`${ns}:${raw.toLowerCase()}`, name)
    }
  }
  if (entries) {
    for (const e of entries) {
      e.localName = _localeNameIndex?.get(`${e.ns}:${e.rawLow}`) ?? ''
      e.localNameLow = e.localName.toLowerCase()
    }
  }
  localeNamesLanguage.value = loaded?.language ?? null
  tagDbVersion.value++
}

function buildIndex(db: DbJson): TagEntry[] {
  const result: TagEntry[] = []

  for (const section of db.data) {
    const ns = section.namespace
    if (ns === 'rows') continue

    for (const [raw, info] of Object.entries(section.data)) {
      const { name, iconUrl } = processName(info.name)
      // \0 串接避免 intro 結尾跟 links 開頭黏在一起產生 false hit
      let introSearch = ''
      if (info.intro) introSearch += '\0' + buildIntroSearch(info.intro)
      if (info.links) introSearch += '\0' + buildIntroSearch(info.links)
      const introHtml = info.intro || undefined
      const linksHtml = info.links || undefined
      result.push(addSearchFields({ fullTag: `${ns}:${raw}`, ns, raw, name, iconUrl, introHtml, linksHtml, introSearch }))
    }
  }

  return result
}

// --- fetch ---

async function fetchDb(mirror: TagDbMirror = 'jsdelivr'): Promise<string> {
  const url = TAG_DB_MIRRORS[mirror]?.url ?? TAG_DB_MIRRORS.jsdelivr.url

  if (hasGMXHR) {
    return new Promise((resolve, reject) => {
      GM.xmlHttpRequest({
        method: 'GET',
        url,
        onload: (res) => {
          if (res.status === 200) resolve(res.responseText)
          else reject(new Error(`HTTP ${res.status}`))
        },
        // 保留原 error：onerror 回傳 GMXHR error response（含 status / statusText
        // / details）。包成籠統 'Network error' 會吃掉 CI debug 線索（CDN 5xx vs
        // CORS vs timeout 全變一句話）
        onerror: (err) => reject(new Error(`Network error: ${JSON.stringify(err)}`)),
      })
    })
  }

  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

export interface LoadTagDbOptions {
  mirror?: TagDbMirror
  ttlDays?: number
}

let loading: Promise<TagEntry[]> | null = null

export const tagDbLoaded = (): boolean => entries !== null

/** 開頁時 main 帶著鏡像設定先叫，元件接著各叫一次；共用同一趟，不重複下載，也不會打到預設的鏡像 */
export async function loadTagDb(opts: LoadTagDbOptions = {}): Promise<TagEntry[]> {
  return entries ?? (loading ??= readOrFetch(opts).finally(() => { loading = null }))
}

async function readOrFetch(opts: LoadTagDbOptions): Promise<TagEntry[]> {
  const cached = await readDownload(CACHE_KEY, opts.ttlDays ?? 7,
    text => (JSON.parse(text) as StoredEntry[]).map(addSearchFields))
  return cached ? install(cached) : refreshTagDb(opts)
}

function install(next: TagEntry[]): TagEntry[] {
  entries = next
  _fallbackCache.clear()
  _entryIndex = null
  tagDbVersion.value++
  return next
}

/** 不看快取，直接重抓；抓不到時手上的照舊能用 */
export async function refreshTagDb(opts: LoadTagDbOptions = {}): Promise<TagEntry[]> {
  const db: DbJson = JSON.parse(await fetchDb(opts.mirror))
  const next = install(buildIndex(db))
  const stored: StoredEntry[] = next.map(({ fullTag, ns, raw, name, iconUrl, introHtml, linksHtml, introSearch }) =>
    ({ fullTag, ns, raw, name, iconUrl, introHtml, linksHtml, introSearch }),
  )
  saveDownload(CACHE_KEY, JSON.stringify(stored))
  return next
}

/**
 * 用 (namespace, tag raw) 查回 TagEntry。給 SearchPanel 在中文 locale 下把
 * button 文字從英文 raw 換成 entry.name（本地化翻譯）。
 *
 * Index lazy build：首次呼叫時掃 entries 建 Map<ns:rawLow, entry>，後續 O(1)。
 * refreshTagDb 跟 entries 一起清。
 */
let _entryIndex: Map<string, TagEntry> | null = null
export function findEntryByNsTag(ns: string, tag: string): TagEntry | undefined {
  if (!entries) return undefined
  if (!_entryIndex) {
    _entryIndex = new Map()
    for (const e of entries) _entryIndex.set(`${e.ns}:${e.rawLow}`, e)
  }
  return _entryIndex.get(`${ns}:${tag.toLowerCase()}`)
}

/** EhTT 沒收錄的標籤沒有 entry 可掛譯名，日韓譯名只能直接查表；沒有就是空字串 */
export function localeNameOf(ns: string, raw: string): string {
  return _localeNameIndex?.get(`${ns}:${raw.toLowerCase()}`) ?? ''
}

/** 字典裡沒有的標籤（例如圖庫上剛被提名的）也要能進候選清單，就用原文湊一筆 */
export function entryForTag(full: string): TagEntry {
  const colon = full.indexOf(':')
  const ns = colon > 0 ? full.slice(0, colon) : ''
  const raw = colon > 0 ? full.slice(colon + 1) : full
  return findEntryByNsTag(ns, raw)
    ?? addSearchFields({ fullTag: full, ns, raw, name: raw, introSearch: '' })
}

// --- multi-key ranking ---

// Match tier: how well does the search term match the tag?
const enum MatchTier {
  Prefix = 0,         // tag starts with search term
  WordStart = 1,      // a word in the tag starts with search term
  IntroSubstring = 2, // search term found in intro/links cross-reference
}

/** Default namespace order (index = tier). */
export const DEFAULT_NS_ORDER = [
  'female', 'male', 'other', 'mixed', 'location',
  'parody', 'character',
  'artist', 'cosplayer', 'group', 'language',
  'reclass', 'temp',
]

export const ALL_NAMESPACES = DEFAULT_NS_ORDER

const NS_TIER_MAP: ReadonlyMap<string, number> = new Map(
  DEFAULT_NS_ORDER.map((ns, i) => [ns, i]),
)

function getMatchTier(entry: TagEntry, search: string, searchIsAscii: boolean): MatchTier | null {
  // prefix: entire field starts with search
  if (entry.rawLow.startsWith(search) || entry.nameLow.startsWith(search) || entry.localNameLow.startsWith(search)) {
    return MatchTier.Prefix
  }

  // word-start: any subsequent word in raw starts with search
  if (entry.rawWords !== null) {
    for (const word of entry.rawWords) {
      if (word.startsWith(search)) return MatchTier.WordStart
    }
  }
  // 中文 / 日韓 name substring: CJK 文字無 word boundaries, so includes is needed
  if (!searchIsAscii && (entry.nameLow.includes(search) || entry.localNameLow.includes(search))) return MatchTier.WordStart

  // intro substring：EhTagTranslation intro 通常含 cross-reference（例如 thigh high
  // boots 的 intro 提到 stockings），讓 query `stock` 命中相關 tag。tier 排在 WordStart
  // 後，避免 intro 噪音蓋過真實命中
  if (entry.introSearch && entry.introSearch.includes(search)) return MatchTier.IntroSubstring
  return null
}

interface RankedEntry {
  entry: TagEntry
  matchTier: MatchTier
  weight: number // tag-count（EH 全站 gallery 數），0 if 沒對應 entry
  nsTier: number
}

/**
 * 共用 tie-breaker：searchTags（matchTier 等同後）跟 fallback 清單（沒 query）
 * 都用同一條 weight-first → ns tier → length 的鏈，避免兩處 sort 邏輯 drift。
 */
type WeightRankable = { entry: TagEntry; weight: number; nsTier: number }
function compareWeightFallback(a: WeightRankable, b: WeightRankable): number {
  return (b.weight - a.weight)
    || (a.nsTier - b.nsTier)
    || (a.entry.raw.length - b.entry.raw.length)
}

export interface SearchOptions {
  /** 限定回傳的 namespace 集合（popup-local 篩選器用） */
  namespaces?: readonly string[]
}

export function searchTags(query: string, opts: SearchOptions = {}): TagEntry[] {
  if (!entries || !query.trim()) return []

  const { namespaces } = opts

  let q = query.toLowerCase().normalize().trim()
  let pool = entries

  // popup-local 篩選器
  if (namespaces && namespaces.length) {
    const nsSet = new Set(namespaces)
    pool = pool.filter(e => nsSet.has(e.ns))
  }

  // strip leading quote (EH exact-match syntax)
  if (q.startsWith('"')) q = q.slice(1)

  // query 化簡後變空——委派給 getFallbackEntries 走完整 nh+nsTier+length 排序鏈，
  // 不要回 raw pool 失去排序
  if (!q) {
    return getFallbackEntries({ namespaces })
  }

  // build search terms: original + CJK variants
  const qIsAscii = isASCII(q)
  let terms = [q]
  if (!qIsAscii) {
    terms.push(toCN(q), ...toJP(q))
    terms = [...new Set(terms)]
  }

  const ranked: RankedEntry[] = []

  for (const entry of pool) {
    // 不在 DEFAULT_NS_ORDER 的 ns 被排除（理論上不會發生，DB 解析時 ns 都有覆蓋）
    const nsTier = NS_TIER_MAP.get(entry.ns)
    if (nsTier === undefined) continue

    let matchTier: MatchTier | null = null
    for (const term of terms) {
      matchTier = getMatchTier(entry, term, qIsAscii)
      if (matchTier !== null) break
    }

    if (matchTier === null) continue

    ranked.push({
      entry,
      matchTier,
      weight: getTagCount(entry.ns, entry.raw) ?? 0,
      nsTier,
    })
  }

  ranked.sort((a, b) =>
    (a.matchTier - b.matchTier) || compareWeightFallback(a, b),
  )

  return ranked.map(r => r.entry)
}

/**
 * 給 SearchPopup 當「空查詢預設清單」的 ranked entries。
 *
 * 回傳**所有** entries（受 namespaces filter），用 tag-count 當 tie-breaker
 * 把熱門的拉到前面、其他附在後。每個 db entry 都查得到 count（tag-count 是 EH 全集），
 * 所以排序覆蓋 100%。
 *
 * 排序鏈跟 searchTags 共用 `compareWeightFallback`，weight 的相對重要性一處決定。
 * 結果按 namespaces 組合 memoize；標籤庫或數量換新時整個 Map clear。
 *
 * 數量可能比標籤庫晚到，那之前排出來的只有 ns 加字數。在 computed／watch 裡呼叫，數量到了才會重排；
 * 不要把結果存成快照。
 */
const _fallbackCache = new Map<string, TagEntry[]>()
let _fallbackCountVersion = 0
export interface FallbackEntriesOptions {
  namespaces?: readonly string[]
}
export function getFallbackEntries(opts: FallbackEntriesOptions = {}): TagEntry[] {
  void tagDbVersion.value
  if (_fallbackCountVersion !== tagCountVersion.value) {
    _fallbackCountVersion = tagCountVersion.value
    _fallbackCache.clear()
  }
  const cacheKey = opts.namespaces && opts.namespaces.length ? [...opts.namespaces].sort().join(',') : '*'
  const cached = _fallbackCache.get(cacheKey)
  if (cached) return cached
  if (!entries) return []

  const nsSet = opts.namespaces && opts.namespaces.length ? new Set(opts.namespaces) : null

  const ranked: WeightRankable[] = []
  for (const entry of entries) {
    if (nsSet && !nsSet.has(entry.ns)) continue
    const nsTier = NS_TIER_MAP.get(entry.ns)
    if (nsTier === undefined) continue
    ranked.push({
      entry,
      weight: getTagCount(entry.ns, entry.raw) ?? 0,
      nsTier,
    })
  }
  ranked.sort(compareWeightFallback)
  const result = ranked.map(r => r.entry)
  _fallbackCache.set(cacheKey, result)
  return result
}
