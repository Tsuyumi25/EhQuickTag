import { test, expect, type Page } from '@playwright/test'
import { gzipSync } from 'node:zlib'
import { injectMyTagsUserscript, injectUserscript, reinjectUserscript, seedDownloads } from './helpers'

// 標籤資料各有數 MB。留在 GM storage 的話，腳本管理器每存一個小值都要整包重寫，瀏覽器會停頓

const DOWNLOAD_URL = /db\.html\.json|wiki\.json\.gz|cjk-dict\.json\.gz|tagname_count\.csv\.gz/

const gmKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage)
  .filter(key => key.startsWith('eqt-test:')).map(key => key.slice('eqt-test:'.length)).sort())

const savedDownloads = (page: Page) => page.evaluate(() => new Promise<string[]>((resolve) => {
  const request = indexedDB.open('eh-quick-tag', 1)
  request.onsuccess = () => {
    const keys = request.result.transaction('downloads').objectStore('downloads').getAllKeys()
    keys.onsuccess = () => { request.result.close(); resolve((keys.result as string[]).sort()) }
  }
}))

function countDownloads(page: Page): () => number {
  let count = 0
  page.on('request', (request) => { if (DOWNLOAD_URL.test(request.url())) count += 1 })
  return () => count
}

async function reopen(page: Page, search: string): Promise<void> {
  await page.goto('https://e-hentai.org/')
  await page.locator('#f_search').fill(search)
  await reinjectUserscript(page)
}

const translatedChip = (page: Page) => page.locator('.eqt-search-panel__cells-row .eqt-search-panel__button', { hasText: '中文' })

test('下載的標籤資料不進 GM storage，再開一次頁面也不重抓', async ({ page }) => {
  const downloads = countDownloads(page)
  await injectUserscript(page, 'language:chinese$')
  await expect(translatedChip(page)).toBeVisible()
  await expect.poll(() => savedDownloads(page)).toEqual([
    'eqt_cjk_dict_v1', 'eqt_tag_count_v1', 'eqt_tag_db_v3', 'eqt_tag_wiki_v3',
  ])
  expect((await gmKeys(page)).filter(key => /tag_db|tag_wiki|tag_count|cjk_dict/.test(key))).toEqual([])

  const first = downloads()
  expect(first).toBe(4)
  await reopen(page, 'language:chinese$')
  await expect(translatedChip(page)).toBeVisible()
  await page.waitForTimeout(300)
  expect(downloads()).toBe(first)
})

test('更新後清掉 GM storage 裡歷代的下載資料，使用者的資料留著', async ({ page }) => {
  const mine = {
    'eqt_settings': '{"showSearchHistory":true}',
    'eqt-search-history': '["language:chinese"]',
    'eqt_mytags_gallery~0:1': '{}',
    'eqt_mytags_palette': '{}',
  }
  const stale = ['eqt_tag_db', 'eqt_tag_db_ts', 'eqt_tag_db_v2', 'eqt_tag_db_v3', 'eqt_tag_db_v3_ts', 'eqt_tag_wiki_v1',
    'eqt_tag_wiki_v3', 'eqt_tag_count_v1', 'eqt_cjk_dict_v1', 'eqt_locale_tags_v1_ja', 'eqt_locale_tags_v1_ts_ja', 'eqt_nh_pop']
  await page.addInitScript(([kept, dropped]) => {
    if (localStorage.getItem('seeded')) return
    localStorage.setItem('seeded', '1')
    for (const [key, value] of Object.entries(kept)) localStorage.setItem(`eqt-test:${key}`, JSON.stringify(value))
    for (const key of dropped) localStorage.setItem(`eqt-test:${key}`, '"[]"')
  }, [mine, stale] as const)
  await injectUserscript(page, '')

  await expect.poll(async () => (await gmKeys(page)).filter(key => stale.includes(key))).toEqual([])
  expect(await gmKeys(page)).toEqual(expect.arrayContaining(Object.keys(mine)))
})

test('快取的內容壞掉時重新下載', async ({ page }) => {
  const downloads = countDownloads(page)
  await seedDownloads(page, { eqt_tag_db_v3: '[{"fullTag":', eqt_tag_count_v1: 'null', eqt_tag_wiki_v3: 'null', eqt_cjk_dict_v1: '{}' })
  await injectUserscript(page, 'language:chinese$')
  await expect(translatedChip(page)).toBeVisible()
  await expect.poll(downloads).toBe(4)
})

test('同一頁好幾個地方要標籤資料庫，只下載一份', async ({ page }) => {
  let count = 0
  page.on('request', (request) => { if (request.url().includes('db.html.json')) count += 1 })
  await injectMyTagsUserscript(page)
  await expect.poll(() => count).toBe(1)
  await expect.poll(() => savedDownloads(page)).toContain('eqt_tag_db_v3')
  expect(count).toBe(1)
})

for (const [name, breakIt] of [
  ['打不開', () => { indexedDB.open = () => { throw new DOMException('denied', 'SecurityError') } }],
  ['沒有回應', () => { indexedDB.open = () => ({}) as IDBOpenDBRequest }],
  ['開得了但讀寫沒有回應', () => {
    const request = () => ({})
    IDBDatabase.prototype.transaction = () =>
      ({ objectStore: () => ({ get: request, put: request, delete: request }) }) as unknown as IDBTransaction
  }],
  ['空間不足', () => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args)
      request.addEventListener('success', () => this.transaction.abort())
      return request
    }
  }],
] as const) {
  test(`IndexedDB ${name}時，照樣下載來用`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(breakIt)
    await injectUserscript(page, 'language:chinese$')
    await expect(translatedChip(page)).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(300)
    expect(errors).toEqual([])
  })
}

test.describe('日文', () => {
  test.use({ locale: 'ja' })

  test('譯名也存在 IndexedDB，再開一次不重抓', async ({ page }) => {
    let count = 0
    const chip = page.locator('.eqt-search-panel__cells-row .eqt-search-panel__button', { hasText: '中国語' })
    await injectUserscript(page, '')
    await page.route(/locale-tags\/ja\.json\.gz$/, (route) => {
      count += 1
      return route.fulfill({
        contentType: 'application/gzip',
        headers: { 'access-control-allow-origin': '*' },
        body: gzipSync(JSON.stringify({ language: { chinese: '中国語' } })),
      })
    })
    await reopen(page, 'language:chinese$')
    await expect(chip).toBeVisible()
    await expect.poll(() => savedDownloads(page)).toContain('eqt_locale_tags_v1_ja')

    const first = count
    await reopen(page, 'language:chinese$')
    await expect(chip).toBeVisible()
    expect(count).toBe(first)
  })
})
