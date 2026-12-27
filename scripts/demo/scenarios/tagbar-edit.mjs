// 快捷標籤列的新增與編輯：點一個語言、從 Browse tags 挑一個 parody → 搜尋 → 用目前的條件做一顆按鈕並取名 →
// 從搜尋歷史點出一個 character → 編輯模式把它從搜尋面板拖上標籤列，變成另一顆按鈕
import { mkdir, writeFile } from 'node:fs/promises'

const btn = (label) => `.eqt-tag-bar__btn:has(:text-is("${label}"))`
const PARODY = '.eqt-tag-wall__chip[data-tag="parody:touhou project"]'
const NAME = 'Touhou CN'
const CHARACTER = 'marisa kirisame'
const CHARACTER_HISTORY = `.eqt-tag-bar__search-area [data-history]:has-text("${CHARACTER}")`
const settingsButton = '.eqt-tag-bar__ctrl:not(.eqt-tag-bar__ctrl--toggle)'
// ready() 匯出的備份也寫一份到這裡；teardown 沒還原成功的話，手動從 Settings → Data 匯入
const BACKUP_FILE = new URL('../out/tagbar-edit.backup.json', import.meta.url)

// 搜尋表單捲出畫面，標籤列貼著頂端
async function scrollToBar(page) {
  await page.evaluate(() => scrollTo(0, document.querySelector('.eqt-tag-bar').getBoundingClientRect().top + scrollY - 12))
}

let backup = null

