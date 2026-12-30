import { test, expect, type Page } from '@playwright/test'
import { injectUserscript, reinjectUserscript } from './helpers'

// === Tier 1 / ①：左鍵激活、左鍵關閉，#f_search 雙向同步 ===
test('左鍵 tag button 開關 Include 並同步 #f_search', async ({ page }) => {
  await injectUserscript(page)

  // 預設 profile 第一行第一顆按鈕「中文」對應 l:chinese$
  const btn = page.locator('.eqt-tag-bar__btn').filter({ hasText: /^中文$/ }).first()
  await expect(btn).toBeVisible()
  await expect(btn).toHaveClass(/eqt-tag-bar__btn--off/)

  await btn.click()
  await expect(btn).toHaveClass(/eqt-tag-bar__btn--include/)
  await expect(page.locator('#f_search')).toHaveValue('l:chinese$')

  await btn.click()
  await expect(btn).toHaveClass(/eqt-tag-bar__btn--off/)
  await expect(page.locator('#f_search')).toHaveValue('')
})

// === Tier 1 / ②：最後激活的那顆鍵才能關：左鍵後右鍵換成 Exclude、中鍵換成 Or ===
test('換鍵就換狀態、同一顆鍵才關回 Off，跟 token prefix 對齊', async ({ page }) => {
  await injectUserscript(page)

  const btn = page.locator('.eqt-tag-bar__btn').filter({ hasText: /^中文$/ }).first()
  await btn.click()
  await btn.click({ button: 'right' })
  await expect(btn).toHaveClass(/eqt-tag-bar__btn--exclude/)
  await expect(page.locator('#f_search')).toHaveValue(/-l:chinese\$/)

  await btn.click({ button: 'middle' })
  await expect(btn).toHaveClass(/eqt-tag-bar__btn--or/)
  await expect(page.locator('#f_search')).toHaveValue(/~l:chinese\$/)

  await btn.click({ button: 'right' })
  await expect(btn).toHaveClass(/eqt-tag-bar__btn--exclude/)
  await btn.click({ button: 'right' })
  await expect(btn).toHaveClass(/eqt-tag-bar__btn--off/)
  await expect(page.locator('#f_search')).toHaveValue('')
})

// === Tier 1 / ③：clearSearch 順序競爭 — Off chip 留殘、history 確實 push（即使 UI 隱藏）===
test('clearSearch 後 SearchPanel chip 殘留為 Off、history 寫入 storage', async ({ page }) => {
  await injectUserscript(page)

  // language:chinese 同 identity 進 default profile 的「中文」button 牆 —— 用這個
  // term 才能驗到「button 牆內 term 仍會 push 進 history」這條原本沒人守的 invariant。
  // UI 上 history row 被 visibleHistory 過濾（sessionTerms 同 identity）、看不到，
  // 改用 storage assert 直接驗 markEntriesOff 內 history.value.unshift 真的跑了
  await page.locator('#f_search').fill('language:chinese')
  const chip = page.locator('.eqt-search-panel__button').filter({ hasText: /中文|chinese/ }).first()
  await expect(chip).toBeVisible()
  await expect(chip).toHaveClass(/eqt-search-panel__button--include/)

  await page.getByTestId('clear-search').click()

  await expect(page.locator('#f_search')).toHaveValue('')
  // 順序若顛倒、syncFromSearch 會把 active entry 全丟、chip 直接消失。
  // chip 還在 + state 變 Off 才證明 markEntriesOff 先跑、emit 後 syncFromSearch 走
  // 「!active 保留」分支
  await expect(chip).toBeVisible()
  await expect(chip).toHaveClass(/eqt-search-panel__button--off/)

  // history 必須真的有 term（debounce flush 後 storage 看得到）；
  // 即使 visibleHistory UI 過掉，invariant「button 牆內 term 進 history」仍要守
  await page.waitForFunction(() => {
    const raw = localStorage.getItem('eqt-test:eqt-search-history')
    if (!raw) return false
    const parsed = JSON.parse(raw)
    return typeof parsed === 'string' && parsed.includes('language:chinese')
  })
})

// === Tier 1 / ④：編輯模式 + 新增 tag button → TagBar 多出一顆 ===
test('編輯 → + 標籤 → 填寫 → 儲存 → TagBar 多一顆按鈕', async ({ page }) => {
  await injectUserscript(page)

  const allBtns = page.locator('.eqt-tag-bar__btn')
  const countBefore = await allBtns.count()

  await page.locator('.eqt-tag-bar__ctrl--toggle').click()
  await expect(page.locator('.eqt-tag-bar__line-add')).toBeVisible()

  // 「+ 標籤」是 ctrl-split 內第一顆，URL 是第二顆
  await page.locator('.eqt-tag-bar__ctrl-split-btn').first().click()
  await expect(page.locator('.eqt-popup-overlay')).toBeVisible()

  // 等 tag input 不再 disabled（loadTagDb 走完 mockEh fulfill 路徑 + buildIndex 後 dbReady=true）
  const tagInput = page.locator('.eqt-row__tag-input').first()
  await expect(tagInput).toBeEnabled()
  await tagInput.fill('yuri')

  await page.locator('.eqt-popup-overlay').getByRole('button', { name: /^儲存/ }).click()
  await expect(page.locator('.eqt-popup-overlay')).toBeHidden()

  await expect(allBtns).toHaveCount(countBefore + 1)
})

test('tag 與 URL button 的左鍵編輯 popup 不顯示調色盤', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  await page.locator('.eqt-tag-bar__line').getByRole('button', { name: '中文', exact: true }).click()
  const popup = page.locator('.eqt-popup-overlay')
  await expect(popup).toBeVisible()
  await expect(popup.locator('.eqt-line-color__trigger')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.locator('.eqt-tag-bar__ctrl-split-btn').nth(1).click()
  await expect(popup).toBeVisible()
  await expect(popup.locator('.eqt-line-color__trigger')).toHaveCount(0)
})

