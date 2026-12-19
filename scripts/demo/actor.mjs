import { bowed, followPath, moveDuration, through } from './motion.mjs'

// 劇本用的動作。節奏集中在這裡，劇本只寫「對哪個元素做什麼」
export const PACE = {
  // 游標到了目標先停一下再按，觀眾的眼睛才跟得上
  settle: 350,
  press: 90,
  dragHold: 200,
  after: 600,
  // 拖曳的巡航速度（CSS px/s）與起步、停下的加減速時間
  dragSpeed: 800,
  dragRamp: 200,
  // 拖曳路徑在轉折點的圓滑程度：1 是折線，0 是完整的曲線
  dragTension: 0.4,
  typeDelay: 70,
}

export function createActor(page) {
  // Playwright 不公開滑鼠目前的位置，自己記
  let pos = { x: 0, y: 0 }
  let home = pos
  const send = async (p) => {
    pos = p
    await page.mouse.move(p.x, p.y)
  }

  async function box(selector) {
    const rect = await page.locator(selector).first().boundingBox()
    if (!rect) throw new Error(`not on screen: ${selector}`)
    return { ...rect, right: rect.x + rect.width, bottom: rect.y + rect.height }
  }

  /** selector 取元素中心；也可以直接給 { x, y }（CSS px），用來繞過不想經過的元素 */
  async function center(target) {
    if (typeof target !== 'string') return target
    const rect = await box(target)
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  }

  /** 元素裡的相對位置，fx／fy 是 0–1，例如滑桿的 80% 處 */
  async function at(selector, fx, fy = 0.5) {
    const rect = await box(selector)
    return { x: rect.x + rect.width * fx, y: rect.y + rect.height * fy }
  }

  // Fitts 的目標寬度取元素較短的一邊；座標點當成一顆小按鈕
  const targetWidth = async (target) => {
    if (typeof target !== 'string') return 24
    const rect = await box(target)
    return Math.min(rect.width, rect.height)
  }

  /**
   * 移到目標。via 是途中要經過的點（繞開 hover 會跳出東西的元素）；
   * bow 是路徑往哪邊彎：1／-1 兩側，0 直線
   */
  async function moveTo(target, { via = [], bow = 1 } = {}) {
    const to = await center(target)
    const points = [pos, ...(await Promise.all(via.map(center))), to]
    const path = points.length === 2 ? bowed(points, { bow }) : through(points, PACE.dragTension)
    await followPath(send, path, moveDuration(path.length, await targetWidth(target)))
    await page.waitForTimeout(PACE.settle)
  }

  async function press(target, { button = 'left', via, bow, duration = PACE.press, hold = PACE.after }) {
    await moveTo(target, { via, bow })
    await page.mouse.down({ button })
    await page.waitForTimeout(duration)
    await page.mouse.up({ button })
    await page.waitForTimeout(hold)
  }

  return {
    page,
    wait: (ms) => page.waitForTimeout(ms),
    box,
    center,
    at,

    /** 開錄前把游標放到起點；錄影結束時 home() 會回到這裡，GIF 循環才接得上 */
    async place(point) {
      home = point
      await send(point)
    },
    home: () => moveTo(home),
    /** 換頁後 overlay 是重新裝的，游標要等下一次 mousemove 才畫得出來：在原地再送一次 */
    redraw: () => send(pos),

    async hover(target, { via, bow, hold = PACE.after } = {}) {
      await moveTo(target, { via, bow })
      await page.waitForTimeout(hold)
    },

    click: (target, options = {}) => press(target, options),

    /** 按住不放 duration 毫秒，給按住會連發的按鈕用（例如數字欄的 −／+） */
    pressFor: (target, duration, options = {}) => press(target, { ...options, duration }),

    /**
     * 在 from 按住，沿著穿過每個 to 的曲線拖過去再放開；to 可以是一串 selector 或 { x, y }。
     * 拖曳選取會選到游標經過的每一顆，不想選的要用座標繞開；tension 1 讓那一段走直線。
     * nudge：到了之後再追兩次終點現在的位置、左右偏 2 px。svelte-dnd 只在游標移動時重算落點，
     * 拖過別的項目時版面會讓位，停住不動就放在舊的落點上
     */
    async drag(from, to, { button = 'left', hold = PACE.after, tension = PACE.dragTension, speed = PACE.dragSpeed, nudge = false } = {}) {
      await moveTo(from)
      const targets = [to].flat()
      const points = [pos, ...(await Promise.all(targets.map(center)))]
      const path = through(points, tension)
      await page.mouse.down({ button })
      await page.waitForTimeout(PACE.dragHold)
      await followPath(send, path, { speed, ramp: PACE.dragRamp })
      if (nudge) {
        for (const dx of [2, -2]) {
          const end = await center(targets.at(-1))
          await send({ x: end.x + dx, y: end.y })
          await page.waitForTimeout(200)
        }
      }
      await page.waitForTimeout(PACE.dragHold)
      await page.mouse.up({ button })
      await page.waitForTimeout(hold)
    },

    /** 在目前位置轉滾輪，dy 正值往下 */
    async wheel(dy, { hold = PACE.after } = {}) {
      await page.mouse.wheel(0, dy)
      await page.waitForTimeout(hold)
    },

    /** 打字到目前有焦點的輸入框；中日韓文字也照字送 */
    async type(text, { delay = PACE.typeDelay, hold = PACE.after } = {}) {
      await page.keyboard.type(text, { delay })
      await page.waitForTimeout(hold)
    },

    async key(name, { hold = PACE.after } = {}) {
      await page.keyboard.press(name)
      await page.waitForTimeout(hold)
    },

    /**
     * 讓頁面讀剪貼簿時拿到 text，畫面上在游標旁顯示內容，下一次點擊放開後淡出。
     * 不碰系統剪貼簿：GNOME 沒有 wlr-data-control，wl-copy／wl-paste 要搶到鍵盤焦點才會動，錄影時會卡住。
     * EQT 的 dev loader 把程式載進頁面本身的 JS 環境，所以從這裡換掉 navigator.clipboard 它就讀得到
     */
    async setClipboard(text, { label = text.replace(/^https?:\/\//, ''), hold = PACE.after } = {}) {
      await page.evaluate(([value, shown]) => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => value } })
        window.__recordShowClipboard(shown)
      }, [text, label])
      await page.waitForTimeout(hold)
    },

    /** 等某個元素出現，例如導入後的候選 chip */
    waitFor: (selector) => page.locator(selector).first().waitFor(),
    /** 等頁面上的條件成立，例如計數變了、抓取結束 */
    waitUntil: (fn, arg) => page.waitForFunction(fn, arg),
  }
}
