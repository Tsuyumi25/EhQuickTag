import { test, expect, type Page } from '@playwright/test'
import { injectUserscript } from './helpers'

const suggest = (page: Page) => page.locator('.eqt-search-suggest')
const chip = (page: Page, tag: string) => suggest(page).locator(`[data-tag="${tag}"]`)

test('打字跳出標籤牆：左鍵包含、右鍵排除，可以連著挑；說明按下才換', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  await input.click()
  await input.pressSequentially('l:chinese$ n')
  await expect(suggest(page).locator('[data-tag]')).toHaveCount(2)
  const background = (selector: string) => suggest(page).locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(await background('.eqt-tag-wall__ns--pinned')).toBe(await background('.eqt-tag-wall'))
  const described = suggest(page).locator('.eqt-intro-panel__name-key').last()
  await expect(described).toHaveCount(0)

  await chip(page, 'other:non-h').click()
  await expect(input).toHaveValue('l:chinese$ o:non-h$ ')
  await expect(described).toHaveText('other:non-h')
  await chip(page, 'female:negative-sample').hover()
  await expect(described).toHaveText('other:non-h')
  await chip(page, 'female:negative-sample').click({ button: 'right' })
  await expect(input).toHaveValue('l:chinese$ o:non-h$ -f:negative-sample$ ')
  await expect(described).toHaveText('female:negative-sample')
  await expect(input).toBeFocused()

  await input.press('Escape')
  await expect(suggest(page)).toHaveCount(0)
})

test('前面打了 - 或 ~，每顆鍵做的事還是一樣', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  for (const sign of ['-', '~']) {
    for (const [button, prefix] of [['left', ''], ['right', '-'], ['middle', '~']] as const) {
      await input.fill('')
      await input.pressSequentially(`${sign}yu`)
      await chip(page, 'female:yuri').click({ button })
      await expect(input).toHaveValue(`${prefix}f:yuri$ `)
      await input.press('Escape')
    }
    for (const [key, prefix] of [['Enter', ''], ['Control+Enter', '-']] as const) {
      await input.fill('')
      await input.pressSequentially(`${sign}yu`)
      await expect(chip(page, 'female:yuri')).toBeVisible()
      await input.press('ArrowDown')
      await input.press(key)
      await expect(input).toHaveValue(`${prefix}f:yuri$ `)
      await input.press('Escape')
    }
  }
})

test('按著刷過標籤，刷到的每一顆都會沉下去、也都加進搜尋', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  await input.pressSequentially('n')
  const [first, second] = [chip(page, 'other:non-h'), chip(page, 'female:negative-sample')]
  await first.hover()
  await page.mouse.down()
  await expect(first).toHaveAttribute('data-held', 'true')
  const { x, y, width, height } = (await second.boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 8 })
  await expect(second).toHaveAttribute('data-held', 'true')
  await expect(first).toHaveAttribute('data-held', 'false')
  await page.mouse.up()
  await expect(second).not.toHaveAttribute('data-held')
  await expect(input).toHaveValue('o:non-h$ f:negative-sample$ ')
})

test('按過說明裡的按鈕之後，Esc 一樣收起標籤牆、焦點回到搜尋框', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  await input.click()
  await input.pressSequentially('yu')
  await chip(page, 'female:yuri').click()
  await suggest(page).locator('.eqt-intro-panel__lang-toggle-btn').click()
  await page.keyboard.press('Escape')
  await expect(suggest(page)).toHaveCount(0)
  await expect(input).toBeFocused()
})

test('打字後馬上點標籤，換掉的也是剛打完的整個字', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  await input.click()
  await input.pressSequentially('yu')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  await chip(page, 'female:yuri').evaluate((el) => {
    const field = document.querySelector<HTMLInputElement>('input[name="f_search"]')!
    field.value = 'yuri'
    field.setSelectionRange(4, 4)
    field.dispatchEvent(new InputEvent('input', { bubbles: true }))
    const { x, y, width, height } = el.getBoundingClientRect()
    const at = { bubbles: true, cancelable: true, button: 0, clientX: x + width / 2, clientY: y + height / 2 }
    for (const type of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(type, at))
  })
  await expect(input).toHaveValue('f:yuri$ ')
})

