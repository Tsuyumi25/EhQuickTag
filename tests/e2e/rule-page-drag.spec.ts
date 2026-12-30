import { test, expect, type Page } from '@playwright/test'
import { injectUserscript } from './helpers'

const tag = (id: number, name: string) => ({ id, kind: 'tag', tag: `male:${name}`, exclude: false })
const group = (id: number, conditions: object[]) => ({ id, kind: 'group', mode: 'all', negate: false, conditions })
const ACTIONS = {
  background: null, dim: 0, blur: 0, blurMode: 'blur', showName: true, prefix: null, prefixColor: null, prefixBackground: null,
  prefixRadius: 3, titleColor: null, titleBackground: null, titleRadius: 3, strike: false, underline: false, bold: false, italic: false, hide: false,
}
const rule = (id: number, name: string, root: object) => ({ id, name, enabled: true, root, actions: ACTIONS })

// 根底下：一個標籤、一個群組（裡面一個標籤）、一條三層深的群組鏈，最深那層已經碰到巢狀上限
const RULES = {
  schema: 1,
  rules: [
    rule(1, 'first', group(10, [
      tag(11, 'alpha'),
      group(12, [tag(13, 'beta')]),
      group(14, [group(15, [group(16, [tag(17, 'gamma')])])]),
    ])),
    rule(2, 'second', group(20, [tag(21, 'delta')])),
  ],
}

async function openRulePage(page: Page): Promise<void> {
  await page.addInitScript((rules) => {
    localStorage.setItem('eqt-test:eqt_gallery_rules', JSON.stringify(JSON.stringify(rules)))
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.setAttribute('data-evr-version', 'test')
      const grid = document.createElement('div')
      grid.className = 'itg gld'
      // 規則要命中才會在縮圖上出現名稱，名稱是打開規則頁的入口
      grid.innerHTML = '<div class="gl1t" data-evr-tags=\'[{"name":"male:alpha"},{"name":"male:beta"},{"name":"male:gamma"}]\'>'
        + '<a href="https://e-hentai.org/g/1001/aaaaaaaaaa/"><div class="glname"><span class="glink">Sample gallery</span></div></a>'
        + '<div class="gl6t"></div></div>'
      document.body.prepend(grid)
    })
  }, RULES)
  await injectUserscript(page)
  await page.locator('.eqt-listing-rules__label .eqt-gallery-chip__body').first().click()
  await expect(page.locator('.eqt-rule-page')).toBeVisible()
}

// 落點只在游標移動時重算。拖過別的項目時版面會讓位，原本量到的落點跟著移走；
// 測試的滑鼠一停就完全不動，人手會一邊看一邊追。所以到位後再追幾次目標現在的位置，每次左右偏一點，
// 保證真的有移動
async function dragTo(page: Page, from: string, to: string) {
  const src = (await page.locator(from).boundingBox())!
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2)
  await page.mouse.down()
  for (const [steps, nudge] of [[20, 0], [5, 2], [5, -2]]) {
    const dst = (await page.locator(to).boundingBox())!
    await page.mouse.move(dst.x + dst.width / 2 + nudge, dst.y + dst.height / 2, { steps })
    await page.waitForTimeout(200)
  }
  await page.mouse.up()
}

const ROOT_TRAY = '.eqt-rule-page__group--root > .eqt-rule-page__tray'
// 每一層 tray 直接收著的項目，群組以 [n] 表示裡面有幾項
function trayShape(page: Page, tray: string): Promise<string[]> {
  return page.locator(tray).evaluate(el => [...el.children].map(child =>
    child.classList.contains('eqt-rule-page__group')
      ? `[${child.querySelector(':scope > .eqt-rule-page__tray')!.children.length}]`
      : child.textContent!.trim()))
}

test('條件可以拖進子群組，原本那層少一項', async ({ page }) => {
  await openRulePage(page)
  await expect.poll(() => trayShape(page, ROOT_TRAY)).toEqual([expect.stringContaining('alpha'), '[1]', '[1]'])

  await dragTo(page, `${ROOT_TRAY} > .eqt-rule-page__item >> nth=0`, `${ROOT_TRAY} [data-ns-raw="male:beta"]`)

  await expect.poll(() => trayShape(page, ROOT_TRAY)).toEqual(['[2]', '[1]'])
})