// === Tier 1 / ⑤：Search history 跨 reload 存活 ===
test('history 跨 reload 還留在 SearchPanel', async ({ page }) => {
  await injectUserscript(page)

  // artist:e2etest 不在 default profile button 牆，reload 後 visibleHistory 不會被
  // buttonIdentities 過濾掉（test ③ 已 cover button 牆內路徑 via storage assert）
  await page.locator('#f_search').fill('artist:e2etest')
  await page.locator('.eqt-search-panel__button').filter({ hasText: 'e2etest' }).first().waitFor()
  await page.getByTestId('clear-search').click()
  await expect(page.locator('#f_search')).toHaveValue('')

  // schedulePersist 是 100ms debounce、reload 會拋掉 JS context → onScopeDispose
  // 沒機會 flush。等 localStorage 真的寫了再 reload
  await page.waitForFunction(() => localStorage.getItem('eqt-test:eqt-search-history') !== null)

  await page.reload()
  await reinjectUserscript(page)

  await expect(page.locator('.eqt-tag-bar')).toBeVisible()
  // loadHistory async；row 出現代表 storage round-trip + reclaim 後仍有 term 殘留
  await expect(page.locator('.eqt-search-panel__label', { hasText: '歷史' })).toBeVisible()
  await expect(
    page.locator('.eqt-search-panel').getByRole('button', { name: '繪師:e2etest', exact: true }),
  ).toBeVisible()
})

// 加回搜尋的歷史 chip 會離開歷史列；邊刷邊套的話後面的 chip 補位滑到游標底下會被順手刷到
test('刷過的歷史 chip 放開才加回搜尋，沒刷到的留在歷史', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('#f_search').fill('artist:e2ea artist:e2eb artist:e2ec')
  await page.locator('.eqt-search-panel__button').filter({ hasText: 'e2ec' }).first().waitFor()
  await page.getByTestId('clear-search').click()
  await page.waitForFunction(() => (localStorage.getItem('eqt-test:eqt-search-history') ?? '').includes('e2ec'))
  await page.reload()
  await reinjectUserscript(page)

  const chips = page.locator('.eqt-search-panel [data-history]:visible')
  await expect(chips).toHaveCount(3)
  const [first, second, third] = await chips.evaluateAll(els => els.map(e => e.getAttribute('data-history')!))
  const chip = (positive: string) => page.locator(`.eqt-search-panel [data-history="${positive}"]:visible`)
  const a = (await chip(first).boundingBox())!
  const b = (await chip(second).boundingBox())!

  await page.mouse.move(a.x + 4, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 })
  // 還按著：兩顆只換成預覽色、留在原位
  await expect(chip(first)).toHaveClass(/eqt-search-panel__button--include/)
  await expect(chip(second)).toHaveClass(/eqt-search-panel__button--include/)
  await expect(page.locator('#f_search')).toHaveValue('')
  await page.mouse.up()

  await expect(page.locator('#f_search')).toHaveValue(new RegExp(`${first}.*${second}|${second}.*${first}`))
  await expect(page.locator('#f_search')).not.toHaveValue(new RegExp(third))
  await expect(chip(third)).toBeVisible()
})

// 甩得快時一次 mousemove 跨過好幾顆，每一顆都要留得住，不能只剩最後一顆
test('一次 mousemove 跨過的 tag 按鈕全部選上', async ({ page }) => {
  await injectUserscript(page)
  const button = (name: string) => page.locator('.eqt-tag-bar__line').getByRole('button', { name, exact: true })
  const from = (await button('韓語').boundingBox())!
  const to = (await button('中文').boundingBox())!
  const y = from.y + from.height / 2

  await page.mouse.move(from.x + from.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, y)
  await page.mouse.up()

  for (const name of ['中文', '英語', '日語', '韓語']) {
    await expect(button(name)).toHaveClass(/eqt-tag-bar__btn--include/)
  }
})

test('頁面上的文字選取蓋住 tag 列時，從分隔線開始刷選照樣刷得到 tag', async ({ page }) => {
  await injectUserscript(page)

  const separator = (await page.locator('.eqt-tag-bar__line--separator').first().boundingBox())!
  const target = page
    .locator('.eqt-tag-bar__line-wrap:has(.eqt-tag-bar__line--separator) + .eqt-tag-bar__line-wrap .eqt-tag-bar__btn')
    .first()
  const t = (await target.boundingBox())!
  await expect(target).toHaveClass(/eqt-tag-bar__btn--off/)

  await page.evaluate(() => getSelection()!.selectAllChildren(document.body))
  await page.mouse.move(separator.x + separator.width - 10, separator.y + separator.height / 2)
  await page.mouse.down()
  await page.mouse.move(t.x + t.width / 2, separator.y + separator.height / 2, { steps: 10 })
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 5 })
  await page.mouse.up()

  await expect(target).toHaveClass(/eqt-tag-bar__btn--include/)
})

// === Tier 1 / ⑥：左右兩欄的寬度 ===
test('__lines 寬度 = bar 寬 − 2 × line-controls 寬', async ({ page }) => {
  await injectUserscript(page)

  await expect(page.locator('.eqt-tag-bar')).toBeVisible()

  const barBox = await page.locator('.eqt-tag-bar').boundingBox()
  const linesBox = await page.locator('.eqt-tag-bar__lines').boundingBox()
  const controlsBox = await page.locator('.eqt-tag-bar__line-controls').first().boundingBox()
  expect(barBox && linesBox && controlsBox).toBeTruthy()

  // lines = bar - 2 × controls（容忍 2px sub-pixel）
  const expected = barBox!.width - 2 * controlsBox!.width
  expect(Math.abs(linesBox!.width - expected)).toBeLessThanOrEqual(2)

  // row item 本身要擴回 bar 全寬，游標停在把手上拖行時才算在行裡；
  // 中央 line 仍跟 __lines 對齊，左右 controls 則各住一個等寬欄位。
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()
  const rowBox = await page.locator('.eqt-tag-bar__line-wrap').first().boundingBox()
  const lineBox = await page.locator('.eqt-tag-bar__line').first().boundingBox()
  const actionsBox = await page.locator('.eqt-tag-bar__line-actions').first().boundingBox()
  expect(rowBox && lineBox && actionsBox).toBeTruthy()
  expect(Math.abs(rowBox!.x - barBox!.x)).toBeLessThanOrEqual(2)
  expect(Math.abs(rowBox!.width - barBox!.width)).toBeLessThanOrEqual(2)
  expect(Math.abs(lineBox!.x - linesBox!.x)).toBeLessThanOrEqual(2)
  expect(Math.abs(lineBox!.width - linesBox!.width)).toBeLessThanOrEqual(2)
  expect(Math.abs(actionsBox!.width - controlsBox!.width)).toBeLessThanOrEqual(2)
})

