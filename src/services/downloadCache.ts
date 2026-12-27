import { cacheDelete, cacheKeys } from '@/services/gmStorage'

// 下載來的標籤資料（各有數 MB）放這裡，不放 GM storage：Tampermonkey 與 Violentmonkey 把一支腳本的
// 所有值存成同一筆，改任何一個小值都整包重寫，瀏覽器會停頓 0.1 秒以上。
// IndexedDB 依網站分開，e-hentai 與 exhentai 各存一份；瀏覽器也可能自己清掉它，所以只放重抓得回來的。
// 讀寫都不會丟錯：存不了就當沒有快取，照樣下載來用

const DB_NAME = 'eh-quick-tag'
const STORE = 'downloads'
// 有些瀏覽器會讓 open 永遠沒有回應，等太久就改用下載的
const TIMEOUT_MS = 5000

interface Download {
  text: string
  savedAt: number
}

let opening: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (opening) return opening
  const current = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE) }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      db.onclose = forget
      // 使用者在瀏覽器裡清除網站資料時，開著的連線會擋住刪除
      db.onversionchange = () => { db.close(); forget() }
      resolve(db)
    }
  })
  // 舊連線晚關，不能連現在這條一起忘掉
  const forget = () => { if (opening === current) opening = null }
  current.catch(forget)
  opening = current
  return current
}

async function transact<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    let transaction: IDBTransaction
    try {
      transaction = db.transaction(STORE, mode)
    } catch (e) {
      // Safari 有時關掉連線卻不發 close，要到用的時候才知道
      opening = null
      throw e
    }
    const request = use(transaction.objectStore(STORE))
    // 空間不足要到 commit 才知道，request 成功不代表寫進去了
    transaction.oncomplete = () => resolve(request.result)
    transaction.onabort = () => reject(transaction.error)
  })
}

function rejectAfter(ms: number): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('IndexedDB timed out')), ms))
}

/** 沒有、過期、讀不到、或內容解不開時是 null */
export async function readDownload<T>(key: string, ttlDays: number, parse: (text: string) => T | null): Promise<T | null> {
  try {
    const saved = await Promise.race([
      transact<Download | undefined>('readonly', store => store.get(key)),
      rejectAfter(TIMEOUT_MS),
    ])
    return saved && Date.now() - saved.savedAt < ttlDays * 24 * 60 * 60 * 1000 ? parse(saved.text) : null
  } catch (e) {
    console.warn(`[downloadCache] ${key} not read:`, e)
    return null
  }
}

/** 在背景存。資料已經在記憶體裡，畫面不用等它 */
export function saveDownload(key: string, text: string): void {
  const download: Download = { text, savedAt: Date.now() }
  transact('readwrite', store => store.put(download, key))
    .catch((e) => console.warn(`[downloadCache] ${key} not saved:`, e))
}

export function dropDownload(key: string): void {
  transact('readwrite', store => store.delete(key))
    .catch((e) => console.warn(`[downloadCache] ${key} not dropped:`, e))
}

const LEGACY_KEY = /^eqt_(tag_db|tag_wiki|tag_count|cjk_dict|locale_tags|nh_pop)(_|$)/

/** 清掉以前存在 GM storage 的下載資料，包含歷代換 key 時留下的。留著的話每次存檔仍然整包重寫 */
export async function removeLegacyDownloads(): Promise<void> {
  const legacy = (await cacheKeys('eqt_')).filter(key => LEGACY_KEY.test(key))
  // 一次送出，腳本管理器有機會併成一次重寫
  await Promise.all(legacy.map(cacheDelete))
}
