import { test, expect } from '@playwright/test'
import { injectUserscript } from './helpers'

test('標籤列設成點擊時：Tab 走進搜尋框會叫出來，切回視窗時放開 Tab 的那一下不會', async ({ page }) => {
  await injectUserscript(page)
  await page.getByRole('button', { name: '設定', exact: true }).click()
  await page.locator('.eqt-settings__tab', { hasText: '標籤列' }).first().click()
  await page.getByRole('group', { name: '標籤列', exact: true }).getByRole('button', { name: '點擊時' }).click()
  await page.locator('.eqt-settings__close-btn').click()

  const input = page.locator('input[name="f_search"]')
  const popup = page.locator('.eqt-tag-bar__lines--popup')
  await input.focus()
  await input.dispatchEvent('keyup', { key: 'Tab' })
  await expect(popup).toHaveCount(0)

  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(input).toBeFocused()
  await expect(popup).toBeVisible()
})

test('標籤列浮層或標籤建議冒出來時壓暗頁面；建議佔住浮層同一塊', async ({ page }) => {
  await page.addInitScript((settings) => {
    localStorage.setItem('eqt-test:eqt_settings', JSON.stringify(settings))
  }, JSON.stringify({ tagBarDisplay: 'onSearch' }))
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  const scrim = page.locator('.eqt-search-scrim')
  const popup = page.locator('.eqt-tag-bar__lines--popup')
  const suggest = page.locator('.eqt-search-suggest')
  await expect(scrim).toHaveCSS('opacity', '0')
  await input.click()
  await expect(popup).toBeVisible()
  await expect(scrim).toHaveCSS('opacity', '1')
  await input.pressSequentially('yu')
  await expect(suggest).toBeVisible()
  const [below, above] = [(await popup.boundingBox())!, (await suggest.boundingBox())!]
  for (const side of ['x', 'y', 'width'] as const) expect(Math.abs(below[side] - above[side]), side).toBeLessThan(1)

  await input.press('Escape')
  await expect(suggest).toHaveCount(0)
  await expect(scrim).toHaveCSS('opacity', '1')
  await input.press('Escape')
  await expect(popup).toHaveCount(0)
  await expect(scrim).toHaveCSS('opacity', '0')
})

test('標籤列與搜尋面板都常駐：點搜尋框不壓暗，打字跳出建議才壓暗', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  const scrim = page.locator('.eqt-search-scrim')
  await input.click()
  await page.waitForTimeout(300)
  await expect(scrim).toHaveCSS('opacity', '0')
  await input.pressSequentially('yu')
  await expect(scrim).toHaveCSS('opacity', '1')
  await input.press('Escape')
  await expect(scrim).toHaveCSS('opacity', '0')
})
