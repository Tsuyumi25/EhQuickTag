import { ref, shallowRef } from 'vue'
import { cacheDelete, cacheGet, cacheKeys, isIncognito } from '@/services/gmStorage'
import { createItemStore, decodeItem, decodeTable, itemNamespace } from '@/services/mytags/mytagsItemStore'
import {
  type SampleGallery,
  type SampleStore,
  type Verdict,
} from '@/services/mytags/mytagsSamples'
import { createIdbStore, IdbUnavailableError } from '@/utils/idbStore'

// 樣本有數 MB，放 GM storage 會讓每次存設定都整包重寫，所以存 IndexedDB，兩個網站各一份，要帶到
// 另一邊就匯出再匯入。人工判斷只有幾十個字、丟了也抓不回來，留在 GM storage，兩邊共用

export const GALLERY_PREFIX = 'eqt_mytags_gallery'
export const VERDICT_PREFIX = 'eqt_mytags_verdict'
export const GALLERIES_LEGACY_KEY = 'eqt_mytags_galleries'
export const VERDICTS_LEGACY_KEY = 'eqt_mytags_verdicts'
/** 樣本還在 GM storage 的時代，目前這一代的代號。沒有這個 key 代表第一代 */
export const GENERATION_KEY = 'eqt_mytags_samples_generation'
const FIRST_GENERATION = '0'
const LEGACY_SCHEMA = 1

type Galleries = Record<string, SampleGallery>

/** 每本一筆，key 是 gid，值是 JSON 字串：面板手上的是 reactive proxy，IndexedDB 收不下 */
const db = createIdbStore('eh-quick-tag-samples', 'galleries')

export const sampleClearVersion = ref(0)
/** 剛匯入的那幾本；開著的面板跟著補上 */
export const importedSamples = shallowRef<Galleries>({})

/** 封面都在 EH 自己的圖床。檔案可能是別人給的，其他網址一打開面板就會被連出去 */
function coverUrl(thumb: string): string {
  try {
    const { protocol, hostname } = new URL(thumb)
    return protocol === 'https:' && (hostname === 'ehgt.org' || hostname.endsWith('.ehgt.org')) ? thumb : ''
  } catch {
    return ''
  }
}

/** 從外面進來的（檔案、舊存檔）都過這一關；token 會直接組成網址 */
function parseGallery(value: unknown): SampleGallery | null {
  const g = value as Partial<SampleGallery> | null
  if (typeof g !== 'object' || g === null
    || !Number.isSafeInteger(g.gid) || g.gid! <= 0
    || typeof g.token !== 'string' || !/^[0-9a-f]{10}$/.test(g.token)
    || typeof g.title !== 'string' || typeof g.category !== 'string' || typeof g.thumb !== 'string'
    || !Array.isArray(g.tags) || !g.tags.every(tag => typeof tag === 'string')) return null
  return {
    gid: g.gid!, token: g.token, title: g.title, category: g.category, thumb: coverUrl(g.thumb), tags: g.tags,
    ...(g.expunged === true && { expunged: true }),
  }
}

/** 不給用 IndexedDB 的環境是空的 */
export async function readGalleries(): Promise<Galleries> {
  let raws: string[]
  try {
    raws = await db.transact<string[]>('readonly', store => store.getAll())
  } catch (e) {
    if (e instanceof IdbUnavailableError) return {}
    throw e
  }
  const galleries: Galleries = {}
  for (const raw of raws) {
    try {
      const gallery = parseGallery(JSON.parse(raw))
      if (gallery) galleries[gallery.gid] = gallery
    } catch { /* 壞掉的單筆只影響自己 */ }
  }
  return galleries
}

const encode = (galleries: Galleries) =>
  Object.entries(galleries).map(([id, gallery]) => [id, JSON.stringify(gallery)] as const)

/** 只加還沒有的，回傳真的加進去的 */
async function addMissing(galleries: Galleries): Promise<Galleries> {
  const raws = encode(galleries)
  const added: Galleries = {}
  await db.transact('readwrite', (store) => {
    const known = store.getAllKeys()
    known.onsuccess = () => {
      const ids = new Set(known.result)
      for (const [id, raw] of raws) {
        if (ids.has(id)) continue
        store.put(raw, id)
        added[id] = galleries[id]
      }
    }
  })
  return added
}