test('普通 tag 行可從行操作設定左中右排版', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const row = page.locator('.eqt-tag-bar__line-wrap').filter({ has: page.locator('.eqt-tag-bar__btn') }).first()
  await row.locator('.eqt-tag-bar__line-actions').click()
  await page.locator('.eqt-context-menu__item', { hasText: '排版' }).click()
  await page.locator('.eqt-line-sep__option', { hasText: '置中' }).click()

  await expect(row.locator('.eqt-tag-bar__line')).toHaveClass(/eqt-tag-bar__line--buttons-align-center/)

  await page.getByRole('button', { name: '重置' }).click()
  await expect(row.locator('.eqt-tag-bar__line')).toHaveClass(/eqt-tag-bar__line--buttons-align-left/)
})

test('行操作可在原行下方建立完整副本', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const rows = page.locator('.eqt-tag-bar__line-wrap')
  const countBefore = await rows.count()
  const source = rows.filter({ has: page.getByRole('button', { name: '中文', exact: true }) }).first()
  const sourceIndex = await source.evaluate((row) => Array.from(row.parentElement!.children).indexOf(row))

  await source.locator('.eqt-tag-bar__line-actions').click()
  await page.getByRole('button', { name: '建立副本', exact: true }).click()

  await expect(rows).toHaveCount(countBefore + 1)
  await expect(rows.nth(sourceIndex + 1).getByRole('button', { name: '中文', exact: true })).toBeVisible()
})

test('行操作以 click toggle，並可從二級頁直接切換目標 row', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const actions = page.locator('.eqt-tag-bar__line-actions')
  const menu = page.locator('.eqt-context-menu')
  await actions.first().hover()
  await expect(menu).toBeHidden()

  await actions.first().click()
  await expect(menu).toBeVisible()
  await expect(actions.first()).toHaveAttribute('aria-expanded', 'true')
  await page.locator('.eqt-context-menu__item', { hasText: '排版' }).click()
  await expect(page.getByRole('button', { name: '返回' })).toBeFocused()

  await actions.nth(1).click()
  await expect(menu).toBeVisible()
  await expect(actions.first()).toHaveAttribute('aria-expanded', 'false')
  await expect(actions.nth(1)).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('button', { name: '返回' })).toHaveCount(0)

  await actions.nth(1).click()
  await expect(menu).toBeHidden()
  await expect(actions.nth(1)).toHaveAttribute('aria-expanded', 'false')
})

test('行操作支援鍵盤開啟、drill-in 與 Escape 返回 trigger', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const trigger = page.locator('.eqt-tag-bar__line-actions').first()
  await trigger.focus()
  await page.keyboard.press('Enter')
  const duplicate = page.getByRole('button', { name: '建立副本', exact: true })
  const layout = page.locator('.eqt-context-menu__item', { hasText: '排版' })
  await expect(duplicate).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(layout).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '返回' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('.eqt-context-menu')).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('編輯模式的 tag context menu 支援相鄰副本、顏色與刪除', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const row = page.locator('.eqt-tag-bar__line-wrap').filter({ has: page.getByRole('button', { name: '中文', exact: true }) })
  const rowButtons = row.locator('.eqt-tag-bar__btn')
  const countBefore = await rowButtons.count()
  const chinese = row.getByRole('button', { name: '中文', exact: true })
  const english = row.getByRole('button', { name: '英語', exact: true })

  await chinese.click({ button: 'right' })
  const menu = page.locator('.eqt-context-menu')
  await expect(menu).toBeVisible()
  await english.click({ button: 'right' })
  await expect(menu).toBeVisible()
  await expect(english).not.toHaveClass(/eqt-tag-bar__btn--actions-active/)
  await expect(english).not.toBeFocused()
  await menu.getByRole('button', { name: '建立副本' }).click()
  await expect(rowButtons).toHaveCount(countBefore + 1)

  const copies = row.getByRole('button', { name: '英語', exact: true })
  await expect(copies).toHaveCount(2)
  await copies.nth(1).click({ button: 'right' })
  await menu.getByRole('button', { name: '按鈕顏色' }).click()
  await expect(menu.locator('hex-alpha-color-picker').getByRole('slider', { name: 'Alpha' })).toBeVisible()
  const hex = menu.locator('.eqt-color-picker__input').first()
  await hex.fill('#00ff0080')
  await hex.press('Enter')
  await expect(copies.nth(1)).toHaveAttribute('style', /#00ff0080/)

  // 輸入框要能叫出瀏覽器選單來貼上，選單其他地方不要
  const allowsNativeMenu = (el: Element) => el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  expect(await hex.evaluate(allowsNativeMenu)).toBe(true)
  expect(await menu.evaluate(allowsNativeMenu)).toBe(false)

  await page.keyboard.press('Escape')
  await copies.nth(1).click({ button: 'right' })
  await menu.getByRole('button', { name: '刪除' }).click()
  await expect(rowButtons).toHaveCount(countBefore)
})

test('編輯模式的 URL button 共用 context menu', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const row = page.locator('.eqt-tag-bar__line-wrap').filter({ has: page.getByRole('button', { name: '教學', exact: true }) })
  const rowButtons = row.locator('.eqt-tag-bar__btn')
  const countBefore = await rowButtons.count()
  const howTo = row.getByRole('button', { name: '教學', exact: true })

  await howTo.click({ button: 'right' })
  const menu = page.locator('.eqt-context-menu')
  await expect(menu).toBeVisible()
  await expect(howTo).not.toHaveClass(/eqt-tag-bar__btn--actions-active/)
  await expect(howTo).not.toBeFocused()
  await menu.getByRole('button', { name: '建立副本' }).click()
  await expect(rowButtons).toHaveCount(countBefore + 1)
  const copies = row.getByRole('button', { name: '教學', exact: true })
  await expect(copies).toHaveCount(2)

  await copies.nth(1).click({ button: 'right' })
  await menu.getByRole('button', { name: '按鈕顏色' }).click()
  const hex = menu.locator('.eqt-color-picker__input').first()
  await hex.fill('#00ff00')
  await hex.press('Enter')
  await expect(copies.nth(1)).toHaveAttribute('style', /#00ff00ff/)

  await page.keyboard.press('Escape')
  await copies.nth(1).click({ button: 'right' })
  await menu.getByRole('button', { name: '刪除' }).click()
  await expect(rowButtons).toHaveCount(countBefore)
})

