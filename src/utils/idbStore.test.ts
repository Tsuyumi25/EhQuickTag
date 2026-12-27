import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createIdbStore, IdbUnavailableError } from './idbStore'

let count = 0
const freshStore = () => createIdbStore(`test-${count += 1}`, 'items')

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('createIdbStore', () => {
  it('寫到一半出錯，前面送出的也不算', async () => {
    const store = freshStore()
    await expect(store.transact('readwrite', (items) => {
      items.put('first', 'a')
      throw new Error('half way')
    })).rejects.toThrow('half way')
    expect(await store.transact('readonly', items => items.getAll())).toEqual([])
  })

  it('連線被關掉卻沒通知時，重開一條再試', async () => {
    const store = freshStore()
    let connection: IDBDatabase | undefined
    await store.transact('readwrite', (items) => {
      connection = items.transaction.db
      items.put('kept', 'a')
    })
    connection!.close()
    expect(await store.transact('readonly', items => items.getAll())).toEqual(['kept'])
  })

  it('不給用的環境跟一時沒回應要分得出來：只有前者能當成裡面是空的', async () => {
    const open = vi.spyOn(indexedDB, 'open')
    open.mockImplementationOnce(() => { throw new Error('denied') })
    await expect(freshStore().transact('readonly', items => items.getAll())).rejects.toBeInstanceOf(IdbUnavailableError)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const request = {} as { onsuccess: () => void, result: { close: () => void } }
    open.mockReturnValueOnce(request as unknown as IDBOpenDBRequest)
    const stuck = freshStore().transact('readonly', items => items.getAll())
    const outcome = expect(stuck).rejects.not.toBeInstanceOf(IdbUnavailableError)
    await vi.advanceTimersByTimeAsync(5000)
    await outcome

    // 放棄之後才打開的連線沒有人會用，留著會擋住清除網站資料
    request.result = { close: vi.fn() }
    request.onsuccess()
    expect(request.result.close).toHaveBeenCalled()
  })
})