// === 樣本還在 GM storage 時的格式；舊使用者的資料與備份檔都長這樣 ===

export function isSampleKey(key: string): boolean {
  return key.startsWith(`${GALLERY_PREFIX}~`) || key === GENERATION_KEY || key === GALLERIES_LEGACY_KEY
}

interface LegacySamples {
  galleries: Galleries
  /** 讀過、搬完就能刪的 key。更新版寫的、看不懂的整份表不在裡面 */
  keys: string[]
}

function parseLegacy(entries: ReadonlyMap<string, string>): LegacySamples {
  const generation = entries.get(GENERATION_KEY) || FIRST_GENERATION
  const { live, base } = itemNamespace(`${GALLERY_PREFIX}~${generation}`)
  const galleries: Galleries = {}
  for (const [key, raw] of entries) {
    const gallery = key.startsWith(base) && decodeItem(raw, parseGallery)
    if (gallery) galleries[key.slice(base.length)] = gallery
  }
  const table = decodeTable(entries.get(GALLERIES_LEGACY_KEY) ?? '', LEGACY_SCHEMA, 'galleries', parseGallery)
  // 整份表是第一代的；換過代就是使用者清掉過的
  if (table && generation === FIRST_GENERATION) for (const [id, gallery] of table) galleries[id] = gallery
  // live 讀不出來就當這筆沒了，不退回 `_base:` 的舊值：刪掉的東西不該復活
  for (const [key, raw] of entries) {
    if (!key.startsWith(live)) continue
    const gallery = decodeItem(raw, parseGallery)
    if (gallery) galleries[key.slice(live.length)] = gallery
    else delete galleries[key.slice(live.length)]
  }
  return { galleries, keys: [...entries.keys()].filter(key => isSampleKey(key) && (key !== GALLERIES_LEGACY_KEY || table)) }
}

async function readLegacy(): Promise<LegacySamples> {
  const keys = (await cacheKeys('eqt_mytags_')).filter(isSampleKey)
  const entries = await Promise.all(keys.map(async key => [key, await cacheGet(key)] as const))
  // 列出來之後才被別的分頁刪掉的不算，當成空字串會被看成刪除記號
  return parseLegacy(new Map(entries.filter((entry): entry is [string, string] => entry[1] !== null)))
}

/** 代號最後刪：先沒了的話，中途關頁會讓使用者清掉過的第一代樣本復活 */
async function dropLegacy(keys: readonly string[]): Promise<void> {
  if (!keys.length) return
  await Promise.all(keys.filter(key => key !== GENERATION_KEY).map(cacheDelete))
  // 還開著舊版的分頁可能剛存了新的，留著代號，下次才找得到
  if (!(await cacheKeys(`${GALLERY_PREFIX}~`)).length) await cacheDelete(GENERATION_KEY)
}

async function loadGalleries(): Promise<Galleries> {
  const version = sampleClearVersion.value
  const legacy = await readLegacy()
  if (!legacy.keys.length) return readGalleries()
  try {
    // 讀的途中使用者按了清除，就不能再搬進來
    if (version === sampleClearVersion.value) await addMissing(legacy.galleries)
  } catch (e) {
    if (e instanceof IdbUnavailableError) return legacy.galleries
    throw e
  }
  // 無痕視窗裡只是借看，留給一般視窗搬
  if (!isIncognito()) await dropLegacy(legacy.keys)
  return readGalleries()
}

/**
 * 還原備份：用備份裡的樣本整個換掉現有的。備份只帶著匯出那個網站的樣本，一本都沒有時留著現有的，
 * 免得在沒抓過樣本的那一站備份，還原時洗掉這一站的
 */
export async function restoreGalleries(entries: ReadonlyMap<string, string>): Promise<'replaced' | 'kept' | 'unavailable'> {
  const raws = encode(parseLegacy(entries).galleries)
  if (!raws.length) return 'kept'
  try {
    await db.transact('readwrite', (store) => {
      store.clear()
      for (const [id, raw] of raws) store.put(raw, id)
    })
  } catch (e) {
    if (e instanceof IdbUnavailableError) return 'unavailable'
    throw e
  }
  return 'replaced'
}

/**
 * 清掉所有樣本，留下人工判斷。清除的交易要在這裡同步送出：交易照順序執行，先前送出的存檔不會事後
 * 補回來，之後新抓的也不會被一起清掉
 */