test('編輯模式會阻止 tag 與背景冒出瀏覽器原生 context menu', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const dispatchContextMenu = (el: Element) => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
    el.dispatchEvent(event)
    return event.defaultPrevented
  }
  await expect.poll(() => page.locator('.eqt-tag-bar').evaluate(dispatchContextMenu)).toBe(true)
  const tagBarLines = page.locator('.eqt-tag-bar__line')
  await expect.poll(() => tagBarLines.getByRole('button', { name: '中文', exact: true }).evaluate(dispatchContextMenu)).toBe(true)
  await expect.poll(() => tagBarLines.getByRole('button', { name: '教學', exact: true }).evaluate(dispatchContextMenu)).toBe(true)
})

test('tag 可從 context menu 移動到另一個 Profile 的最後普通行', async ({ page }) => {
  await injectUserscript(page)

  await page.locator('.eqt-tag-bar__profile-nav--next').click()
  await page.locator('.eqt-tag-bar__profile-split-name').click()
  const profileInput = page.locator('.eqt-tag-bar__profile-input')
  await profileInput.fill('Target')
  await profileInput.press('Enter')
  await page.locator('.eqt-tag-bar__profile-nav--prev').click()

  await page.locator('.eqt-tag-bar__ctrl--toggle').click()
  const chinese = page.locator('.eqt-tag-bar__line').getByRole('button', { name: '中文', exact: true })
  await chinese.click({ button: 'right' })
  const menu = page.locator('.eqt-context-menu')
  await menu.getByRole('button', { name: '移動到 Profile' }).click()
  await menu.getByRole('button', { name: 'Target', exact: true }).click()
  await expect(chinese).toHaveCount(0)

  await page.locator('.eqt-tag-bar__profile-nav--next').click()
  await expect(page.locator('.eqt-tag-bar__line').getByRole('button', { name: '中文', exact: true })).toBeVisible()
})

test('全域普通行對齊套用到未覆寫的行', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl', { hasText: '設定' }).click()
  await page.locator('.eqt-settings__tab', { hasText: '快捷標籤' }).click()

  await page.getByRole('group', { name: '普通行' }).getByRole('button', { name: '置中' }).click()
  await page.getByRole('group', { name: '分隔線' }).getByRole('button', { name: '靠右' }).click()
  await page.locator('.eqt-settings__close-btn').click()

  const lines = page.locator('.eqt-tag-bar__line--buttons-align-center')
  await expect(lines.first()).toBeVisible()
  await expect(lines).toHaveCount(4)
  await expect(page.locator('.eqt-tag-bar__line--separator-align-right')).toHaveCount(2)
})

// === Tier 1.5 / 新行為：「直接從 URL 進到帶 f_search 的頁面」mount initial 視同 submit ===
// 使用者點某個 EH tag link 直接跳到 ?f_search=foo、不需 off 也不需點搜尋按鈕。
// loadHistory 完那刻 recordSubmit 把當前 A 推進 H。回主頁（reload 但 f_search 變空）
// 後 visibleHistory 應該顯示 foo——舊行為（I2 + reclaim）會把 foo 從 H 排除 ⇒ 看不到
test('mount 初始已有 f_search、未 off、回主頁後 visible history 仍顯示該 term', async ({ page }) => {
  // artist:e2einitial 不在 default profile button 牆，visibleHistory 不會被
  // buttonIdentities 過濾掉
  await injectUserscript(page, 'artist:e2einitial')

  // chip 出現 + 是 Include 態（mount initial path）
  const chip = page.locator('.eqt-search-panel__button').filter({ hasText: 'e2einitial' }).first()
  await expect(chip).toBeVisible()
  await expect(chip).toHaveClass(/eqt-search-panel__button--include/)

  // loadHistory async → recordSubmit → schedulePersist 100ms debounce
  // storage 內出現 term 才代表新 push H 路徑跑了
  await page.waitForFunction(() => {
    const raw = localStorage.getItem('eqt-test:eqt-search-history')
    if (!raw) return false
    const parsed = JSON.parse(raw)
    return typeof parsed === 'string' && parsed.includes('artist:e2einitial')
  })

  // 「回主頁」= 新 page load、#f_search 預設空。reload 同 URL 是用同 path 再 mount，
  // 不會帶過去頁的 f_search value（fixture HTML 內 #f_search.value=""）
  await page.reload()
  await reinjectUserscript(page)

  await expect(page.locator('.eqt-tag-bar')).toBeVisible()
  await expect(page.locator('#f_search')).toHaveValue('')

  // sessionTerms 空 ⇒ visibleHistory 投影出 e2einitial 為 ghost chip
  await expect(page.locator('.eqt-search-panel__label', { hasText: '歷史' })).toBeVisible()
  await expect(
    page.locator('.eqt-search-panel').getByRole('button', { name: '繪師:e2einitial', exact: true }),
  ).toBeVisible()
})

