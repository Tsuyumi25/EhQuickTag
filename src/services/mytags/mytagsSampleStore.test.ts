import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SampleGallery } from '@/services/mytags/mytagsSamples'

const { storage, cacheGet, cacheSet, cacheKeys, cacheDelete, isIncognito } = vi.hoisted(() => {
  const values = new Map<string, string>()
  return {
    storage: values,
    cacheGet: vi.fn(async (key: string) => values.get(key) ?? null),
    cacheSet: vi.fn(async (key: string, value: string) => { values.set(key, value) }),
    cacheKeys: vi.fn(async (prefix: string) => [...values.keys()].filter((key) => key.startsWith(prefix))),
    cacheDelete: vi.fn(async (key: string) => { values.delete(key) }),
    isIncognito: vi.fn(() => false),
  }
})

vi.mock('@/services/gmStorage', () => ({ cacheGet, cacheSet, cacheKeys, cacheDelete, isIncognito }))

import {
  clearSamples, createSampleStore, exportSamples, importedSamples, importSamples, SampleFileError,
} from '@/services/mytags/mytagsSampleStore'

const gallery: SampleGallery = {
  gid: 1,
  token: '0123456789',
  title: 'sample',
  category: 'Misc',
  thumb: 'https://ehgt.org/t/sample.jpg',
  tags: [],
}
const other: SampleGallery = { ...gallery, gid: 2, title: 'other' }

const DB_NAME = 'eh-quick-tag-samples'

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

const itemKeys = () => [...storage.keys()].filter((key) => key.startsWith('eqt_mytags_gallery~'))

function seedGmSample(sample: SampleGallery, namespace = '0'): void {
  storage.set(`eqt_mytags_gallery~${namespace}:${sample.gid}`, JSON.stringify({ schema: 2, value: sample }))
}

beforeEach(async () => {
  await settle(indexedDB.deleteDatabase(DB_NAME))
  storage.clear()
  vi.clearAllMocks()
})

afterEach(() => {
  vi.useRealTimers()
  // hoisted 的 mock 要留著實作，只還原 spyOn 的
  vi.restoreAllMocks()
})

/** open 一直沒有回應，五秒後放棄 */
async function whileStuck<T>(run: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(indexedDB, 'open').mockReturnValue({} as IDBOpenDBRequest)
  const result = run()
  result.catch(() => {})
  await vi.advanceTimersByTimeAsync(0)
  await vi.advanceTimersByTimeAsync(5000)
  return result
}