test('從素材拖出群組產生器，條件多一個空群組而產生器還在', async ({ page }) => {
  await openRulePage(page)
  const generators = page.locator('.eqt-rule-page__generator')
  const count = await generators.count()

  await dragTo(page, '.eqt-rule-page__generator >> nth=0', `${ROOT_TRAY} > .eqt-rule-page__item >> nth=0`)

  await expect.poll(async () => (await trayShape(page, ROOT_TRAY)).filter(item => item === '[0]')).toHaveLength(1)
  await expect(generators).toHaveCount(count)
})

// 最深那層再收一個群組就超過巢狀上限；游標底下那層不收，落到外層去也行，就是不能疊出第五層
test('巢狀已到上限的那層不收群組', async ({ page }) => {
  await openRulePage(page)
  const deepest = `${ROOT_TRAY} > .eqt-rule-page__group >> nth=1 >> .eqt-rule-page__group .eqt-rule-page__group .eqt-rule-page__tray`
  const tooDeep = page.locator(Array(5).fill('.eqt-rule-page__group').join(' '))
  await expect(page.locator(`${deepest} > .eqt-rule-page__item`)).toHaveCount(1)

  await dragTo(page, '.eqt-rule-page__generator >> nth=0', `${deepest} > .eqt-rule-page__item`)

  await expect(page.locator('#dnd-action-dragged-el')).toHaveCount(0)
  await expect(page.locator(`${deepest} > .eqt-rule-page__item`)).toHaveCount(1)
  await expect(tooDeep).toHaveCount(0)
})

test('條件裡的標籤拖回素材欄，變成素材並從條件拿掉；再拖出去就用掉', async ({ page }) => {
  await openRulePage(page)
  const materials = page.locator('.eqt-rule-page__material')
  await expect(materials).toHaveCount(0)

  await dragTo(page, `${ROOT_TRAY} > .eqt-rule-page__item >> nth=0`, '.eqt-rule-page__finder-list')

  await expect(materials).toHaveCount(1)
  await expect(materials.first()).toContainText('alpha')
  await expect.poll(() => trayShape(page, ROOT_TRAY)).toEqual(['[1]', '[1]'])

  await dragTo(page, '.eqt-rule-page__material >> nth=0', `${ROOT_TRAY} > .eqt-rule-page__item >> nth=0`)

  await expect(materials).toHaveCount(0)
  await expect(page.locator('.eqt-rule-page__group--root')).toContainText('alpha')
})

test('規則清單用把手拖曳排序', async ({ page }) => {
  await openRulePage(page)
  const names = () => page.locator('.eqt-rule-page__list-name').allTextContents()
  await expect.poll(names).toEqual(['first', 'second'])

  await dragTo(page, '.eqt-rule-page__drag-handle >> nth=1', '.eqt-rule-page__drag-handle >> nth=0')

  await expect.poll(names).toEqual(['second', 'first'])
})

test('從標籤清單拖出一列，條件多一個標籤而清單不變', async ({ page }) => {
  await openRulePage(page)
  const rows = page.locator('.eqt-suggestion-list__rows > .eqt-popup__suggestion')
  await expect(rows.first()).toBeVisible()
  const rowCount = await rows.count()
  const tag = (await rows.first().getAttribute('data-tag'))!
  const before = await page.locator('.eqt-rule-page__group--root .eqt-rule-page__chip').count()

  await dragTo(page, '.eqt-suggestion-list__rows > .eqt-popup__suggestion >> nth=0', `${ROOT_TRAY} > .eqt-rule-page__item >> nth=0`)

  await expect(page.locator('.eqt-rule-page__group--root .eqt-rule-page__chip')).toHaveCount(before + 1)
  await expect(page.locator(`.eqt-rule-page__group--root [data-ns-raw="${tag}"]`)).toHaveCount(1)
  await expect(rows).toHaveCount(rowCount)
})

// 素材列有名稱、原文兩欄，條件 chip 只有一欄；拖到條件區時手上那份要整個換成 chip，不然文字會撐破變小的外框
test('標籤清單的列拖到條件區上方時，手上那份變成條件 chip 的樣子', async ({ page }) => {
  await openRulePage(page)
  const row = page.locator('.eqt-suggestion-list__rows > .eqt-popup__suggestion').first()
  await expect(row).toBeVisible()
  const src = (await row.boundingBox())!
  const dst = (await page.locator(`${ROOT_TRAY} > .eqt-rule-page__item >> nth=0`).boundingBox())!
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2)
  await page.mouse.down()
  await page.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2, { steps: 20 })

  const dragged = page.locator('#dnd-action-dragged-el')
  await expect(dragged).toHaveClass(/eqt-gallery-chip/)
  await expect(dragged.locator('.eqt-popup__suggestion-tag')).toHaveCount(0)
  const fits = await dragged.evaluate(el => el.scrollWidth <= el.clientWidth + 1)
  expect(fits).toBe(true)
  await page.mouse.up()
})

