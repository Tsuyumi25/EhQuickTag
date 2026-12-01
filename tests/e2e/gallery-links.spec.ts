import { test, expect } from '@playwright/test'
import { injectGalleryUserscript } from './helpers'

test('搜尋是帶著選取詞的連結，中鍵在背景開新分頁後才清掉選取', async ({ page }) => {
  await injectGalleryUserscript(page)
  const chips = page.locator('.eqt-gallery-chip')
  await expect(chips.first()).toBeVisible()
  const search = page.locator('.eqt-gallery-actions__shape--search')
  await expect(search).toBeDisabled()

  await chips.nth(0).locator('.eqt-gallery-chip__body').click()
  await expect(search).toHaveAttribute('href', /\/\?f_search=./)
  const href = (await search.getAttribute('href'))!

  await page.context().route(/\/\?f_search=/, (route) => route.fulfill({ contentType: 'text/html', body: '' }))
  const opening = page.context().waitForEvent('page')
  // 搜尋是 L 形、鋪滿整塊再用 clip-path 裁，正中央落在跟預覽之間的縫上，改點左上角
  await search.click({ button: 'middle', position: { x: 12, y: 12 } })
  const opened = await opening
  await opened.waitForURL(href)
  await expect(page.locator('.eqt-gallery-actions__btn--vote .eqt-gallery-actions__count')).toHaveText(['0', '0'])
  await expect(search).toBeDisabled()
})