describe('mytags sample persistence', () => {
  it('清除一般與已刪除樣本，保留人工判斷及其他儲存資料', async () => {
    const store = createSampleStore()
    await store.load()
    await store.saveGalleries({ 1: gallery, 2: { ...other, expunged: true } })
    await store.saveVerdicts({ 1: 'keep', 2: 'block' })
    storage.set('eqt_mytags_edit:7', 'pending edits')

    await clearSamples()

    await expect(createSampleStore().load()).resolves.toEqual({
      galleries: {},
      verdicts: { 1: 'keep', 2: 'block' },
    })
    expect(storage.get('eqt_mytags_edit:7')).toBe('pending edits')
  })

  it('清除前送出、還沒寫完的存檔，不會事後補回來', async () => {
    const store = createSampleStore()
    await store.load()
    const saves = [store.saveGalleries({ 1: gallery }), store.saveGalleries({ 1: gallery, 2: other })]
    await clearSamples()
    await Promise.all(saves)
    expect((await createSampleStore().load()).galleries).toEqual({})
  })

  it('正在搬舊樣本時按下清除，舊樣本不會搬進來', async () => {
    seedGmSample(gallery)
    const reading = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const get = cacheGet.getMockImplementation()!
    cacheGet.mockImplementation(async (key) => {
      const value = await get(key)
      if (key.startsWith('eqt_mytags_gallery~')) {
        reading.resolve()
        await release.promise
      }
      return value
    })
    const loading = createSampleStore().load()
    await reading.promise
    await clearSamples()
    release.resolve()
    await loading
    cacheGet.mockImplementation(get)

    expect((await createSampleStore().load()).galleries).toEqual({})
    expect(itemKeys()).toEqual([])
  })

  it('清除還在收拾舊資料時新抓的樣本留得住', async () => {
    seedGmSample(gallery)
    const store = createSampleStore()
    const cleaning = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const remove = cacheDelete.getMockImplementation()!
    cacheDelete.mockImplementation(async (key) => {
      cleaning.resolve()
      await release.promise
      await remove(key)
    })
    const clearing = clearSamples()
    await cleaning.promise
    await store.saveGalleries({ 2: other })
    release.resolve()
    await clearing
    cacheDelete.mockImplementation(remove)
    expect((await createSampleStore().load()).galleries).toEqual({ 2: other })
  })

  it('載入途中清除、又匯入同一本：面板的下一次存檔不會把它刪掉', async () => {
    const seed = createSampleStore()
    await seed.load()
    await seed.saveGalleries({ 1: gallery })
    const text = await exportSamples()

    const reading = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const keys = cacheKeys.getMockImplementation()!
    cacheKeys.mockImplementation(async (prefix) => {
      if (prefix.startsWith('eqt_mytags_verdict')) {
        reading.resolve()
        await release.promise
      }
      return keys(prefix)
    })
    const panel = createSampleStore()
    const loading = panel.load()
    await reading.promise
    await clearSamples()
    await importSamples(text)
    release.resolve()
    await loading
    cacheKeys.mockImplementation(keys)

    await panel.saveGalleries({})
    expect((await createSampleStore().load()).galleries).toEqual({ 1: gallery })
  })

  it('IndexedDB 一時沒有回應時，清除與匯出都說失敗，不假裝成功', async () => {
    seedGmSample(gallery)
    await expect(whileStuck(() => clearSamples())).rejects.toThrow('timed out')
    // 失敗就整個沒清，不會只刪掉一半
    expect(itemKeys()).toHaveLength(1)
    vi.restoreAllMocks()
    vi.useRealTimers()
    await expect(whileStuck(() => exportSamples())).rejects.toThrow('timed out')
  })

  it('樣本讀不到時人工判斷照樣載入，原因一起回報', async () => {
    storage.set('eqt_mytags_verdict:1', JSON.stringify({ schema: 2, value: 'keep' }))
    const loaded = await whileStuck(() => createSampleStore().load())
    expect(loaded).toMatchObject({ galleries: {}, verdicts: { 1: 'keep' } })
    expect(loaded.galleriesError).toBeInstanceOf(Error)
  })

  it('兩個面板依序標記不同圖庫，人工判斷都能重新載入', async () => {
    const first = createSampleStore()
    const second = createSampleStore()
    await Promise.all([first.load(), second.load()])
    await first.saveVerdicts({ 1: 'keep' })
    await second.saveVerdicts({ 2: 'block' })
    expect((await createSampleStore().load()).verdicts).toEqual({ 1: 'keep', 2: 'block' })
  })

  it('清除之後，舊樣本不會被面板的下一次存檔重貼，新抓的照常存', async () => {
    const store = createSampleStore()
    await store.load()
    await store.saveGalleries({ 1: gallery })

    await clearSamples()
    await store.saveGalleries({ 1: gallery, 2: other })

    expect((await createSampleStore().load()).galleries).toEqual({ 2: other })
  })

  it('兩個面板各存各的樣本，後存的不會蓋掉先存的', async () => {
    const first = createSampleStore()
    const second = createSampleStore()
    await Promise.all([first.load(), second.load()])

    await first.saveGalleries({ 1: gallery })
    await second.saveGalleries({ 2: other })

    expect((await createSampleStore().load()).galleries).toEqual({ 1: gallery, 2: other })
  })

  it('一邊標判斷、一邊抓樣本，兩邊都留著', async () => {
    const judging = createSampleStore()
    const fetching = createSampleStore()
    await Promise.all([judging.load(), fetching.load()])

    await judging.saveVerdicts({ 1: 'block' })
    await fetching.saveGalleries({ 1: gallery })

    await expect(createSampleStore().load()).resolves.toEqual({
      galleries: { 1: gallery },
      verdicts: { 1: 'block' },
    })
  })

  it('只寫還沒存過的那幾本：剛載入的、別處匯入的都不重寫，手上沒有的也不刪', async () => {
    const seed = createSampleStore()
    await seed.load()
    await seed.saveGalleries({ 1: gallery })

    const panel = createSampleStore()
    const { galleries } = await panel.load()
    const third = { ...gallery, gid: 3 }
    panel.markSaved({ 3: third })
    const put = vi.spyOn(IDBObjectStore.prototype, 'put')
    await panel.saveGalleries({ ...galleries, 3: third })
    expect(put).not.toHaveBeenCalled()

    await panel.saveGalleries({ 2: other })
    expect(put.mock.calls.map(([, id]) => id)).toEqual(['2'])
    expect((await createSampleStore().load()).galleries).toEqual({ 1: gallery, 2: other })
  })

  it('搬遷舊版整份表，搬完才刪掉舊 key', async () => {
    storage.set('eqt_mytags_galleries', JSON.stringify({ schema: 1, galleries: { 1: gallery } }))
    storage.set('eqt_mytags_verdicts', JSON.stringify({ schema: 1, verdicts: { 1: 'keep' } }))

    await expect(createSampleStore().load()).resolves.toEqual({
      galleries: { 1: gallery },
      verdicts: { 1: 'keep' },
    })
    expect(storage.has('eqt_mytags_galleries')).toBe(false)
    expect(storage.has('eqt_mytags_verdicts')).toBe(false)
    await expect(createSampleStore().load()).resolves.toEqual({
      galleries: { 1: gallery },
      verdicts: { 1: 'keep' },
    })
  })

  it('清除會連舊版整份表一起丟掉，樣本不會在下次載入時復活', async () => {
    storage.set('eqt_mytags_galleries', JSON.stringify({ schema: 1, galleries: { 1: gallery } }))
    storage.set('eqt_mytags_verdicts', JSON.stringify({ schema: 1, verdicts: { 1: 'keep' } }))

    await clearSamples()

    await expect(createSampleStore().load()).resolves.toEqual({
      galleries: {},
      verdicts: { 1: 'keep' },
    })
  })

  it('壞掉的單筆只影響自己', async () => {
    const store = createSampleStore()
    await store.load()
    await store.saveGalleries({ 1: gallery, 2: other })
    const db = await settle(indexedDB.open(DB_NAME))
    await settle(db.transaction('galleries', 'readwrite').objectStore('galleries').put('{broken', '2'))
    await settle(db.transaction('galleries', 'readwrite').objectStore('galleries').put('{}', '3'))
    db.close()

    await expect(createSampleStore().load()).resolves.toEqual({
      galleries: { 1: gallery },
      verdicts: {},
    })
  })

  it('已刪除樣本與沒有狀態的舊樣本能共同保存，人工判斷不變', async () => {
    const store = createSampleStore()
    await store.load()
    await store.saveGalleries({
      1: gallery,
      2: { ...other, expunged: true },
      3: { ...gallery, gid: 3, expunged: false },
    })
    await store.saveVerdicts({ 1: 'keep', 2: 'block' })

    const loaded = await createSampleStore().load()
    expect(Object.keys(loaded.galleries).sort()).toEqual(['1', '2', '3'])
    expect(Object.values(loaded.galleries).filter((item) => item.expunged === true).map((item) => item.gid))
      .toEqual([2])
    expect(loaded.verdicts).toEqual({ 1: 'keep', 2: 'block' })
  })

  it('讀不懂的舊表原地保留，不當成空資料刪掉', async () => {
    storage.set('eqt_mytags_galleries', JSON.stringify({ schema: 99, galleries: { 1: gallery } }))
    storage.set('eqt_mytags_verdicts', '{broken')

    await expect(createSampleStore().load()).resolves.toEqual({ galleries: {}, verdicts: {} })
    expect(storage.has('eqt_mytags_galleries')).toBe(true)
    expect(storage.has('eqt_mytags_verdicts')).toBe(true)
  })

  it('存檔失敗的那幾本，下一次存檔會重送', async () => {
    const store = createSampleStore()
    await store.load()
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw new Error('disk error') })
    await expect(store.saveGalleries({ 1: gallery })).rejects.toThrow('disk error')

    await store.saveGalleries({ 1: gallery })
    expect((await createSampleStore().load()).galleries).toEqual({ 1: gallery })
  })
})

