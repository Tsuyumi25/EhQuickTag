import { test, expect, type Page, type Route } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { injectMyTagsUserscript, reinjectUserscript } from './helpers'

const HTML = readFileSync(new URL('../fixtures/eh-mytags.html', import.meta.url), 'utf-8')
const SECOND_SET = 'https://e-hentai.org/mytags?tagset=2'
const THRESHOLD = 'https://e-hentai.org/uconfig.php'

/** 只有第二組認得的標籤，權重 -5，門檻 0 時會把整本擋掉 */
const BLOCKED = 'other:second-set-only'
const SECOND_HTML = HTML.replace('title="parody:hidden-sample"', `title="${BLOCKED}"`)
  .replace('id="taghide_3" type="checkbox" checked', 'id="taghide_3" type="checkbox"')
  .replaceAll('_3"', '_33"')

const sample = (gid: number) =>
  ({ gid, token: '0123456789', title: `sample ${gid}`, category: 'Misc', thumb: '', tags: [BLOCKED] })

async function seedSample(page: Page): Promise<void> {
  await page.addInitScript((value) => {
    if (localStorage.getItem('seeded')) return
    localStorage.setItem('seeded', '1')
    localStorage.setItem(`eqt-test:eqt_mytags_gallery~0:${value.gid}`, JSON.stringify(JSON.stringify({ schema: 2, value })))
  }, sample(1))
}

/** 回應交給頁面之後，等它解析、重算、畫完 */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => {
  setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
}))

test('樣本還在讀，門檻與標籤集就已經去問；到齊之前只說正在讀取，不先給名單', async ({ page }) => {
  await seedSample(page)
  await injectMyTagsUserscript(page)
  const tiles = page.locator('.eqt-preview__tile')
  await expect(tiles).toHaveCount(1)

  await page.addInitScript(() => {
    const gate = new Promise<void>((resolve) => { Object.assign(window, { releaseSamples: resolve }) })
    const getAll = IDBObjectStore.prototype.getAll
    IDBObjectStore.prototype.getAll = function (...args) {
      const { transaction } = this
      if (this.name === 'galleries') {
        Object.defineProperty(transaction, 'oncomplete', {
          set(handler: (event: Event) => void) {
            transaction.addEventListener('complete', (event) => { void gate.then(() => handler.call(transaction, event)) })
          },
        })
      }
      return getAll.apply(this, args)
    }
  })
  const held = new Map<string, Route>()
  for (const url of [SECOND_SET, THRESHOLD]) await page.route(url, (route) => { held.set(url, route) })
  await page.reload()
  await reinjectUserscript(page)
  await expect.poll(() => [...held.keys()].sort()).toEqual([SECOND_SET, THRESHOLD])

  const panel = page.locator('.eqt-panel')
  await expect(panel).toHaveAttribute('inert')
  await page.evaluate(() => (window as unknown as { releaseSamples: () => void }).releaseSamples())
  await expect(panel).not.toHaveAttribute('inert')

  const answered = page.waitForResponse(THRESHOLD)
  await held.get(THRESHOLD)!.fulfill({ contentType: 'text/html', body: '<input id="ft" value="0">' })
  await (await answered).finished()
  await settle(page)
  const status = page.locator('.eqt-preview__status')
  await expect(status).toHaveText('正在讀取 My Tags⋯')
  await expect(tiles).toHaveCount(0)

  await held.get(SECOND_SET)!.fulfill({ contentType: 'text/html', body: SECOND_HTML })
  await expect(page.locator('.eqt-preview__col--left .eqt-preview__tile')).toHaveCount(1)
  await expect(status).toHaveCount(0)
})

test('有一組標籤集讀不到時暫停預覽，標籤照樣能編輯，重新讀取之後恢復', async ({ page }) => {
  await seedSample(page)
  await injectMyTagsUserscript(page)
  const tiles = page.locator('.eqt-preview__tile')
  await expect(tiles).toHaveCount(1)
  let broken = true
  await page.route(SECOND_SET, (route) => broken
    ? route.fulfill({ status: 503, body: '' })
    : route.fulfill({ contentType: 'text/html', body: SECOND_HTML }))
  await page.reload()
  await reinjectUserscript(page)

  const alert = page.locator('.eqt-preview [role="alert"]')
  await expect(alert).toContainText('有標籤集沒讀到')
  await expect(tiles).toHaveCount(0)
  await expect(page.locator('.eqt-taglist__row input[type="checkbox"]').first()).toBeEnabled()

  const refused = page.waitForResponse(SECOND_SET)
  await alert.getByRole('button').click()
  await refused
  await expect(alert).toBeVisible()
  broken = false
  await alert.getByRole('button').click()
  await expect(page.locator('.eqt-preview__col--left .eqt-preview__tile')).toHaveCount(1)
  await expect(alert).toHaveCount(0)
})