// === Tier 1.5 / 新行為：逐字 typing 不污染 history（trade-off 守門）===
// 新 model 把 H push 觸發點收成「mount initial + submit + dismiss」三條，
// syncFromSearch 不再順便 push。pressSequentially delay 5ms + Vue watcher batched
// 在 microtask 內 ⇒ syncFromSearch 可能直接 sync 最終態、中間態根本沒進過
// sessionTerms。分段 fill + await chip 文字同步是「中間態確實存在過」的證據；
// 每段檢查 storage 仍是 null 才能證明「entry 從 sessionTerms 被 syncFromSearch
// 丟掉時沒被誤 push 進 H」這條 trade-off 真的守住
test('逐字 typing 完整 token 不污染 history（中間態 a:e2t / a:e2te 不進 H）', async ({ page }) => {
  await injectUserscript(page)

  const input = page.locator('#f_search')
  const firstChip = page.locator('.eqt-search-panel__button').first()
  const storageState = () =>
    page.evaluate(() => localStorage.getItem('eqt-test:eqt-search-history'))

  // 中間態 a:e2t → syncFromSearch 出 entry [a:e2t, active]
  await input.fill('a:e2t')
  await expect(firstChip).toContainText('e2t')
  expect(await storageState()).toBeNull()  // syncFromSearch 不該誤 push

  // 中間態 a:e2te → 前 entry 不在 T 被丟、新 entry [a:e2te] append
  // 若 syncFromSearch 在「丟舊 entry」路徑上誤 push H，這裡會看到 a:e2t 進 storage
  await input.fill('a:e2te')
  await expect(firstChip).toContainText('e2te')
  expect(await storageState()).toBeNull()

  // 中間態 a:e2tes
  await input.fill('a:e2tes')
  await expect(firstChip).toContainText('e2tes')
  expect(await storageState()).toBeNull()

  // 完整 token a:e2test
  await input.fill('a:e2test')
  await expect(firstChip).toContainText('e2test')
  expect(await storageState()).toBeNull()

  // 再 append 第二個 token，中間態 a:e2test a:e2b
  await input.fill('a:e2test a:e2b')
  const artistRow = page.locator('.eqt-search-panel__row').filter({
    has: page.locator('.eqt-search-panel__label', { hasText: '繪師' }),
  })
  const chips = artistRow.getByRole('button')
  await expect(chips).toHaveCount(2)
  await expect(artistRow.getByRole('button', { name: 'e2b', exact: true })).toBeVisible()
  expect(await storageState()).toBeNull()

  // 完整態 a:e2test a:e2bar
  await input.fill('a:e2test a:e2bar')
  await expect(artistRow.getByRole('button', { name: 'e2bar', exact: true })).toBeVisible()
  expect(await storageState()).toBeNull()

  // 等過 schedulePersist debounce 視窗（100ms）確認真的沒人觸發 persist
  // ——只是補強，syncFromSearch 內 mutated=false 不會排 persist，這條 wait
  // 是 belt-and-suspenders
  await page.waitForTimeout(200)
  expect(await storageState()).toBeNull()

  // 歷史 row 不顯示（historyDisplays.length === 0）
  await expect(page.locator('.eqt-search-panel__label', { hasText: '歷史' })).not.toBeVisible()
})

// === Tier 1.5 / fix #1：mount async gap 期間 typing 中間態不進 H ===
// loadHistory 是 onMounted 觸發的 async path，await cacheGet 期間 watch 可能 fire
// 把 sessionTerms 同步成 typing 中間態。修法：setup top-level snapshot initialSubmittedIds，
// loadHistory 完後 recordSubmit(initialSubmittedIds) 限制只 push「mount 那一刻已存在」
// 的 id 子集。修前：mid-type term 會混進 H；修後：只有 initial term 進 H
test('mount 後立刻 typing 中間態不被 mount-initial recordSubmit 推進 H', async ({ page }) => {
  await injectUserscript(page, 'artist:e2init')
  // 立刻在 cacheGet 解析的 microtask gap 內改 #f_search
  // （不 await chip render，搶在 loadHistory recordSubmit 之前換 sessionTerms）
  await page.locator('#f_search').fill('artist:e2mid')

  // 等 chip 同步到 mid + storage 完成寫入（mount-initial recordSubmit 跑完）
  await expect(page.locator('.eqt-search-panel').getByRole('button', { name: 'e2mid', exact: true })).toBeVisible()
  await page.waitForFunction(() => localStorage.getItem('eqt-test:eqt-search-history') !== null)
  await page.waitForTimeout(150)  // 跨過 schedulePersist debounce 窗

  // storage 只該有 initial 那組 id（artist:e2init）；mid-type 'artist:e2mid'
  // 即使曾出現於 sessionTerms（async gap 後），recordSubmit 也被 initialSubmittedIds
  // 鎖住、不會 push
  //
  // GM mock 內 setValue 自己會 JSON.stringify、useSessionTerms 也 JSON.stringify
  // ⇒ localStorage 內是 double-stringified，要 parse 兩層才到 array
  const raw = await page.evaluate(() => localStorage.getItem('eqt-test:eqt-search-history'))
  expect(raw).not.toBeNull()
  const parsed = JSON.parse(raw!)
  const items: string[] = Array.isArray(parsed) ? parsed : JSON.parse(parsed)
  expect(items).toContain('artist:e2init')
  expect(items.some((p) => p.includes('e2mid'))).toBe(false)
})

// === Tier 1.5 / fix #2：clearHistory 後 backspace 掉 active token 不會冒出 ghost ===
// 舊版 clearHistory 保留 sessionTerms 對應條目（包括 A），導致使用者「我剛清歷史」
// 之後 backspace 掉 active token、那個 term 從 H 浮上 visible 變 ghost chip——
// 體感像「清掉怎麼又出來」。修法：clearHistory 改回只保留 O 對應條目
test('清歷史後 backspace 掉 active token 不會浮出 ghost chip', async ({ page }) => {
  await injectUserscript(page, 'artist:e2clr')
  await expect(page.locator('.eqt-search-panel').getByRole('button', { name: 'e2clr', exact: true })).toBeVisible()

  // 等 mount initial recordSubmit + persist 完成
  await page.waitForFunction(() => {
    const raw = localStorage.getItem('eqt-test:eqt-search-history')
    return raw !== null && raw.includes('artist:e2clr')
  })

  // 點清歷史
  await page.getByTestId('clear-history').click()
  await page.waitForTimeout(150)

  // backspace 掉 active token
  await page.locator('#f_search').fill('')
  await expect(page.locator('#f_search')).toHaveValue('')

  // ghost chip 不該出現——舊版會冒出 artist:e2clr，新版 clearHistory 已把它清掉
  await expect(
    page.locator('.eqt-search-panel').getByRole('button', { name: '繪師:e2clr', exact: true }),
  ).not.toBeVisible()
  await expect(page.locator('.eqt-search-panel__label', { hasText: '歷史' })).not.toBeVisible()
})

