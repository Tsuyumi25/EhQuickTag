import { test, expect } from '@playwright/test'
import { injectGalleryUserscript } from './helpers'

test('搜尋是帶著選取詞的連結，中鍵在背景開新分頁後才清掉選取', async ({ page }) => {
  await injectGalleryUserscript(page)
  const chips = page.locator('.eqt-gallery-chip')
  await expect(chips.first()).toBeVisible()
  const search = page.locator('.eqt-gallery-actions__split-btn--search')
  await expect(search).toBeDisabled()

  await chips.nth(0).locator('.eqt-gallery-chip__body').click()
  await expect(search).toHaveAttribute('href', /\/\?f_search=./)
  const href = (await search.getAttribute('href'))!

  await page.context().route(/\/\?f_search=/, (route) => route.fulfill({ contentType: 'text/html', body: '' }))
  const opening = page.context().waitForEvent('page')
  await search.click({ button: 'middle' })
  const opened = await opening
  await opened.waitForURL(href)
  await expect(page.locator('.eqt-gallery-actions__btn--vote .eqt-gallery-actions__count')).toHaveText(['0', '0'])
  await expect(search).toBeDisabled()
})

test('預覽在頁面上的預覽框打開同一個搜尋，打開後清掉選取', async ({ page }) => {
  await injectGalleryUserscript(page)
  await page.context().route(/\/\?f_search=/, (route) => route.fulfill({ contentType: 'text/html', body: '' }))
  const glance = page.locator('.eqt-gallery-actions__split-btn--glance')
  const search = page.locator('.eqt-gallery-actions__split-btn--search')
  await expect(glance).toBeDisabled()

  await page.locator('.eqt-gallery-chip__body').first().click()
  const href = (await search.getAttribute('href'))!
  await glance.click()
  await expect(page.locator('.eqt-glance__frame')).toHaveAttribute('src', href)
  await expect(page.locator('.eqt-gallery-actions__btn--vote .eqt-gallery-actions__count')).toHaveText(['0', '0'])
  await expect(glance).toBeDisabled()
})

test('預覽框裡沒有預覽鍵，搜尋撐滿整格', async ({ page }) => {
  await page.addInitScript(() => { window.name = 'eqt-glance' })
  await injectGalleryUserscript(page)
  const split = page.locator('.eqt-gallery-actions__split--search')
  await expect(split).toBeVisible()
  await expect(page.locator('.eqt-gallery-actions__split-btn--glance')).toHaveCount(0)
  const inner = await split.evaluate((e) => e.clientWidth)
  const searchBox = (await page.locator('.eqt-gallery-actions__split-btn--search').boundingBox())!
  expect(Math.round(searchBox.width)).toBe(inner)
})