/** 登入中的 /mytags 會有這兩個全域變數 */
async function signIn(page: Page): Promise<void> {
  await page.addInitScript(() => { Object.assign(window, { apiuid: 1, apikey: 'test-key', api_url: `${location.origin}/api.php` }) })
}

const threshold = (value: number) => ({ contentType: 'text/html', body: `<input id="ft" value="${value}">` })

test('第二次開頁：EH 還沒回應就先照上次的預覽，回應不同才換', async ({ page }) => {
  await signIn(page)
  await seedSample(page)
  await injectMyTagsUserscript(page)
  await page.route(SECOND_SET, (route) => route.fulfill({ contentType: 'text/html', body: SECOND_HTML }))
  await page.reload()
  await reinjectUserscript(page)
  const blocked = page.locator('.eqt-preview__col--left .eqt-preview__tile')
  const passed = page.locator('.eqt-preview__col--right .eqt-preview__tile')
  await expect(blocked).toHaveCount(1)

  const held = new Map<string, Route>()
  for (const url of [SECOND_SET, THRESHOLD]) await page.route(url, (route) => { held.set(url, route) })
  await page.reload()
  await reinjectUserscript(page)
  await expect(blocked).toHaveCount(1)
  await expect.poll(() => [...held.keys()].sort()).toEqual([SECOND_SET, THRESHOLD])

  // 別處把那顆標籤拿掉了
  await held.get(SECOND_SET)!.fulfill({ contentType: 'text/html', body: HTML })
  await held.get(THRESHOLD)!.fulfill(threshold(0))
  await expect(passed).toHaveCount(1)
  await expect(blocked).toHaveCount(0)
})

for (const [what, broken] of [['都', [SECOND_SET, THRESHOLD]], ['只有門檻', [THRESHOLD]]] as const) {
  test(`第二次開頁 EH ${what}讀不到：留著上次的預覽，並說明這是上次的`, async ({ page }) => {
    await signIn(page)
    await seedSample(page)
    await injectMyTagsUserscript(page)
    const tiles = page.locator('.eqt-preview__tile')
    await expect(tiles).toHaveCount(1)
    for (const url of broken) await page.route(url, (route) => route.fulfill({ status: 503, body: '' }))
    await page.reload()
    await reinjectUserscript(page)
    await expect(page.locator('.eqt-toaster__item', { hasText: '目前顯示上次的內容' })).toBeVisible()
    await expect(tiles).toHaveCount(1)
  })
}

test('標籤集讀不到時不拿上次的內容送出修改', async ({ page }) => {
  await signIn(page)
  await injectMyTagsUserscript(page)
  await page.route(SECOND_SET, (route) => route.fulfill({ contentType: 'text/html', body: SECOND_HTML }))
  await page.reload()
  await reinjectUserscript(page)
  const row = page.locator('.eqt-taglist__row', { has: page.locator(`[title="${BLOCKED}"]`) })
  const weight = row.locator('.eqt-number-field__input')
  await expect(weight).toHaveValue('-5')

  let sent = 0
  await page.route(SECOND_SET, (route) => route.fulfill({ status: 503, body: '' }))
  await page.route('https://e-hentai.org/api.php', (route) => { sent += 1; return route.fulfill({ contentType: 'application/json', body: '{}' }) })
  await page.reload()
  await reinjectUserscript(page)
  await expect(weight).toHaveValue('-5')
  await weight.fill('-7')
  await weight.press('Enter')
  await page.getByRole('button', { name: /^套用/ }).click()
  await expect(page.locator('.eqt-toaster__item', { hasText: '送不出去' })).toBeVisible()
  expect(sent).toBe(0)
  await expect(weight).toHaveValue('-7')
})