// === Tier 1.5 / fix #3：submit 路徑 sync flush GM storage，不等 100ms debounce ===
// 修前 onSearchClick 走 schedulePersist 100ms 後才 cacheSet，form.submit() 同步
// navigate ⇒ unload 跟 cacheSet 競賽。修後 onSearchClick async + await
// recordSubmitAndFlush 確保 navigate 前 cacheSet 已 resolve。
// 這條 e2e mock form.submit 為 no-op 避開 navigation（mockEh 不接帶 query 的 URL），
// 驗 click 後不等 debounce、storage 立刻有值
test('search submit 後 history 同步寫入 GM storage（不等 debounce）', async ({ page }) => {
  await injectUserscript(page)
  // mock form.submit 為 no-op，避免帶 query 的 URL 觸發 mockEh abort
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>('#f_search')?.form
    if (form) form.submit = () => {}
  })

  await page.locator('#f_search').fill('artist:e2nav')
  await expect(page.locator('.eqt-search-panel').getByRole('button', { name: 'e2nav', exact: true })).toBeVisible()

  // 點 submit；onSearchClick 是 async，await recordSubmitAndFlush 確保 cacheSet 已 resolve
  await page.getByTestId('search-submit').click()
  // 不 wait 100ms debounce 視窗，立刻查——修前 schedulePersist 還沒 fire、storage 空
  const raw = await page.evaluate(() => localStorage.getItem('eqt-test:eqt-search-history'))
  expect(raw).not.toBeNull()
  expect(raw!).toContain('artist:e2nav')
})

// === Tier 1.5：兩個 active chip、把第一顆切 Off、位置不變 ===
// SearchPanel chip 順序由 sessionTerms 推導；markEntriesOff 應該只把 entry.active
// 設 false 不動 array 位置。若 refactor 不小心改成 splice + push at end、第一顆 Off
// 後會跑到末尾，這條測試會 catch 到
test('chip 切 Off 後在原位殘留、不跑到末尾', async ({ page }) => {
  await injectUserscript(page)

  // artist namespace 不在 default profile button 牆，兩顆 chip 都會留在
  // SearchPanel artist row。順序：先 alpha 後 beta
  await page.locator('#f_search').fill('artist:alpha artist:beta')

  const panel = page.locator('.eqt-search-panel')
  const alphaChip = panel.getByRole('button', { name: 'alpha', exact: true })
  const betaChip = panel.getByRole('button', { name: 'beta', exact: true })
  await expect(alphaChip).toHaveClass(/eqt-search-panel__button--include/)
  await expect(betaChip).toHaveClass(/eqt-search-panel__button--include/)

  // 紀錄初始位置：alpha 在 beta 左邊
  const alphaX0 = (await alphaChip.boundingBox())!.x
  const betaX0 = (await betaChip.boundingBox())!.x
  expect(alphaX0).toBeLessThan(betaX0)

  // 左鍵把 alpha 關回 Off
  await alphaChip.click()
  await expect(alphaChip).toHaveClass(/eqt-search-panel__button--off/)
  await expect(page.locator('#f_search')).toHaveValue(/artist:beta/)
  await expect(page.locator('#f_search')).not.toHaveValue(/artist:alpha/)

  // 位置不變：alpha 還在原 x、還在 beta 左邊
  const alphaX1 = (await alphaChip.boundingBox())!.x
  const betaX1 = (await betaChip.boundingBox())!.x
  expect(Math.abs(alphaX1 - alphaX0)).toBeLessThanOrEqual(1)
  expect(alphaX1).toBeLessThan(betaX1)
})

// 選單錨定在 trigger 元素上，所以捲動時該跟著頁面內容走，而不是黏在畫面上。
// 量的是「選單與 trigger 的相對距離」——這個差值不受捲動影響才算真的錨住了。
// mouse.wheel 有慣性，捲動可能還在進行中就被量到；量測分兩次讀 boundingBox，
// 中間頁面若還在動就會差出誤差、讓斷言間歇性失敗。改成直接捲到定值並等它停穩
async function scrollToStable(page: import('@playwright/test').Page, top: number) {
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(top)
}

async function menuOffsetFromTrigger(page: import('@playwright/test').Page, triggerSelector: string) {
  const trigger = (await page.locator(triggerSelector).first().boundingBox())!
  const menu = (await page.locator('.eqt-context-menu').boundingBox())!
  return { dx: menu.x - trigger.x, dy: menu.y - trigger.y }
}

// 捲動量照 trigger 的位置算，讓它停在視窗頂端附近而不是捲出去：trigger 一出視窗，
// floating-ui 的 shift 就會把選單夾回視窗內，量到的是夾住的位置，不是錨點有沒有跟上
async function scrollTriggerNearTop(page: import('@playwright/test').Page, triggerSelector: string) {
  const trigger = (await page.locator(triggerSelector).first().boundingBox())!
  const top = Math.floor(trigger.y) - 40
  expect(top).toBeGreaterThan(0)
  await scrollToStable(page, top)
}

test('捲動時行操作選單跟著 trigger 走，不黏在畫面上', async ({ page }) => {
  await injectUserscript(page)
  await page.evaluate(() => {
    const filler = document.createElement('div')
    filler.style.height = '2000px'
    document.body.append(filler)
  })
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()
  await page.locator('.eqt-tag-bar__line-actions').first().click()
  await expect(page.locator('.eqt-context-menu')).toBeVisible()

  const before = await menuOffsetFromTrigger(page, '.eqt-tag-bar__line-actions')
  await scrollTriggerNearTop(page, '.eqt-tag-bar__line-actions')
  const after = await menuOffsetFromTrigger(page, '.eqt-tag-bar__line-actions')

  expect(Math.abs(after.dy - before.dy)).toBeLessThanOrEqual(1)
  expect(Math.abs(after.dx - before.dx)).toBeLessThanOrEqual(1)
})

// 右鍵選單走的是「游標偏移 + contextElement」那條路，跟行操作的實體錨點
// 不同分支，所以兩邊都要量
test('捲動時 tag 右鍵選單跟著 trigger 走，不黏在畫面上', async ({ page }) => {
  await injectUserscript(page)
  await page.evaluate(() => {
    const filler = document.createElement('div')
    filler.style.height = '2000px'
    document.body.append(filler)
  })
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()
  await page.locator('.eqt-tag-bar__btn').first().click({ button: 'right' })
  await expect(page.locator('.eqt-context-menu')).toBeVisible()

  const before = await menuOffsetFromTrigger(page, '.eqt-tag-bar__btn')
  await scrollTriggerNearTop(page, '.eqt-tag-bar__btn')
  const after = await menuOffsetFromTrigger(page, '.eqt-tag-bar__btn')

  expect(Math.abs(after.dy - before.dy)).toBeLessThanOrEqual(1)
  expect(Math.abs(after.dx - before.dx)).toBeLessThanOrEqual(1)
})

