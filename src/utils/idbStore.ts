/** 這個環境根本不給用（停用網站資料、舊版 Firefox 的隱私視窗），所以裡面也不可能存過東西。逾時之類的一時失敗不算 */
export class IdbUnavailableError extends Error {}

export interface IdbStore {
  /** `use` 裡要同步把請求都送出去；整個交易真的寫進去才 resolve，值是回傳的那個請求的結果 */
  transact: <T = void>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T> | void) => Promise<T>
}

// 有些瀏覽器會讓 open 永遠沒有回應
const OPEN_TIMEOUT_MS = 5000
const DENIED = ['SecurityError', 'InvalidStateError']

/** 一個資料庫只放一個 object store；交易照呼叫的順序執行 */
export function createIdbStore(dbName: string, storeName: string): IdbStore {
  let opening: Promise<IDBDatabase> | null = null

  function openDb(): Promise<IDBDatabase> {
    if (opening) return opening
    let timedOut = false
    const current = new Promise<IDBDatabase>((resolve, reject) => {
      const timer = setTimeout(() => {
        timedOut = true
        reject(new Error(`${dbName}: open timed out`))
      }, OPEN_TIMEOUT_MS)
      const fail = (cause: unknown, denied: boolean) => {
        clearTimeout(timer)
        const message = `${dbName}: cannot open`
        reject(denied ? new IdbUnavailableError(message, { cause }) : new Error(message, { cause }))
      }
      try {
        const request = indexedDB.open(dbName, 1)
        request.onupgradeneeded = () => { request.result.createObjectStore(storeName) }
        request.onerror = () => fail(request.error, DENIED.includes(request.error?.name ?? ''))
        request.onsuccess = () => {
          clearTimeout(timer)
          const db = request.result
          if (timedOut) { db.close(); return }
          db.onclose = forget
          // 使用者在瀏覽器裡清除網站資料時，開著的連線會擋住刪除
          db.onversionchange = () => { db.close(); forget() }
          resolve(db)
        }
      } catch (e) {
        fail(e, true)
      }
    })
    // 舊連線晚關，不能連現在這條一起忘掉
    const forget = () => { if (opening === current) opening = null }
    current.catch(forget)
    opening = current
    return current
  }

  return {
    async transact<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
      let transaction: IDBTransaction
      for (let retried = false; ; retried = true) {
        const current = openDb()
        const db = await current
        try {
          transaction = db.transaction(storeName, mode)
          break
        } catch (e) {
          // Safari 有時關掉連線卻不發 close，要到用的時候才知道。重開一條再試一次
          if (opening === current) opening = null
          if (retried) throw e
        }
      }
      return new Promise((resolve, reject) => {
        let request: IDBRequest<T> | void
        try {
          request = use(transaction.objectStore(storeName))
        } catch (e) {
          // 沒有這一步，出錯前送出的請求會自己 commit，只寫進一半
          transaction.abort()
          throw e
        }
        // 空間不足要到 commit 才知道，request 成功不代表寫進去了
        transaction.oncomplete = () => resolve(request?.result as T)
        transaction.onabort = () => reject(transaction.error ?? new Error(`${dbName}: transaction aborted`))
      })
    },
  }
}