test('讀取途中送出修改：沒改的欄位照 EH 現在的送，晚回來的舊內容也蓋不掉', async ({ page }) => {
  await signIn(page)
  await seedSample(page)
  await injectMyTagsUserscript(page)
  await page.route(SECOND_SET, (route) => route.fulfill({ contentType: 'text/html', body: SECOND_HTML }))
  await page.reload()
  await reinjectUserscript(page)
  await expect(page.locator('.eqt-preview__tile')).toHaveCount(1)

  const reads: Route[] = []
  await page.route(SECOND_SET, (route) => route.request().method() === 'GET' ? void reads.push(route) : route.fallback())
  const sent: unknown[] = []
  await page.route('https://e-hentai.org/api.php', (route) => {
    sent.push(route.request().postDataJSON())
    return route.fulfill({ contentType: 'application/json', body: '{}' })
  })
  await page.reload()
  await reinjectUserscript(page)
  await expect.poll(() => reads.length).toBe(1)

  const row = page.locator('.eqt-taglist__row', { has: page.locator(`[title="${BLOCKED}"]`) })
  const weight = row.locator('.eqt-number-field__input')
  await expect(weight).toHaveValue('-5')
  await weight.fill('-7')
  await weight.press('Enter')
  const apply = page.getByRole('button', { name: /^套用/ })
  await apply.click()
  await expect.poll(() => reads.length).toBe(2)
  // 上次記住之後，別處把它改成了隱藏
  await reads[1]!.fulfill({
    contentType: 'text/html', body: SECOND_HTML.replace('id="taghide_33" type="checkbox"', '$& checked'),
  })
  await expect(page.locator('.eqt-toaster__item', { hasText: '已套用' })).toBeVisible()
  expect(sent).toEqual([expect.objectContaining({ tagid: 33, tagweight: '-7', taghide: 1 })])

  await reads[0]!.fulfill({ contentType: 'text/html', body: SECOND_HTML })
  await settle(page)
  await expect(weight).toHaveValue('-7')
})

test('匯入的樣本只寫一次，清除不逐本再刪一輪，再開頁也不重寫', async ({ page }) => {
  await page.addInitScript(() => {
    const writes: string[] = []
    Object.assign(window, { writes })
    for (const method of ['put', 'delete', 'clear'] as const) {
      const original = IDBObjectStore.prototype[method] as (...args: unknown[]) => IDBRequest
      Object.assign(IDBObjectStore.prototype, {
        [method](this: IDBObjectStore, ...args: unknown[]) {
          if (this.name === 'galleries') writes.push(method)
          return original.apply(this, args)
        },
      })
    }
  })
  await injectMyTagsUserscript(page)
  /** 同一個 store 的交易會排隊，空的那筆輪到時，之前送出的都寫完了 */
  const writes = async () => {
    await settle(page)
    return page.evaluate(() => new Promise<string[]>((resolve, reject) => {
      const request = indexedDB.open('eh-quick-tag-samples')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const barrier = request.result.transaction('galleries', 'readonly')
        barrier.objectStore('galleries').count()
        barrier.oncomplete = () => {
          request.result.close()
          resolve((window as unknown as { writes: string[] }).writes)
        }
      }
    }))
  }
  const tiles = page.locator('.eqt-preview__tile')
  const file = {
    name: 'samples.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'eh-quick-tag-samples', version: 1, galleries: [sample(1), sample(2)] })),
  }
  const input = page.locator('.eqt-settings__section', { has: page.locator('.eqt-settings__clear-samples') })
    .locator('input[type="file"]')

  await page.locator('.eqt-panel__btn--settings').click()
  await input.setInputFiles(file)
  await expect(tiles).toHaveCount(2)
  expect(await writes()).toEqual(['put', 'put'])

  await page.locator('.eqt-settings__clear-samples').click()
  await page.locator('.eqt-confirm__action').click()
  await expect(tiles).toHaveCount(0)
  expect(await writes()).toEqual(['put', 'put', 'clear'])

  await input.setInputFiles(file)
  await expect(tiles).toHaveCount(2)
  await page.reload()
  await reinjectUserscript(page)
  await expect(tiles).toHaveCount(2)
  expect(await writes()).toEqual([])
})
