import { test, expect, type Page } from '@playwright/test'
import { gzipSync } from 'node:zlib'
import { injectMyTagsUserscript, injectUserscript, reinjectUserscript } from './helpers'

const COUNTS = gzipSync('tag_name,len\nlanguage:english,900\nfemale:negative-sample,500\nother:non-h,100\nfemale:yuri,50\n')

const tagsIn = (page: Page, selector: string) => page.locator(`${selector} [data-tag]`)
  .evaluateAll(elements => elements.map(element => element.getAttribute('data-tag')))

/** 先讓標籤庫載完、清單排好，標籤數量最後才放行 */
async function holdCounts(page: Page): Promise<() => void> {
  const gate = Promise.withResolvers<void>()
  await page.route(/tagname_count\.csv\.gz$/, async (route) => {
    await gate.promise
    await route.fulfill({ contentType: 'application/gzip', headers: { 'access-control-allow-origin': '*' }, body: COUNTS })
  })
  return () => gate.resolve()
}

const forgetDownloads = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => {
  const request = indexedDB.deleteDatabase('eh-quick-tag')
  request.onsuccess = request.onerror = () => resolve()
}))

test('標籤數量比標籤庫晚到，My Tags 的同一類裡照樣改回熱門的排前面', async ({ page }) => {
  await injectMyTagsUserscript(page)
  const releaseCounts = await holdCounts(page)
  await forgetDownloads(page)
  await page.reload()
  await reinjectUserscript(page)

  const females = async () => (await tagsIn(page, '.eqt-tag-catalog__results')).filter(tag => tag?.startsWith('female:'))
  await expect.poll(females).toContain('female:yuri')
  releaseCounts()
  await expect.poll(async () => (await females()).slice(0, 2)).toEqual(['female:negative-sample', 'female:yuri'])
})

test('標籤數量比標籤庫晚到，瀏覽標籤的同一類裡照樣改回熱門的排前面', async ({ page }) => {
  await injectUserscript(page, '')
  const releaseCounts = await holdCounts(page)
  await forgetDownloads(page)
  await page.goto('https://e-hentai.org/')
  await reinjectUserscript(page)
  await page.locator('.eqt-search-controls__add').click()

  const females = async () => (await tagsIn(page, '.eqt-tag-wall')).filter(tag => tag?.startsWith('female:'))
  await expect.poll(females).toContain('female:yuri')
  releaseCounts()
  await expect.poll(async () => (await females()).slice(0, 2)).toEqual(['female:negative-sample', 'female:yuri'])

  // 數量最多的在 language，分類的先後照樣是固定的
  const namespaces = [...new Set((await tagsIn(page, '.eqt-tag-wall')).map(tag => tag!.split(':')[0]))]
  expect(namespaces.indexOf('female')).toBe(0)
  expect(namespaces.indexOf('other')).toBeLessThan(namespaces.indexOf('language'))
})
