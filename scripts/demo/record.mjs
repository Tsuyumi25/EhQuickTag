// 接上錄影專用的 Chrome，照 scenarios/<名稱>.mjs 的劇本操作，用 CDP screencast 錄下每一張有變化的畫面。
// 用法：pnpm demo:record <劇本名稱>；產出 out/<劇本名稱>/ 底下的 frames/、frames.txt 與 crop.json，接著 pnpm demo:render <劇本名稱>
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { CDP_URL, CURSORS_FILE, OUT_DIR } from './config.mjs'
import { createActor } from './actor.mjs'
import { installOverlay } from './overlay.mjs'

const DEFAULTS = {
  viewport: { width: 1500, height: 760, deviceScaleFactor: 2 },
  cursorSize: 24,
  padding: 8,
  // keys 是要畫的按鍵；劇本用到中鍵就給 ['left', 'middle', 'right']
  buttons: { width: 56, height: 72, gap: 20, ink: '#5c0d11', paper: '#edebdf', left: '#3e63dd', middle: '#d6a000', right: '#e5484d', keys: ['left', 'right'] },
}

const name = process.argv[2]
if (!name) throw new Error('usage: pnpm demo:record <scenario>')
const scenario = (await import(new URL(`./scenarios/${name}.mjs`, import.meta.url))).default
const viewport = { ...DEFAULTS.viewport, ...scenario.viewport }
const buttons = { ...DEFAULTS.buttons, ...scenario.buttons }
const cursors = JSON.parse(await readFile(CURSORS_FILE, 'utf8').catch(() => {
  throw new Error(`${CURSORS_FILE} is missing; run pnpm demo:cursors first`)
}))
const out = join(OUT_DIR, name)

const browser = await chromium.connectOverCDP(CDP_URL)
const context = browser.contexts()[0]
const page = await context.newPage()
const browserCdp = await browser.newBrowserCDPSession()
const origin = new URL(scenario.url).origin
let restorePermissions = async () => {}
let actor
// 結束或中途出錯都要放回權限、收掉自己開的分頁；使用者自己開的分頁一律不碰
async function cleanup() {
  if (scenario.teardown && actor) await scenario.teardown(actor).catch((error) => console.error('teardown failed:', error))
  await restorePermissions().catch(() => {})
  await page.close().catch(() => {})
}
const bail = async (error) => {
  console.error(error)
  await cleanup()
  process.exit(1)
}
process.on('uncaughtException', bail)
process.on('unhandledRejection', bail)

const cdp = await context.newCDPSession(page)
const emulate = (zoom) => cdp.send('Emulation.setDeviceMetricsOverride', {
  width: Math.round(viewport.width * zoom),
  height: Math.round(viewport.height * zoom),
  deviceScaleFactor: viewport.deviceScaleFactor / zoom,
  mobile: false,
})
await emulate(1)
await page.addInitScript(installOverlay, { cursors, cursorSize: DEFAULTS.cursorSize, buttons })
// 劇本要遮掉的東西（例如成人封面）。iframe 裡也套，Glance 預覽框裡的搜尋結果才遮得到
if (scenario.css) {
  await page.addInitScript((css) => {
    addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = css
      document.head.append(style)
    })
  }, scenario.css)
}
await page.goto(scenario.url)

// 劇本要讀剪貼簿時，錄影中跳出權限詢問會卡住。先記下原本的狀態，結束時設回去；
// 不用 Browser.resetPermissions，它會連使用者在這個 profile 給過的其他權限一起清掉
if (scenario.permissions?.length) {
  const before = await page.evaluate((names) => Promise.all(names.map((name) =>
    navigator.permissions.query({ name }).then((s) => s.state, () => 'prompt'))), scenario.permissions)
  const set = (name, setting) => browserCdp.send('Browser.setPermission', { permission: { name }, setting, origin })
  for (const name of scenario.permissions) await set(name, 'granted')
  restorePermissions = async () => {
    for (const [i, name] of scenario.permissions.entries()) await set(name, before[i])
  }
}

// profile 會記住每個網站的瀏覽器縮放，CSS px 跟著縮、站方可能換成窄版排版。
// 把縮放乘回寬高、除回 DPR，innerWidth 與 frame 尺寸才固定
const zoom = await page.evaluate((dsf) => devicePixelRatio / dsf, viewport.deviceScaleFactor)
if (Math.abs(zoom - 1) > 0.01) {
  await emulate(zoom)
  await page.waitForFunction((width) => Math.abs(innerWidth - width) <= 2, viewport.width)
}