export default {
  url: 'https://e-hentai.org/?f_cats=767',
  // 高度剛好裝下標籤列；Add tag 對話框是 85vh，跟著變矮也還放得下
  viewport: { width: 1200, height: 560, deviceScaleFactor: 2 },
  // Add tag 是蓋住整個視窗的對話框，標籤列的範圍裝不下
  frame: 'viewport',
  gifScale: 1.1,
  cursorStart: [700, 520],
  // 搜尋表單底下的結果列表跟這支無關，藏起來讓畫面只剩標籤列。
  // Browse tags 一打開是全站最熱門的標籤，切到 Parody 之前的那一下把其他命名空間打碼
  css: `.ido > :not(#toppane) { visibility: hidden }
    .eqt-tag-wall__chip:not([data-tag^="parody:"]) { filter: blur(6px) }
    .eqt-tag-wall__chip { --line-color: initial !important }
    .eqt-tag-wall__chip:not(.eqt-search-panel__button--include) {
      border-color: var(--eqt-border) !important; background: var(--eqt-bg-btn) !important; color: var(--eqt-text) !important;
    }`,

  async ready({ page }) {
    await page.locator('.eqt-tag-bar__btn').first().waitFor()
    // 劇本照預設 profile 的版面寫：語言那排、Full Color 那排、連結那排，最後是沒字的分隔線和一排空的
    if ((await page.locator('.eqt-tag-bar__line-rows > .eqt-tag-bar__line-wrap').count()) !== 6) throw new Error('tag bar is not the default layout')
    for (const label of ['Chinese', 'Translated', 'Tankoubon']) await page.locator(btn(label)).waitFor()
    // character 要從搜尋歷史點出來，歷史裡沒有就停下來
    await page.locator(CHARACTER_HISTORY).first().waitFor({ timeout: 3000 })

    // 編輯一動就寫進 GM，頁面裡碰不到 GM：用 EQT 自己的備份匯出，攔下要下載的 blob，teardown 再匯回去
    await page.evaluate(() => {
      const create = URL.createObjectURL
      URL.createObjectURL = (blob) => {
        window.__recordBackup = blob
        return create.call(URL, blob)
      }
      const click = HTMLAnchorElement.prototype.click
      HTMLAnchorElement.prototype.click = function () {
        if (!this.download) click.call(this)
      }
    })
    await page.locator(settingsButton).click()
    await page.locator('.eqt-settings__tab', { hasText: 'Data' }).click()
    await page.locator('.eqt-settings__data-btn', { hasText: 'Export backup' }).click()
    await page.waitForFunction(() => window.__recordBackup)
    backup = await page.evaluate(() => window.__recordBackup.text())
    await mkdir(new URL('.', BACKUP_FILE), { recursive: true })
    await writeFile(BACKUP_FILE, backup)
    await page.locator('.eqt-settings__close-btn').click()

    await scrollToBar(page)
    await page.waitForTimeout(400)
  },

  async play(actor) {
    // 選條件：標籤列點語言，Browse tags 從 Parody 挑一個，都不用打字
    await actor.click(btn('Chinese'), { hold: 500 })
    await actor.click('.eqt-search-controls__add', { hold: 500 })
    await actor.click('.eqt-namespace-filter__button:has(:text-is("Parody"))', { hold: 600 })
    await actor.click(PARODY, { hold: 700 })
    await actor.click('.eqt-search-popup__close', { hold: 500 })

    // 搜尋：同一頁換成結果頁，搜尋框和搜尋面板都帶著這組條件
    await actor.click('[data-testid=search-submit]', { hold: 0 })
    await actor.page.waitForURL(/f_search=/)
    await actor.waitFor('.eqt-tag-bar__btn')
    await scrollToBar(actor.page)
    await actor.wait(900)

    // 用目前的條件做一顆按鈕，取個名字
    await actor.click('.eqt-tag-bar__ctrl-split-btn:has-text("Add tag")', { hold: 400 })
    await actor.click('.eqt-popup__btn:has-text("Use current search terms")', { hold: 900 })
    await actor.click('.eqt-popup__name-input', { hold: 200 })
    await actor.type(NAME, { hold: 600 })
    await actor.click('.eqt-popup__btn--green', { hold: 900 })

    // 搜尋歷史裡的 character 點一下變成條件（綠色），再進編輯模式把它拖上來，接在剛做好的按鈕後面。
    // 落點放在那排最後一顆的右邊空白處：直接落在按鈕上，拖曳庫會讓兩顆一直交換位置
    await actor.click(CHARACTER_HISTORY, { hold: 900 })
    await actor.click('.eqt-tag-bar__ctrl--toggle', { hold: 600 })
    const last = await actor.box(btn(NAME))
    const rowEnd = { x: last.right + 60, y: last.y + last.height / 2 }
    await actor.drag(`.eqt-tag-bar__search-area .eqt-search-panel__button[data-term]:has-text("${CHARACTER}")`, rowEnd, { nudge: true, hold: 800 })

    // 彈簧放在剛做好的按鈕前面，這一排被推到右邊；再從工具列拖一排空行進來，落在這一排的上面
    await actor.drag('.eqt-tag-bar__tool--spacer-flex', await actor.at(btn(NAME), 0.15), { nudge: true, hold: 800 })
    const lastRow = '.eqt-tag-bar__line-rows > .eqt-tag-bar__line-wrap:last-child'
    await actor.drag('.eqt-tag-bar__tool--row', await actor.at(lastRow, 0.5, 0.85), { nudge: true, hold: 900 })

    await actor.click('.eqt-tag-bar__ctrl--toggle', { hold: 2200 })
  },

  async teardown({ page }) {
    if (!backup) return
    // 重新整理丟掉開著的對話框與編輯模式，再從 Settings → Data 匯回備份；匯入完 EQT 會自己重新整理
    await page.reload()
    await page.locator('.eqt-tag-bar__btn').first().waitFor()
    await page.locator(settingsButton).click()
    await page.locator('.eqt-settings__panel input[type=file]')
      .setInputFiles({ name: 'eqt-backup.json', mimeType: 'application/json', buffer: Buffer.from(backup) })
    await Promise.all([page.waitForEvent('load'), page.locator('.eqt-confirm__action').click()])
  },
}
