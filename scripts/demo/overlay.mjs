// 注入頁面的 overlay：游標與滑鼠按鍵指示。
// CDP 送進去的滑鼠事件不會移動系統游標，錄影裡看得到的都是這裡畫的。
// 這個函式會被序列化後在頁面裡執行，不能引用外面的變數。
export function installOverlay({ cursors, cursorSize, buttons: buttonStyle }) {
  // init script 也會在 iframe 裡跑（例如 EQT 的 Glance 預覽框）；那裡再畫一顆游標就變成兩顆
  if (window !== top) return
  addEventListener('DOMContentLoaded', () => {
    const root = document.createElement('div')
    // 翻譯擴充會改寫頁面上的文字節點，按鍵上的 Left / Right 也會被翻掉
    root.setAttribute('translate', 'no')
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647'
    document.documentElement.append(root)

    const cursor = document.createElement('img')
    cursor.style.cssText = `position:fixed;left:-100px;top:-100px;width:${cursorSize}px;height:${cursorSize}px`
    root.append(cursor)
    let shape = ''
    const setShape = (name) => {
      const next = cursors[name] ? name : 'default'
      if (shape === next) return
      shape = next
      const c = cursors[next]
      const scale = cursorSize / c.width
      cursor.src = c.url
      cursor.style.marginLeft = `${-c.xhot * scale}px`
      cursor.style.marginTop = `${-c.yhot * scale}px`
    }
    setShape('default')

    const panel = document.createElement('div')
    panel.style.cssText = 'position:fixed;display:none;gap:4px;font:600 13px/1 system-ui,sans-serif'
    const key = (label, color) => {
      const el = document.createElement('div')
      el.textContent = label
      el.dataset.color = color
      el.style.cssText = `width:${buttonStyle.width}px;height:${buttonStyle.height}px;display:flex;align-items:flex-end;justify-content:center;padding-bottom:10px;box-sizing:border-box;border:2px solid ${buttonStyle.ink};border-radius:10px;transition:background .08s,color .08s,border-color .08s`
      panel.append(el)
      return el
    }
    // MouseEvent.buttons 的位元：左 1、右 2、中 4；MouseEvent.button：左 0、中 1、右 2
    const KEYS = { left: ['Left', 1, 0], middle: ['Middle', 4, 1], right: ['Right', 2, 2] }
    const keys = buttonStyle.keys.map((name) => ({ el: key(KEYS[name][0], buttonStyle[name]), bit: KEYS[name][1] }))
    const ringColor = Object.fromEntries(Object.entries(KEYS).map(([name, [, , button]]) => [button, buttonStyle[name]]))
    root.append(panel)
    const paint = (pressed) => {
      for (const { el, bit } of keys) {
        const on = pressed & bit
        el.style.background = on ? el.dataset.color : buttonStyle.paper
        el.style.color = on ? '#fff' : buttonStyle.ink
        el.style.borderColor = on ? el.dataset.color : buttonStyle.ink
      }
    }
    paint(0)
    window.__recordPlaceButtons = (x, y) => {
      panel.style.left = `${x}px`
      panel.style.top = `${y}px`
      panel.style.display = 'flex'
    }

    // 剪貼簿裡放了什麼：觀眾看不到系統剪貼簿，用一個跟著游標的標籤顯示，下一次點擊放開後淡出
    const clip = document.createElement('div')
    clip.style.cssText = `position:fixed;left:-1000px;top:-1000px;display:flex;align-items:center;gap:6px;padding:5px 9px;border-radius:7px;background:${buttonStyle.ink};color:${buttonStyle.paper};font:500 12px/1.2 ui-monospace,monospace;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.25);opacity:0;transition:opacity .25s`
    clip.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg><span></span>'
    root.append(clip)
    let clipShown = false
    const placeClip = (x, y) => {
      clip.style.left = `${x + 18}px`
      clip.style.top = `${y + 22}px`
    }
    window.__recordShowClipboard = (text) => {
      clip.querySelector('span').textContent = text
      placeClip(parseFloat(cursor.style.left), parseFloat(cursor.style.top))
      clip.style.opacity = '1'
      clipShown = true
    }

    // 全部掛在 window 的 capture 階段：比頁面自己掛在 document 上、會 stopPropagation 的監聽先拿到
    addEventListener('mousemove', (e) => {
      cursor.style.left = `${e.clientX}px`
      cursor.style.top = `${e.clientY}px`
      if (clipShown) placeClip(e.clientX, e.clientY)
      // 按住拖曳時游標形狀不跟著底下的元素換，跟真的瀏覽器一樣
      if (e.buttons) return
      const under = document.elementFromPoint(e.clientX, e.clientY)
      const css = under ? getComputedStyle(under).cursor : 'default'
      setShape(css === 'auto' ? 'default' : css)
    }, true)
    addEventListener('mousedown', (e) => {
      paint(e.buttons)
      const ring = document.createElement('div')
      ring.style.cssText = `position:fixed;left:${e.clientX - 14}px;top:${e.clientY - 14}px;width:28px;height:28px;border-radius:50%;border:3px solid ${ringColor[e.button]};transition:transform .35s,opacity .35s`
      root.append(ring)
      requestAnimationFrame(() => {
        ring.style.transform = 'scale(1.8)'
        ring.style.opacity = '0'
      })
      setTimeout(() => ring.remove(), 400)
    }, true)
    addEventListener('mouseup', (e) => {
      paint(e.buttons)
      if (!clipShown) return
      clipShown = false
      setTimeout(() => { clip.style.opacity = '0' }, 600)
    }, true)
  })
}