export async function clearSamples(): Promise<void> {
  const clearing = db.transact('readwrite', (store) => { store.clear() })
  sampleClearVersion.value += 1
  importedSamples.value = {}
  try {
    await clearing
  } catch (e) {
    if (!(e instanceof IdbUnavailableError)) throw e
  }
  await dropLegacy((await cacheKeys('eqt_mytags_')).filter(isSampleKey))
}

// === 匯出、匯入 ===

const SAMPLES_FORMAT = 'eh-quick-tag-samples'
const SAMPLES_VERSION = 1

export class SampleFileError extends Error {}

/** 只讀不搬：在別的頁面按匯出，不能決定舊樣本要住哪一站 */
export async function exportSamples(now = new Date()): Promise<string> {
  const { galleries } = await readLegacy()
  return JSON.stringify({
    format: SAMPLES_FORMAT,
    version: SAMPLES_VERSION,
    exportedAt: now.toISOString(),
    galleries: Object.values({ ...galleries, ...await readGalleries() }),
  })
}

/** 加入還沒有的，原有的不動。回傳加入了幾本 */
export async function importSamples(text: string): Promise<number> {
  let file: { format?: unknown, version?: unknown, galleries?: unknown } | null
  try {
    file = JSON.parse(text)
  } catch (cause) {
    throw new SampleFileError('not JSON', { cause })
  }
  if (file?.format !== SAMPLES_FORMAT || file.version !== SAMPLES_VERSION || !Array.isArray(file.galleries)) {
    throw new SampleFileError('not a sample file')
  }

  const version = sampleClearVersion.value
  const galleries = file.galleries.map(parseGallery).filter(gallery => gallery !== null)
  const added = await addMissing(Object.fromEntries(galleries.map(gallery => [gallery.gid, gallery])))
  // 寫的途中使用者按了清除，面板就不能再把它們補回去
  if (version === sampleClearVersion.value) importedSamples.value = added
  return Object.keys(added).length
}

// === 面板 ===

export interface SampleStoreHandle {
  /** 樣本讀不到時當成沒有，原因放在 galleriesError：樣本只是預覽用的，不能連標籤編輯一起擋住 */
  load: () => Promise<SampleStore & { galleriesError?: unknown }>
  saveGalleries: (next: Galleries) => Promise<void>
  saveVerdicts: (next: Record<string, Verdict>) => Promise<void>
}

/** 一個面板 session 用一個：存檔只寫這個 instance 改過的那幾筆 */
export function createSampleStore(): SampleStoreHandle {
  const verdicts = createItemStore<Verdict>({
    prefix: VERDICT_PREFIX,
    legacyKey: VERDICTS_LEGACY_KEY,
    legacyField: 'verdicts',
    legacySchema: LEGACY_SCHEMA,
    parse: (value) => (value === 'block' || value === 'keep' ? value : null),
  })
  let saved = new Map<string, string>()

  return {
    async load() {
      const version = sampleClearVersion.value
      let galleriesError: unknown
      const [galleries, loadedVerdicts] = await Promise.all([
        loadGalleries().catch((e): Galleries => { galleriesError = e; return {} }),
        verdicts.load(),
      ])
      // 載入途中清除過，手上這份就作廢；當成已存的話，下次存檔會去刪清除之後才進來的
      saved = new Map(version === sampleClearVersion.value ? encode(galleries) : [])
      return { galleries, verdicts: loadedVerdicts, galleriesError }
    },
    async saveGalleries(next): Promise<void> {
      const wanted = new Map(encode(next))
      const changed = [...wanted].filter(([id, raw]) => saved.get(id) !== raw)
      const gone = [...saved.keys()].filter(id => !wanted.has(id))
      if (!changed.length && !gone.length) return
      // 送出時就記，緊接著的下一次存檔才比得對；寫失敗再改回需要重送的樣子
      for (const [id, raw] of changed) saved.set(id, raw)
      for (const id of gone) saved.delete(id)
      try {
        await db.transact('readwrite', (store) => {
          for (const [id, raw] of changed) store.put(raw, id)
          for (const id of gone) store.delete(id)
        })
      } catch (e) {
        for (const [id, raw] of changed) if (saved.get(id) === raw) saved.set(id, '')
        for (const id of gone) if (!saved.has(id)) saved.set(id, '')
        throw e
      }
    },
    saveVerdicts: verdicts.save,
  }
}
