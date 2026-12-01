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
