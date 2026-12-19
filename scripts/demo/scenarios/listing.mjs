// 搜尋結果列表（要先裝 EVR）：點兩顆標籤，整頁同名的都亮起來、Dock 升上來 → 停在「N selected」看選了什麼 →
// 開規則頁新增一條規則 → 把標籤拖進條件 → 封面改成馬賽克、拉滑桿 → 預覽，命中的封面當場打碼
const deleteRule = '.eqt-context-menu__label:text-is("Delete rule")'

// 列表每天都在變，要點的標籤開錄前才挑：畫面上出現最多次的兩個
let tags = []
// 錄影建出來的規則，teardown 照名字刪掉
let created = []

const ROOT_TRAY = '.eqt-rule-page__group--root > .eqt-rule-page__tray'

const chipOf = (value) => `.gl1t .eqt-listing-chip[data-evr-tag="${value}"]`

export default {
  // 只留 Non-H 分類，封面才能公開
  url: 'https://e-hentai.org/?f_cats=767',
  viewport: { width: 1280, height: 720, deviceScaleFactor: 2 },
  // 規則頁與 Dock 都是開錄後才出現、蓋住整個視窗的浮層
  frame: 'viewport',
  gifScale: 1.2,
  cursorStart: [640, 360],

  async ready({ page }) {
    await page.locator('.gl1t .eqt-listing-chip').first().waitFor()
    if (!(await page.evaluate(() => document.documentElement.dataset.evrVersion))) throw new Error('EVR is not running')
    // 搜尋表單與快捷標籤列佔掉上半頁，捲到結果列表
    await page.evaluate(() => scrollTo(0, document.querySelector('.itg').getBoundingClientRect().top + scrollY - 8))
    await page.waitForTimeout(500)
    tags = await page.evaluate(() => {
      const counts = new Map()
      for (const chip of document.querySelectorAll('.gl1t .eqt-listing-chip[data-evr-tag]')) {
        const r = chip.getBoundingClientRect()
        const value = chip.dataset.evrTag
        if (value.startsWith('uploader:') || r.top < 0 || r.bottom > innerHeight) continue
        counts.set(value, (counts.get(value) ?? 0) + 1)
      }
      return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([value]) => value)
    })
    if (tags.length < 2) throw new Error('not enough visible tag chips on the listing')
  },

  async play(actor) {
    await actor.click(chipOf(tags[0]), { hold: 700 })
    await actor.click(chipOf(tags[1]), { button: 'right', hold: 900 })
    // Dock 上的「N selected」一 hover 就照命名空間列出選了哪些
    await actor.hover('.eqt-listing-rules__selection-count', { hold: 1600 })
    await actor.click('.eqt-listing-rules__rules-toggle', { hold: 900 })

    // 一條規則都沒有時，規則頁一打開就自己建好「Rule 1」並選起來；有的話才按 New 加一條
    const names = (await actor.page.locator('.eqt-rule-page__list-name').allTextContents()).map((name) => name.trim())
    const fresh = names.length === 1 && (await actor.page.locator(`${ROOT_TRAY} > *`).count()) === 0
    if (!fresh) await actor.click('.eqt-rule-page__add-rule', { hold: 700 })
    created = [(await actor.page.locator('.eqt-rule-page__list-name').last().textContent()).trim()]
    await actor.drag('.eqt-rule-page__material', ROOT_TRAY, { nudge: true, hold: 900 })

    await actor.click('.eqt-rule-page__action-tab >> nth=1', { hold: 500 })
    await actor.click('.eqt-rule-page__choice-item >> nth=1', { hold: 500 })
    const slider = '.eqt-rule-page__slider:visible'
    await actor.drag(await actor.at(slider, 0.02), await actor.at(slider, 0.8), { hold: 900 })

    await actor.click('.eqt-listing-rules__preview', { hold: 2800 })
  },

  // 規則一改就存進 GM：把錄影建出來的刪掉
  async teardown({ page }) {
    if (!created.length) return
    const preview = page.locator('.eqt-listing-rules__preview[aria-pressed="true"]')
    if (await preview.count()) await preview.click()
    for (const name of created) {
      const item = page.locator('.eqt-rule-page__list-item', { has: page.locator(`.eqt-rule-page__list-name:text-is("${name}")`) })
      await item.locator('.eqt-rule-page__list-menu').click()
      await page.locator(deleteRule).click()
    }
    await page.locator('.eqt-rule-page__close').click()
  },
}
