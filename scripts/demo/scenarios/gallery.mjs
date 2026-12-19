// 圖庫頁：左鍵、右鍵點選 → My Tags 模式看分數、點一顆看設定 → 從剪貼簿裡的圖庫網址導入候選 → 拖過兩列候選
const chip = (nsRaw) => `.eqt-gallery-chip[data-ns-raw="${nsRaw}"] .eqt-gallery-chip__body`
const IMPORT_FROM = 'https://e-hentai.org/g/1715179/11729b91e2/'

// 導入後的頭兩列 character 候選：第一列由左到右，再下到第二列的右端往回掃
const CANDIDATE_PATH = [
  'character:eirin yagokoro', 'character:kaguya houraisan',
  'character:shinki', 'character:reisen udongein inaba',
]

export default {
  // Non-H 的圖庫，封面與標籤都能公開
  url: 'https://e-hentai.org/g/469053/1bf8f4700f/',
  // 裁切的區塊取聯集：EQT 的標籤區（掛在 #gd4）加右欄，wiki 說明跟著選取開在右欄；按鍵指示接在右邊
  frame: ['#gd4', '#gd5'],
  cursorStart: [900, 300],

  async ready({ page }) {
    await page.locator('.eqt-gallery-chip').first().waitFor()
    // 介面語言存在 profile 的 EQT 設定裡；不是英文就停下來，錄影流程裡不切換
    const label = (await page.locator('.eqt-gallery-actions__split-btn--settings').textContent())?.trim()
    if (label !== 'Settings') throw new Error(`EQT is not in English (settings button reads "${label}")`)
  },

  async play(actor) {
    await actor.click(chip('parody:touhou project'))
    await actor.click(chip('character:marisa kirisame'), { button: 'right', hold: 900 })

    // My Tags 模式：所有 chip 冒出分數，點一顆在動作列的位置帶出它的設定；只看不存，什麼都不會寫回帳號
    await actor.click('.eqt-gallery-actions__split-btn--panel', { hold: 1200 })
    await actor.click(chip('female:females only'), { hold: 1600 })
    await actor.click('.eqt-mytags-editor__close', { hold: 600 })

    await actor.setClipboard(IMPORT_FROM, { hold: 700 })
    await actor.click('.eqt-gallery-actions__split-btn--import', { hold: 0 })
    await actor.waitFor(chip(CANDIDATE_PATH[0]))
    await actor.wait(900)

    await actor.drag(chip(CANDIDATE_PATH[0]), CANDIDATE_PATH.slice(1).map(chip), { hold: 2500 })
  },
}
