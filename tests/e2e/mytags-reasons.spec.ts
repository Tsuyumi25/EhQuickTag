import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { injectMyTagsUserscript, reinjectUserscript } from './helpers'

const LONG = 'parody:sample tag with a name far too long for one cover'

test('過濾預覽的每一格列出影響最大的三顆，名稱再長分數也看得到，點了就選中那顆', async ({ page }) => {
  const sample = {
    gid: 1, token: '0123456789', title: 'sample', category: 'Misc', thumb: '',
    tags: ['character:plain-sample', 'female:negative-sample', LONG, 'male:positive-sample', 'other:unlisted'],
  }
  await page.addInitScript((value) => {
    localStorage.setItem(`eqt-test:eqt_mytags_gallery~0:${value.gid}`, JSON.stringify(JSON.stringify({ schema: 2, value })))
  }, sample)
  await injectMyTagsUserscript(page)
  const fixture = readFileSync(new URL('../fixtures/eh-mytags.html', import.meta.url), 'utf-8')
    .replace('title="parody:hidden-sample"', `title="${LONG}"`)
    .replace('id="tagweight_3" type="text" value="-5"', 'id="tagweight_3" type="text" value="-99"')
    .replace('id="taghide_3" type="checkbox" checked', 'id="taghide_3" type="checkbox"')
  await page.route('https://e-hentai.org/mytags', route => route.request().method() === 'GET'
    ? route.fulfill({ contentType: 'text/html', body: fixture }) : route.fallback())
  await page.reload()
  await reinjectUserscript(page)

  const tile = page.locator('.eqt-preview__tile')
  const reasons = tile.locator('.eqt-preview__reasons .eqt-gallery-chip')
  await expect(reasons.locator('.eqt-gallery-chip__weight')).toHaveText(['-99', '-20', '+10'])

  const long = reasons.first()
  expect(await long.locator('.eqt-gallery-chip__name').evaluate(name => name.scrollWidth > name.clientWidth)).toBe(true)
  const tileBox = (await tile.boundingBox())!
  const weightBox = (await long.locator('.eqt-gallery-chip__weight').boundingBox())!
  expect(weightBox.x + weightBox.width).toBeLessThanOrEqual(tileBox.x + tileBox.width)

  await long.getByRole('button').click()
  await expect(page.locator('.eqt-taglist__row--on .eqt-taglist__chip')).toHaveAttribute('title', LONG)
})
