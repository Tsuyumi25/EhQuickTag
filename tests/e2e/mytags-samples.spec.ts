import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { injectMyTagsUserscript, reinjectUserscript } from './helpers'

const sample = (gid: number) =>
  ({ gid, token: '0123456789', title: `sample ${gid}`, category: 'Misc', thumb: '', tags: [] as string[] })

const gmSampleKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage)
  .filter(key => key.startsWith('eqt-test:eqt_mytags_gallery')))

const samplesSection = (page: Page) => page.locator('.eqt-settings__section', { has: page.locator('.eqt-settings__clear-samples') })

const importFile = (page: Page, text: string) => samplesSection(page).locator('input[type="file"]')
  .setInputFiles({ name: 'samples.json', mimeType: 'application/json', buffer: Buffer.from(text) })

test('更新後第一次打開 My Tags，舊樣本搬進 IndexedDB；匯出、清空再匯入後面板跟著補回來', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript((samples) => {
    if (localStorage.getItem('seeded')) return
    localStorage.setItem('seeded', '1')
    for (const value of samples) {
      localStorage.setItem(`eqt-test:eqt_mytags_gallery~0:${value.gid}`, JSON.stringify(JSON.stringify({ schema: 2, value })))
    }
  }, [sample(1), sample(2)])
  await injectMyTagsUserscript(page)

  const tiles = page.locator('.eqt-preview__tile')
  await expect(tiles).toHaveCount(2)
  await expect.poll(() => gmSampleKeys(page)).toEqual([])

  await page.locator('.eqt-panel__btn--settings').click()
  const downloading = page.waitForEvent('download')
  await samplesSection(page).locator('.eqt-settings__data-btn').first().click()
  const text = await readFile(await (await downloading).path(), 'utf-8')
  expect(JSON.parse(text).galleries).toHaveLength(2)

  await page.locator('.eqt-settings__clear-samples').click()
  await page.locator('.eqt-confirm__action').click()
  await expect(tiles).toHaveCount(0)

  await importFile(page, text)
  await expect(tiles).toHaveCount(2)
  await importFile(page, '{}')
  await expect(page.locator('.eqt-toaster__item', { hasText: '不是有效的樣本檔' })).toBeVisible()

  await page.reload()
  await reinjectUserscript(page)
  await expect(tiles).toHaveCount(2)
  expect(errors).toEqual([])
})

test('樣本讀取失敗時跳出提示，標籤照樣能編輯', async ({ page }) => {
  await page.addInitScript(() => {
    const getAll = IDBObjectStore.prototype.getAll
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === 'galleries') throw new DOMException('broken', 'UnknownError')
      return getAll.apply(this, args)
    }
  })
  await injectMyTagsUserscript(page)

  await expect(page.locator('.eqt-toaster__item')).toBeVisible()
  await expect(page.locator('.eqt-panel')).not.toHaveAttribute('inert')
  await page.locator('.eqt-taglist__chip').first().click()
  await expect(page.locator('.eqt-taglist__row--on')).toHaveCount(1)
})