test('打字後馬上按 ↓ 與 Enter，換掉的是剛打完的整個字', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  await input.click()
  await input.pressSequentially('yu')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  // 同一個 tick 裡做完，查詢的等待時間一定還沒到
  await input.evaluate((el: HTMLInputElement) => {
    el.value = 'yur'
    el.setSelectionRange(3, 3)
    el.dispatchEvent(new InputEvent('input', { bubbles: true }))
    for (const key of ['ArrowDown', 'Enter']) el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
  await expect(input).toHaveValue('f:yuri$ ')
})

test('只是打開列表頁不向 EH 抓 My Tags，跳出標籤牆才抓來配色', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (request) => { if (new URL(request.url()).pathname === '/mytags') requested.push(request.url()) })
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  await input.click()
  await expect(input).toHaveAttribute('autocomplete', 'off')
  expect(requested).toEqual([])
  await input.pressSequentially('yu')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  await expect.poll(() => requested.length).toBeGreaterThan(0)
})

test('上下鍵選到就顯示說明，Enter 帶入；沒選就照常送出搜尋', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  await input.click()
  await input.pressSequentially('sample t')
  await expect(chip(page, 'female:sample tag')).toBeVisible()
  await input.press('ArrowDown')
  await expect(suggest(page).locator('.eqt-intro-panel__name-key').last()).toHaveText('female:sample tag')
  await expect(input).toHaveValue('sample t')
  await input.press('Enter')
  await expect(input).toHaveValue('f:"sample tag$" ')

  await input.pressSequentially('yu')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  const sent = page.waitForRequest((request) => new URL(request.url()).searchParams.get('f_search') === 'f:"sample tag$" yu')
  await input.press('Enter')
  await sent
})

test('標籤與說明照設定的字型與字重顯示', async ({ page }) => {
  await page.addInitScript((settings) => {
    localStorage.setItem('eqt-test:eqt_settings', JSON.stringify(settings))
  }, JSON.stringify({ fontFamily: 'serif', fontWeight: '600' }))
  await injectUserscript(page)
  await page.locator('input[name="f_search"]').pressSequentially('yu')
  await expect(chip(page, 'female:yuri')).toHaveCSS('font-weight', '600')
  await expect(chip(page, 'female:yuri')).toHaveCSS('font-family', 'serif')
  await expect(suggest(page).locator('.eqt-search-suggest__intro')).toHaveCSS('font-weight', '600')
})

test('點在還沒打完的字上不會跳出建議，已經跳出來的會收起', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  const word = { position: { x: 8, y: 12 } }
  await input.pressSequentially('yu')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  await input.click(word)
  await expect(suggest(page)).toHaveCount(0)
  await input.click(word)
  await page.waitForTimeout(300)
  await expect(suggest(page)).toHaveCount(0)
  await input.press('End')
  await input.pressSequentially('r')
  await expect(chip(page, 'female:yuri')).toBeVisible()
})

test('查不到標籤時建議不消失，顯示沒結果；上下鍵沒作用，Enter 照常送出搜尋', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  const empty = suggest(page).locator('.eqt-search-popup__empty')
  await input.pressSequentially('yu')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  await input.pressSequentially('zzz')
  await expect(empty).toBeVisible()
  await expect(suggest(page).locator('[data-tag]')).toHaveCount(0)
  await input.press('Space')
  await page.waitForTimeout(200)
  await expect(empty).toBeVisible()
  await input.press('Backspace')
  await input.press('ArrowDown')
  await input.press('ArrowUp')
  expect(errors).toEqual([])
  const sent = page.waitForRequest((request) => new URL(request.url()).searchParams.get('f_search') === 'yuzzz')
  await input.press('Enter')
  await sent
})

test('按空格之後標籤留著，挑下去換掉的是剛才那個字；沒挑就按 Enter 照常送出；刪光才收起', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  await input.pressSequentially('l:chinese$ yu')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  const box = await suggest(page).boundingBox()
  await input.press('ArrowDown')
  await input.press('Space')
  await page.waitForTimeout(200)
  expect(await suggest(page).boundingBox()).toEqual(box)
  await chip(page, 'female:yuri').click()
  await expect(input).toHaveValue('l:chinese$ f:yuri$ ')

  await input.press('ControlOrMeta+a')
  await input.press('Backspace')
  await expect(suggest(page)).toHaveCount(0)

  await input.pressSequentially('yu')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  await input.press('ArrowDown')
  await input.press('Space')
  await page.waitForTimeout(200)
  const sent = page.waitForRequest((request) => new URL(request.url()).searchParams.get('f_search')?.trim() === 'yu')
  await input.press('Enter')
  await sent
})

test('字跟空格打得很快，出現的還是剛打完那個字的標籤', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  // 同一個 tick 裡打完，查詢的等待時間一定還沒到
  const type = (value: string) => input.evaluate((el: HTMLInputElement, value) => {
    el.focus()
    el.value = value
    el.setSelectionRange(value.length, value.length)
    el.dispatchEvent(new InputEvent('input', { bubbles: true }))
  }, value)
  await type('yu ')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  await type('yu non ')
  await expect(chip(page, 'other:non-h')).toBeVisible()
  await expect(chip(page, 'female:yuri')).toHaveCount(0)
  await chip(page, 'other:non-h').click()
  await expect(input).toHaveValue('yu o:non-h$ ')
})