describe('從 GM storage 搬到 IndexedDB', () => {
  it('搬現在這一代的樣本，搬完 GM storage 裡一筆不留；IndexedDB 已有的不動', async () => {
    const store = createSampleStore()
    await store.load()
    await store.saveGalleries({ 1: gallery })
    storage.set('eqt_mytags_samples_generation', 'k3x9')
    seedGmSample({ ...gallery, title: 'older copy' }, 'k3x9')
    seedGmSample(other, 'k3x9_base')
    seedGmSample({ ...gallery, gid: 3 }, '0')

    expect((await createSampleStore().load()).galleries).toEqual({ 1: gallery, 2: other })
    expect([...storage.keys()]).toEqual([])
  })

  it('IndexedDB 寫不進去就不刪 GM storage 的', async () => {
    seedGmSample(gallery)
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw new Error('disk error') })
    // 這裡丟的錯在瀏覽器裡會中止整筆交易
    expect((await createSampleStore().load()).galleriesError).toBeInstanceOf(Error)
    expect(itemKeys()).toHaveLength(1)
    expect((await createSampleStore().load()).galleries).toEqual({ 1: gallery })
  })

  it('沒有 IndexedDB 可用時照樣看得到舊樣本，也不刪它們', async () => {
    seedGmSample(gallery)
    vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new Error('denied') })
    expect((await createSampleStore().load()).galleries).toEqual({ 1: gallery })
    expect(itemKeys()).toHaveLength(1)
  })
})