// 按住拖曳時按 Esc 關掉規則頁，來源 zone 跟著被拆掉；之後的拖曳仍要照常關掉規則選單，
// 代表全域的拖曳狀態沒有卡在上一次
test('拖曳中按 Esc 關掉規則頁，重開後的拖曳照常運作', async ({ page }) => {
  await openRulePage(page)
  const chip = (await page.locator(`${ROOT_TRAY} > .eqt-rule-page__item >> nth=0`).boundingBox())!
  await page.mouse.move(chip.x + chip.width / 2, chip.y + chip.height / 2)
  await page.mouse.down()
  await page.mouse.move(chip.x + chip.width / 2 + 40, chip.y + chip.height / 2 + 40, { steps: 10 })
  await page.keyboard.press('Escape')
  await expect(page.locator('.eqt-rule-page')).toHaveCount(0)
  await page.mouse.up()

  await page.locator('.eqt-listing-rules__label .eqt-gallery-chip__body').first().click()
  await expect(page.locator('.eqt-rule-page')).toBeVisible()
  await page.locator('.eqt-rule-page__list-menu').first().click()
  await expect(page.locator('.eqt-context-menu')).toBeVisible()

  const handle = (await page.locator('.eqt-rule-page__drag-handle >> nth=1').boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 - 20, { steps: 10 })
  await expect(page.locator('.eqt-context-menu')).toBeHidden()
  await page.mouse.up()
})

// 拖曳途中經過、最後沒放進去的清單，放開後畫面仍要跟著資料走：裡面的群組按 ✕ 要真的消失
test('拖曳經過的群組，放開後裡面的群組照樣刪得掉', async ({ page }) => {
  await openRulePage(page)
  const outerTray = `${ROOT_TRAY} > .eqt-rule-page__group:last-child > .eqt-rule-page__tray`
  const chip = (await page.locator(`${ROOT_TRAY} > .eqt-rule-page__item >> nth=0`).boundingBox())!
  await page.mouse.move(chip.x + chip.width / 2, chip.y + chip.height / 2)
  await page.mouse.down()
  const passing = (await page.locator(`${outerTray} > .eqt-rule-page__group > .eqt-rule-page__group-head`).boundingBox())!
  await page.mouse.move(passing.x + passing.width - 5, passing.y + passing.height / 2, { steps: 20 })
  const beta = (await page.locator(`${ROOT_TRAY} [data-ns-raw="male:beta"]`).first().boundingBox())!
  await page.mouse.move(beta.x + beta.width / 2, beta.y + beta.height / 2, { steps: 20 })
  await page.mouse.up()

  const inner = page.locator(`${outerTray} > .eqt-rule-page__group`)
  await expect(inner).toHaveCount(1)
  await inner.locator(':scope > .eqt-rule-page__group-head .eqt-rule-page__chip-remove').click()
  await expect(inner).toHaveCount(0)
})

test('在說明、規則選單與標題列上滾動，背後的列表不動；列表捲動時說明停在原位', async ({ page }) => {
  await openRulePage(page)
  await page.evaluate(() => { document.body.style.minHeight = '6000px'; window.scrollTo(0, 200) })
  const wheelOver = async (selector: string) => {
    await page.locator(selector).first().hover()
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 120)
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => scrollY), selector).toBe(200)
  }
  const help = page.locator('.eqt-rule-page').getByRole('button', { name: '說明', exact: true }).first()
  await help.click()
  await wheelOver('#eqt-rule-page-help')
  // 捲動的當下就量：等下一格才補位置，看起來就是抽搐
  expect(await page.evaluate(() => {
    const panel = document.querySelector('#eqt-rule-page-help')!
    const before = panel.getBoundingClientRect().top
    window.scrollBy(0, 300)
    return panel.getBoundingClientRect().top - before
  })).toBe(0)
  await page.evaluate(() => window.scrollTo(0, 200))
  await help.click()
  await wheelOver('.eqt-rule-page__header')
  await page.locator('.eqt-rule-page__list-menu').first().click()
  await wheelOver('.eqt-context-menu')
})
