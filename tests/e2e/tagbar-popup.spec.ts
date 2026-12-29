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
