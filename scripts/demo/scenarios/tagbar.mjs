// 搜尋頁的快捷標籤列：左鍵加入、右鍵排除、中鍵刷出一組 OR → 在搜尋面板關掉一個條件 → Glance 預覽結果
const btn = (label) => `.eqt-tag-bar__btn:has(:text-is("${label}"))`
const term = (value) => `.eqt-search-panel__button[data-term="${value}"]`

export default {
  // 只留 Non-H 分類：Glance 預覽框沿用搜尋表單的分類，結果裡的封面才能公開
  url: 'https://e-hentai.org/?f_cats=767',
  // EQT 包住的原生搜尋列加上整條快捷標籤列（搜尋面板在它裡面，條件變多時會長高）
  frame: ['.eqt-native-search-row', '.eqt-tag-bar'],
  cursorStart: [560, 500],
  buttons: { keys: ['left', 'middle', 'right'] },

  async ready({ page }) {
    await page.locator('.eqt-tag-bar__btn').first().waitFor()
    // 起點要是空的搜尋框；profile 裡的按鈕名稱是劇本寫死的，對不上就停下來
    if (await page.locator('input[name=f_search]').inputValue()) throw new Error('search box is not empty')
    for (const label of ['English', 'Speechless', 'Chinese', 'Japanese', 'Full Color']) await page.locator(btn(label)).waitFor()
  },

  async play(actor) {
    await actor.click(btn('English'))
    await actor.click(btn('Speechless'), { button: 'right' })
    // 中鍵一筆刷過兩顆，兩顆都變成 OR
    await actor.drag(btn('Chinese'), btn('Japanese'), { button: 'middle', hold: 800 })
    await actor.click(btn('Full Color'), { hold: 900 })

    // 搜尋面板的條件也能直接點：左鍵關掉第一個語言，它從搜尋框拿掉，標籤列上的按鈕也跟著熄掉。
    // 留著它的話它和中鍵刷出的那兩個語言同時要成立，Glance 會搜不到東西
    await actor.click(term('l:english$'), { hold: 1000 })

    await actor.click('[data-testid=search-glance]', { hold: 0 })
    await actor.waitUntil(() => document.querySelector('.eqt-glance__frame')?.contentDocument?.querySelector('.itg'))
    await actor.wait(2500)
    await actor.key('Escape', { hold: 800 })
  },
}