describe('搬家不弄丟、不復活', () => {
  it('無痕視窗看得到舊樣本，但不搬走：它的 IndexedDB 關掉視窗就沒了', async () => {
    isIncognito.mockReturnValueOnce(true)
    seedGmSample(gallery)
    expect((await createSampleStore().load()).galleries).toEqual({ 1: gallery })
    expect(itemKeys()).toHaveLength(1)
  })

  it('刪到一半中斷，清掉過的第一代樣本也不會復活', async () => {
    storage.set('eqt_mytags_samples_generation', 'k3x9')
    seedGmSample(gallery, 'k3x9')
    seedGmSample(other, '0')
    const remove = cacheDelete.getMockImplementation()!
    cacheDelete.mockImplementation(async (key) => {
      if (key === 'eqt_mytags_gallery~0:2') throw new Error('tab closed')
      await remove(key)
    })
    await createSampleStore().load()
    cacheDelete.mockImplementation(remove)

    expect(storage.has('eqt_mytags_gallery~0:2')).toBe(true)
    expect((await createSampleStore().load()).galleries).toEqual({ 1: gallery })
    expect([...storage.keys()]).toEqual([])
  })

  it('清掉過、只剩代號與墓碑時也收乾淨', async () => {
    storage.set('eqt_mytags_samples_generation', 'k3x9')
    storage.set('eqt_mytags_gallery~k3x9:1', JSON.stringify({ schema: 2, deleted: true }))
    expect((await createSampleStore().load()).galleries).toEqual({})
    expect([...storage.keys()]).toEqual([])
  })

  it('匯出只讀不搬，還沒搬的樣本也在檔案裡', async () => {
    seedGmSample(gallery)
    expect(JSON.parse(await exportSamples()).galleries).toEqual([gallery])
    expect(itemKeys()).toHaveLength(1)
  })
})

describe('匯出、匯入樣本', () => {
  async function exportOf(galleries: Record<string, SampleGallery>): Promise<string> {
    const store = createSampleStore()
    await store.load()
    await store.saveGalleries(galleries)
    const text = await exportSamples()
    await clearSamples()
    return text
  }

  it('帶到另一邊只補上沒有的，原有的留著', async () => {
    const text = await exportOf({ 1: gallery, 2: { ...other, expunged: true } })
    const mine = { ...gallery, title: 'mine' }
    const store = createSampleStore()
    await store.load()
    await store.saveGalleries({ 1: mine })

    await expect(importSamples(text)).resolves.toBe(1)
    expect((await createSampleStore().load()).galleries).toEqual({ 1: mine, 2: { ...other, expunged: true } })
    await expect(importSamples(text)).resolves.toBe(0)
  })

  it('資料不對勁的跳過；封面不在 EH 圖床的只留資料，不會連出去', async () => {
    const file = JSON.parse(await exportOf({ 1: gallery }))
    file.galleries.push(
      { ...other, token: '../../logout' },
      { ...other, gid: 3, tags: 'tag' },
      null,
      { ...other, gid: 4, thumb: 'https://exhentai.org/logout' },
      { ...other, gid: 5, thumb: 'https://ehgt.org.example.invalid/1.jpg' },
    )
    await expect(importSamples(JSON.stringify(file))).resolves.toBe(3)
    expect((await createSampleStore().load()).galleries).toEqual({
      1: gallery, 4: { ...other, gid: 4, thumb: '' }, 5: { ...other, gid: 5, thumb: '' },
    })
  })

  it('匯入途中按下清除，面板不會收到要補的樣本', async () => {
    const text = await exportOf({ 1: gallery })
    const importing = importSamples(text)
    await Promise.all([clearSamples(), importing])
    expect(importedSamples.value).toEqual({})
  })

  it.each(['{', 'null', '{"format":"eh-quick-tag-backup","version":1,"data":{}}'])('不是樣本檔：%s', async (text) => {
    await expect(importSamples(text)).rejects.toBeInstanceOf(SampleFileError)
  })
})
