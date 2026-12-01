// 圖庫頁的搜尋預覽框載入的是真正的 EH 頁面，header 沒有 @noframes，所以我們的腳本也會注入框內。
// 認框靠 window.name：它跟著瀏覽環境走，框內點進圖庫、再翻頁都還是同一個值；
// 拿 window.top 比對的話，別人把 EH 嵌進 iframe 時也會被當成預覽框
export const GLANCE_FRAME_NAME = 'eqt-glance'
export const inGlanceFrame = window.name === GLANCE_FRAME_NAME

// 腳本自己的站內連結：框外開新分頁；預覽框裡跟 EH 原本的連結一樣在框裡換頁。
// 兩邊的中鍵都還是瀏覽器自己的背景新分頁，target 改不到它
export const siteLinkTarget = inGlanceFrame ? '_self' : '_blank'

export const GLANCE_CLOSE_MESSAGE = 'eqt-glance:close'

/** 框內呼叫。點過框裡之後焦點留在框內，按鍵送不到框外，Esc 要自己轉出去 */
export function forwardGlanceEscape(): void {
  window.addEventListener('keydown', (event) => {
    // 框內別的腳本已經拿 Esc 關了自己的東西，就不再連預覽框一起關
    if (event.key !== 'Escape' || event.defaultPrevented) return
    window.parent.postMessage(GLANCE_CLOSE_MESSAGE, location.origin)
  })
}

const USER_SCROLL_EVENTS = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const
// 標籤列掛上之後，譯名、歷史陸續載入還會再長高幾次；過了這段時間還在變高的，多半是使用者自己展開了什麼
const SETTLE_MS = 5000

/**
 * 框內的搜尋頁：標籤列晚一拍才長出來，會把結果列表往下擠。框是拿來看結果的，
 * 所以 grower 每次長高都把列表（.itg，縮圖、列表各種顯示模式都是這個 class）重新對齊到框頂，
 * 直到使用者自己捲動或點了頁面、或是過了 SETTLE_MS 為止。只捲框自己的 window，scrollIntoView 會連外層頁面一起捲
 */
export function keepResultsInView(grower: HTMLElement): void {
  const list = document.querySelector<HTMLElement>('.itg')
  if (!list) return
  const observer = new ResizeObserver(() => {
    window.scrollTo({ top: list.getBoundingClientRect().top + window.scrollY })
  })
  observer.observe(grower)
  const timer = setTimeout(stop, SETTLE_MS)
  function stop(): void {
    clearTimeout(timer)
    observer.disconnect()
    for (const name of USER_SCROLL_EVENTS) window.removeEventListener(name, stop, true)
  }
  for (const name of USER_SCROLL_EVENTS) window.addEventListener(name, stop, { capture: true, passive: true })
}