// 工具箱是 pull: 'clone' 的來源，拖出去之後自己不能少東西。
// 拖曳走 mouse 事件而非 HTML5 DnD，所以用 mouse.move 逐步移動驅動；steps 太少不會越過
// 拖曳判定門檻。放開前停一下：判定可能是計時器輪詢，游標到位不代表殘影已經換位
async function dragTo(page: Page, from: string, to: string) {
  const src = (await page.locator(from).boundingBox())!
  const dst = (await page.locator(to).boundingBox())!
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2)
  await page.mouse.down()
  await page.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2, { steps: 20 })
  await page.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2 + 4, { steps: 5 })
  await page.waitForTimeout(300)
  await page.mouse.up()
}

function lineLabels(page: Page): Promise<string[][]> {
  return page.locator('.eqt-tag-bar__line-wrap').evaluateAll(wraps => wraps.map(w =>
    [...w.querySelectorAll('.eqt-tag-bar__btn')].map(b => b.textContent?.trim() ?? '')))
}

// 2026-05 手寫 SortableJS 版就是在跨行時把同一顆按鈕畫成兩份：搬完要兩邊各自增減一顆，
// 而且那顆只能出現一次
test('編輯模式把按鈕拖到另一行，只搬過去不會複製', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const before = await lineLabels(page)
  const moved = before[1][0]
  await dragTo(page, '.eqt-tag-bar__line-wrap >> nth=1 >> .eqt-tag-bar__btn >> nth=0', '.eqt-tag-bar__line-wrap >> nth=2 >> .eqt-tag-bar__btn >> nth=1')

  await expect.poll(async () => (await lineLabels(page))[2]).toContain(moved)
  const after = await lineLabels(page)
  expect(after[1]).toHaveLength(before[1].length - 1)
  expect(after[2]).toHaveLength(before[2].length + 1)
  expect(after.flat().filter(label => label === moved)).toHaveLength(1)
  expect(after.flat().sort()).toEqual(before.flat().sort())
})

test('編輯模式在同一行內拖曳按鈕會改變順序', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const before = await lineLabels(page)
  await dragTo(page, '.eqt-tag-bar__line-wrap >> nth=2 >> .eqt-tag-bar__btn >> nth=0', '.eqt-tag-bar__line-wrap >> nth=2 >> .eqt-tag-bar__btn >> nth=2')

  await expect.poll(async () => (await lineLabels(page))[2][0]).not.toBe(before[2][0])
  const after = await lineLabels(page)
  expect([...after[2]].sort()).toEqual([...before[2]].sort())
  expect(after.flat().sort()).toEqual(before.flat().sort())
})

// 跟 vuedraggable 一樣：離開所有能放的地方時，讓出的空位停在最後經過的那一行，原位不會冒出來；
// 在那裡放開才整個取消。行左邊的把手欄不屬於任何一行的按鈕區
test('拖出所有能放的地方時空位留在原處，放開就整個取消', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()
  const before = await lineLabels(page)

  const src = (await page.locator('.eqt-tag-bar__line-wrap >> nth=1 >> .eqt-tag-bar__btn >> nth=0').boundingBox())!
  const dst = (await page.locator('.eqt-tag-bar__line-wrap >> nth=2 >> .eqt-tag-bar__btn >> nth=1').boundingBox())!
  const outside = (await page.locator('.eqt-tag-bar__line-wrap >> nth=2 >> .eqt-tag-bar__handle').boundingBox())!
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2)
  await page.mouse.down()
  await page.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2, { steps: 20 })
  await page.waitForTimeout(200)
  await page.mouse.move(outside.x + outside.width / 2, outside.y + outside.height / 2, { steps: 10 })
  await page.waitForTimeout(200)

  // 拖曳中的按鈕數（殘影也算一顆）：第 1 行少一顆、第 2 行多一顆，沒有回到第 1 行
  const during = await lineLabels(page)
  expect(during[1]).toHaveLength(before[1].length - 1)
  expect(during[2]).toHaveLength(before[2].length + 1)

  await page.mouse.up()
  await expect.poll(() => lineLabels(page)).toEqual(before)
})

// 在外面停住就是要取消：預覽回到原位，畫面跟放開後的結果一致
test('拖到外面停一下，預覽回到原位，放開也是原樣', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()
  const before = await lineLabels(page)

  const src = (await page.locator('.eqt-tag-bar__line-wrap >> nth=1 >> .eqt-tag-bar__btn >> nth=0').boundingBox())!
  const dst = (await page.locator('.eqt-tag-bar__line-wrap >> nth=2 >> .eqt-tag-bar__btn >> nth=1').boundingBox())!
  const outside = (await page.locator('.eqt-tag-bar__line-wrap >> nth=2 >> .eqt-tag-bar__handle').boundingBox())!
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2)
  await page.mouse.down()
  await page.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2, { steps: 20 })
  await page.waitForTimeout(200)
  await page.mouse.move(outside.x + outside.width / 2, outside.y + outside.height / 2, { steps: 10 })
  await page.waitForTimeout(1300)

  expect((await lineLabels(page)).map(line => line.length)).toEqual(before.map(line => line.length))

  await page.mouse.up()
  await expect.poll(() => lineLabels(page)).toEqual(before)
})

test('拖行的把手可以把整行往上搬', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const signature = (labels: string[][]) => labels.map(l => l.join('|'))
  const before = signature(await lineLabels(page))
  const moved = before[3]
  await dragTo(page, '.eqt-tag-bar__line-wrap >> nth=3 >> .eqt-tag-bar__handle', '.eqt-tag-bar__line-wrap >> nth=1 >> .eqt-tag-bar__handle')

  await expect.poll(async () => signature(await lineLabels(page)).indexOf(moved)).toBeLessThan(3)
  const after = signature(await lineLabels(page))
  expect([...after].sort()).toEqual([...before].sort())
})

