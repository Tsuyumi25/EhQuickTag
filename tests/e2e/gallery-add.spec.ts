import { test, expect } from '@playwright/test'
import { injectGalleryUserscript } from './helpers'

test('圖庫的新增：標籤牆點一顆就成為候選，上下鍵選到會顯示說明，Enter 加入；右鍵不會把還沒有的標籤加進來', async ({ page }) => {
  await page.addInitScript((settings) => {
    localStorage.setItem('eqt-test:eqt_settings', JSON.stringify(settings))
  }, JSON.stringify({ searchPanelShowRaw: true, tagLanguage: 'zh-Hant' }))
  await injectGalleryUserscript(page)
  await page.locator('.eqt-gallery-actions__split-btn--add').click()
  const panel = page.locator('.eqt-gallery-add-inline')
  const input = panel.locator('.eqt-gallery-add-inline__input')
  const chip = (tag: string) => panel.locator(`.eqt-tag-wall [data-tag="${tag}"]`)
  const candidate = (tag: string) => page.locator(`.eqt-gallery-taglist [data-ns-raw="${tag}"]`)
  await input.fill('n')
  await expect(chip('other:non-h')).toBeVisible()
  // 搜尋面板切成原文，不影響圖庫頁
  await expect(chip('other:non-h')).not.toHaveText('non-h')

  await chip('other:non-h').click({ button: 'right' })
  await expect(candidate('other:non-h')).toHaveCount(0)
  await chip('other:non-h').click()
  await expect(candidate('other:non-h')).toBeVisible()
  await expect(chip('other:non-h')).toHaveClass(/--selected-positive/)
  await expect(input).toBeFocused()

  await input.press('ArrowDown')
  await expect(page.locator('#gd5 .eqt-intro-panel__name-key')).toHaveText('female:negative-sample')
  await input.press('Enter')
  await expect(candidate('female:negative-sample')).toBeVisible()
})

test('圖庫的新增：只看有 My Tags 顏色的標籤，切完可以接著打字縮小範圍', async ({ page }) => {
  await page.addInitScript(() => { Object.assign(window, { apiuid: 1 }) })
  await injectGalleryUserscript(page)
  await page.locator('.eqt-gallery-actions__split-btn--add').click()
  const panel = page.locator('.eqt-gallery-add-inline')
  const chips = panel.locator('.eqt-tag-wall [data-tag]')
  const toggle = panel.getByRole('button', { name: '僅 My Tags 顏色' })
  await expect(panel.locator('[data-tag="other:non-h"]')).toBeVisible()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.locator('[data-tag="other:non-h"]')).toHaveCount(0)
  const all = await chips.count()
  expect(all).toBeGreaterThan(1)
  await page.keyboard.type('negative')
  await expect(chips).toHaveCount(1)
  await expect(chips).toHaveAttribute('data-tag', 'female:negative-sample')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
})