test('留著的標籤：查過的字收了尾或移了位置，挑下去是加進搜尋，不會切掉別的字', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  await input.pressSequentially('f:yuri')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  await input.press('$')
  await page.waitForTimeout(200)
  await chip(page, 'female:yuri').click({ button: 'right' })
  await expect(input).toHaveValue('-f:yuri$ ')
  await input.press('Escape')

  await input.fill('')
  await input.pressSequentially('abc yu')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  await input.press('Home')
  await input.press('Space')
  await page.waitForTimeout(200)
  await chip(page, 'female:yuri').click()
  await expect(input).toHaveValue(/abc yu f:yuri\$ $/)
})

test('設定關掉之後不再出現', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  await input.click()
  await input.pressSequentially('yu')
  await expect(chip(page, 'female:yuri')).toBeVisible()
  await input.press('Escape')

  await page.getByRole('button', { name: '設定', exact: true }).click()
  await page.locator('.eqt-settings__tab', { hasText: '標籤列' }).first().click()
  await page.getByLabel('在搜尋框打字時顯示標籤建議').uncheck()
  await page.locator('.eqt-settings__close-btn').click()
  await input.fill('')
  await input.pressSequentially('yuri')
  await expect(input).toHaveValue('yuri')
  await expect(suggest(page)).toHaveCount(0)
})

test('不論搜尋框多寬，標籤牆與說明都留在畫面內', async ({ page }) => {
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  for (const [viewport, searchbox] of [[1500, 1400], [1280, null], [760, null], [430, null]] as const) {
    await page.setViewportSize({ width: viewport, height: 800 })
    await page.evaluate((width) => {
      // 有些腳本會把整個搜尋區撐寬
      document.querySelector<HTMLElement>('#searchbox')!.style.cssText = width ? `width:${width}px;max-width:none` : ''
      document.querySelector<HTMLElement>('.ido')!.style.maxWidth = width ? '1467px' : ''
    }, searchbox)
    await input.click()
    await input.fill('yu')
    for (const part of ['.eqt-search-suggest__wall', '.eqt-search-suggest__intro', '.eqt-search-suggest__actions']) {
      await expect.poll(async () => {
        const box = await page.locator(part).boundingBox()
        return !!box && box.x >= 0 && (part.endsWith('actions') || box.width > 200) && box.x + box.width <= viewport
      }, `${part} @ ${viewport}`).toBe(true)
    }
    await input.press('Escape')
  }
})

test('瀏覽標籤一樣：上下鍵選到就顯示說明，按 Enter 才加進搜尋', async ({ page }) => {
  await injectUserscript(page)
  await page.getByRole('button', { name: '瀏覽標籤' }).click()
  const popup = page.locator('.eqt-search-popup')
  await popup.locator('.eqt-search-popup__input').fill('yu')
  await expect(popup.locator('[data-tag="female:yuri"]')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(popup.locator('.eqt-intro-panel__name-key').last()).toHaveText('female:yuri')
  const input = page.locator('input[name="f_search"]')
  await expect(input).toHaveValue('')
  await page.keyboard.press('Enter')
  await expect(input).toHaveValue('f:yuri$')
})

test('框外的說明照滑鼠設定列出每顆鍵做的事；按 X 收起建議，焦點留在搜尋框', async ({ page }) => {
  await page.addInitScript((settings) => {
    localStorage.setItem('eqt-test:eqt_settings', JSON.stringify(settings))
  }, JSON.stringify({ tagBarDisplay: 'onSearch', mouseRoles: { left: 'positive', middle: 'negative', right: 'or' } }))
  await injectUserscript(page)
  const input = page.locator('input[name="f_search"]')
  await input.click()
  await input.pressSequentially('yu')
  const help = suggest(page).locator('.eqt-search-suggest__help')
  await expect(help).toBeHidden()
  await suggest(page).locator('.eqt-search-suggest__action--help').hover()
  await expect(help).toBeVisible()
  await expect(help).toContainText('中鍵 / Ctrl+Enter排除')
  await expect(help).toContainText('右鍵OR')

  await suggest(page).getByTitle('關閉').click()
  await expect(suggest(page)).toHaveCount(0)
  await expect(page.locator('.eqt-tag-bar__lines--popup')).toBeVisible()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('yu')
})
