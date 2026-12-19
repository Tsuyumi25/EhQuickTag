// My Tags 頁：選一顆標籤看預覽 → 把一本標成「該擋」→ 按住權重的 − 看封面從 shown 移到 blocked → Cancel 丟掉草稿
const TAG = 'language:chinese'
const chip = `.eqt-panel__side .eqt-taglist__chip[title="${TAG}"]`
const row = `.eqt-panel__side .eqt-taglist__row:has(.eqt-taglist__chip[title="${TAG}"])`
const cancel = '.eqt-panel__commitbar .eqt-panel__btn:not(.eqt-panel__btn--primary)'
const firstShown = '.eqt-preview__col--right .eqt-preview__tile:first-child'

// 錄影前改過的東西，teardown 照著還原
let toggledCats = []
let markedTitle = null

export default {
  url: 'https://e-hentai.org/mytags',
  // 900 以下會改成上下排；再寬的話 GIF 太大
  viewport: { width: 1280, height: 640, deviceScaleFactor: 2 },
  // 側欄（標籤清單與權重）加預覽兩欄；右邊的編輯區不錄
  frame: ['.eqt-panel__side', '.eqt-preview__cats', '.eqt-preview__col--right'],
  cursorStart: [640, 400],
  // 側欄是帳號自己的 My Tags，除了示範的那一顆，名稱都打碼；按鍵指示蓋在編輯區上，編輯區藏起來免得從縫裡露出來
  css: `.eqt-panel__side .eqt-taglist__chip:not([title="${TAG}"]) { filter: blur(6px) } .eqt-panel__editor-panel { visibility: hidden }`,

  async ready({ page }) {
    await page.locator(chip).waitFor()
    // 有沒送出的草稿就停下來：Cancel 會連使用者自己的草稿一起丟掉
    if (await page.locator(cancel).isEnabled()) throw new Error('My Tags has pending edits; apply or cancel them first')
    // 預覽只留 Non-H，封面才能公開。分類設定存在 GM 裡，teardown 再切回來
    const cats = page.locator('.eqt-preview__cats button')
    toggledCats = []
    for (let i = 0; i < await cats.count(); i++) {
      const cat = cats.nth(i)
      const isNonH = (await cat.getAttribute('class')).includes('ct9')
      const disabled = (await cat.getAttribute('data-disabled')) === '1'
      if (disabled === !isNonH) continue
      await cat.click()
      toggledCats.push(i)
    }
    await page.locator(chip).scrollIntoViewIfNeeded()
  },

  async play(actor) {
    await actor.click(chip, { hold: 1500 })

    markedTitle = await actor.page.locator(`${firstShown} .eqt-preview__cover`).getAttribute('title')
    await actor.click(`${firstShown} .eqt-preview__pick button >> nth=0`, { hold: 1200 })

    // 權重從 0 往下：這本的總分掉到門檻以下，shown 的封面整批移到 blocked，剛標的那本變成判對
    await actor.pressFor(`${row} .eqt-number-field__step >> nth=0`, 1200, { hold: 2000 })

    // 全部只是草稿，Cancel 一按就回到原樣
    await actor.click(cancel, { hold: 1500 })
  },

  async teardown({ page }) {
    if (markedTitle) {
      const marked = page.locator('.eqt-preview__tile', { has: page.locator(`.eqt-preview__cover[title="${markedTitle.replace(/"/g, '\\"')}"]`) })
      const on = marked.locator('.eqt-preview__pick--on')
      if (await on.count()) await on.first().click()
    }
    if (await page.locator(cancel).isEnabled()) await page.locator(cancel).click()
    const cats = page.locator('.eqt-preview__cats button')
    for (const i of toggledCats) await cats.nth(i).click()
  },
}