// 「目前」徽章跟的是 activeProfileIdx，排序時要跟著原本那一組移動，不能留在原本的位置上
test('設定裡拖曳標籤組排序，目前使用中的那組跟著移動', async ({ page }) => {
  await page.addInitScript(() => {
    const profile = (name: string) => ({ name, lines: [{ kind: 'buttons', buttons: [] }] })
    // GM shim 會再 JSON.parse 一層，而 store 存進去的本身就是 JSON 字串
    const data = JSON.stringify({ active: 0, profiles: ['A', 'B', 'C'].map(profile) })
    localStorage.setItem('eqt-test:eqt_profiles', JSON.stringify(data))
  })
  await injectUserscript(page)
  await page.evaluate(() => {
    const commands: Map<number, { onClick: () => void }> = Reflect.get(window, '__eqtMenuCommands')
    ;[...commands.values()][0].onClick()
  })

  const items = page.locator('.eqt-settings__profiles .eqt-settings__ns-list >> nth=0 >> .eqt-settings__ns-item')
  const names = () => items.locator('.eqt-settings__item-name').evaluateAll(els => els.map(el => el.firstChild?.textContent?.trim()))
  await expect.poll(names).toEqual(['A', 'B', 'C'])

  await dragTo(page, '.eqt-settings__profiles .eqt-settings__ns-item >> nth=2', '.eqt-settings__profiles .eqt-settings__ns-item >> nth=0')

  await expect.poll(names).toEqual(['C', 'A', 'B'])
  await expect(items.nth(1).locator('.eqt-settings__active-badge')).toBeVisible()
})

test('從工具箱拖出一行，行數增加而工具箱不變', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const rows = page.locator('.eqt-tag-bar__line-wrap')
  const tools = page.locator('.eqt-tag-bar__line-add .eqt-tag-bar__tool')
  const before = await rows.count()
  await expect(tools).toHaveCount(2)

  await dragTo(page, '.eqt-tag-bar__line-add .eqt-tag-bar__tool >> nth=0', '.eqt-tag-bar__line-rows')

  await expect(rows).toHaveCount(before + 1)
  await expect(tools).toHaveCount(2)
})

test('從工具箱拖出彈簧，落進行內成為 spacer', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const spacers = page.locator('.eqt-tag-bar__spacer')
  const tools = page.locator('.eqt-tag-bar__item-add .eqt-tag-bar__tool')
  const before = await spacers.count()
  await expect(tools).toHaveCount(2)

  // 第 0 行是分隔線，落點照游標判定，要放進按鈕行才收得下 spacer
  await dragTo(page, '.eqt-tag-bar__item-add .eqt-tag-bar__tool >> nth=0', '.eqt-tag-bar__line-wrap >> nth=1 >> .eqt-tag-bar__line')

  await expect(spacers).toHaveCount(before + 1)
  await expect(tools).toHaveCount(2)
})

// 搜尋 chip 跟按鈕是兩種資料：落點那一行在拖曳中就得畫成按鈕，畫壞會把整行按鈕一起吞掉
test('把搜尋欄的 chip 拖進標籤列，成為新按鈕而原本的按鈕都在', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__line-wrap >> nth=1 >> .eqt-tag-bar__btn >> nth=0').click()
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const chip = page.locator('.eqt-search-panel__button[data-term]').first()
  await expect(chip).toBeVisible()
  const label = (await chip.textContent())!.trim()
  const before = await lineLabels(page)
  const chipsBefore = await page.locator('.eqt-search-panel__button[data-term]').count()
  await dragTo(page, '.eqt-search-panel__button[data-term] >> nth=0', '.eqt-tag-bar__line-wrap >> nth=2 >> .eqt-tag-bar__btn >> nth=0')

  await expect.poll(async () => (await lineLabels(page))[2]).toHaveLength(before[2].length + 1)
  const after = await lineLabels(page)
  expect([...after[2]].sort()).toEqual([...before[2], label].sort())
  await expect(page.locator('.eqt-search-panel__button[data-term]')).toHaveCount(chipsBefore)
})

// 歷史 chip 拖出是搬移：落進標籤列之後歷史裡就不再留著它
test('把歷史 chip 拖進標籤列，按鈕多一顆而歷史少一顆', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('#f_search').fill('artist:e2ea artist:e2eb')
  await page.locator('.eqt-search-panel__button').filter({ hasText: 'e2eb' }).first().waitFor()
  await page.getByTestId('clear-search').click()
  await page.waitForFunction(() => (localStorage.getItem('eqt-test:eqt-search-history') ?? '').includes('e2eb'))
  await page.reload()
  await reinjectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()

  const chips = page.locator('.eqt-search-panel [data-history]:visible')
  await expect(chips).toHaveCount(2)
  const moved = (await chips.first().getAttribute('data-history'))!
  const before = await lineLabels(page)
  await dragTo(page, `.eqt-search-panel [data-history="${moved}"]:visible`, '.eqt-tag-bar__line-wrap >> nth=2 >> .eqt-tag-bar__btn >> nth=0')

  await expect.poll(async () => (await lineLabels(page))[2]).toHaveLength(before[2].length + 1)
  await expect(chips).toHaveCount(1)
  await expect(page.locator(`.eqt-search-panel [data-history="${moved}"]:visible`)).toHaveCount(0)
})

// builder 只要網址仍可解析就不重建，所以外部改動必須主動同步進去，
// 否則接下來碰任一控制項都會把改動前的狀態寫回網址欄
test('在網址欄貼上另一組搜尋條件後，動 builder 不會蓋掉貼上的內容', async ({ page }) => {
  await injectUserscript(page)
  await page.locator('.eqt-tag-bar__ctrl--toggle').click()
  await page.locator('.eqt-tag-bar__ctrl-split-btn').nth(1).click()

  const urlInput = page.locator('.eqt-popup__input').first()
  await urlInput.fill('https://e-hentai.org/?f_search=alpha')
  await expect(page.locator('.eqt-url-builder')).toBeVisible()

  // 換成完全不同的一組條件
  await urlInput.fill('https://e-hentai.org/?f_search=bravo')

  // 碰一個跟關鍵字無關的控制項：關鍵字必須還是 bravo
  await page.locator('.eqt-url-builder__cat').first().click()
  await expect(urlInput).toHaveValue(/f_search=bravo/)
  await expect(urlInput).not.toHaveValue(/alpha/)
})