actor = createActor(page)
await scenario.ready(actor)

// 裁切範圍：劇本指定的區塊（一串 selector 就取聯集），右邊再接按鍵指示。區塊在劇本中途可能長高，錄完再量一次取聯集。
// frame 給 'viewport' 就錄整個視窗，按鍵指示縮進右上角；開錄後才出現的浮層（Dock、整頁的面板）要用這個
const keysWidth = buttons.width * buttons.keys.length + 4 * (buttons.keys.length - 1)
const measure = () => page.evaluate(({ selectors, padding, buttons, keysWidth }) => {
  if (selectors[0] === 'viewport') {
    const x = innerWidth - keysWidth - padding
    return { x: 0, y: 0, width: innerWidth, bottom: innerHeight, buttons: [x, padding] }
  }
  const rects = selectors.map((selector) => {
    const rect = document.querySelector(selector)?.getBoundingClientRect()
    if (!rect) throw new Error(`frame selector not found: ${selector}`)
    return rect
  })
  const frame = {
    left: Math.min(...rects.map((r) => r.left)),
    top: Math.min(...rects.map((r) => r.top)),
    right: Math.max(...rects.map((r) => r.right)),
    bottom: Math.max(...rects.map((r) => r.bottom)),
  }
  const x = frame.right + buttons.gap
  const left = frame.left - padding
  return {
    x: left,
    y: Math.max(0, frame.top - padding),
    width: x + keysWidth + padding - left,
    bottom: Math.min(innerHeight, frame.bottom + padding),
    buttons: [x, frame.top + 24],
  }
}, { selectors: [scenario.frame].flat(), padding: DEFAULTS.padding, buttons, keysWidth })
const start = await measure()
await page.evaluate(([x, y]) => window.__recordPlaceButtons(x, y), start.buttons)
// 劇本途中換頁（例如按下搜尋）：新頁面的 overlay 從頭裝起，按鍵指示要重新放、游標要在原地重畫
page.on('load', () => {
  page.evaluate(([x, y]) => window.__recordPlaceButtons(x, y), start.buttons).then(() => actor.redraw()).catch(() => {})
})
await actor.place(scenario.cursorStart ? { x: scenario.cursorStart[0], y: scenario.cursorStart[1] } : { x: viewport.width / 2, y: viewport.height / 2 })
await page.waitForTimeout(800)

await rm(out, { recursive: true, force: true })
await mkdir(join(out, 'frames'), { recursive: true })
const frames = []
const pending = []
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  const file = join(out, 'frames', `${String(frames.length).padStart(5, '0')}.jpg`)
  frames.push({ file, time: metadata.timestamp })
  pending.push(writeFile(file, Buffer.from(data, 'base64')))
  cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
})
// 不給上限的話 Chrome 會自己縮小 frame
await cdp.send('Page.startScreencast', {
  format: 'jpeg',
  quality: 92,
  maxWidth: viewport.width * viewport.deviceScaleFactor,
  maxHeight: viewport.height * viewport.deviceScaleFactor,
})
await page.waitForTimeout(600)

await scenario.play(actor)
// 游標回到起點再停錄，GIF 循環回開頭時才不會瞬移
await actor.home()
await page.waitForTimeout(300)

await cdp.send('Page.stopScreencast')
await Promise.all(pending)
const end = await measure()
const crop = { x: start.x, y: start.y, width: start.width, height: Math.max(start.bottom, end.bottom) - start.y }
await cleanup()
await browser.close()

// screencast 只在畫面有變化時送 frame；concat demuxer 讓每張停到下一張出現為止
const lines = frames.flatMap((frame, i) => {
  const next = frames[i + 1]?.time ?? frame.time + 0.5
  return [`file '${frame.file}'`, `duration ${(next - frame.time).toFixed(3)}`]
})
lines.push(`file '${frames.at(-1).file}'`)
await writeFile(join(out, 'frames.txt'), `${lines.join('\n')}\n`)
// 裁切範圍記 CSS px，轉檔時再照實際的 frame 寬度換算；gifScale 讓整個視窗這種大裁切換一個比較小的倍率
await writeFile(join(out, 'crop.json'), JSON.stringify({ ...crop, viewportWidth: viewport.width, gifScale: scenario.gifScale }))
console.log(`${frames.length} frames → ${out}`)
