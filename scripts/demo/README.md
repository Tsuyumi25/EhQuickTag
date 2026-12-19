# 示範錄影

用真的 Chrome 照劇本操作 EQT，輸出 README 用的 GIF 與 MP4。

頁面、Tampermonkey、EVR、EQT 和登入狀態都是真的，只有游標和按鍵指示是畫上去的。
CDP 送進頁面的滑鼠事件不會移動系統游標，錄影裡看得到的都只能自己畫。

## 流程

```
pnpm dev                          EQT 的 dev server；錄影時跑的是工作區的程式碼
pnpm demo:chrome:headless         錄影用的無視窗 Chrome（帶 CDP port）；pnpm demo:chrome 開有視窗的，第一次設定用
pnpm demo:record <劇本>           接上去照劇本操作，CDP screencast 錄下每張有變化的畫面
                                  → scripts/demo/out/<劇本>/frames/、frames.txt、crop.json
pnpm demo:render <劇本>           ffmpeg 組回影片、裁切，gifski 輸出 GIF
                                  → scripts/demo/out/<劇本>/demo.mp4、demo.gif、contact.png（一秒一格，檢查用）
```

指令都在 `nix develop` 裡跑，裡面有 ffmpeg 和 gifski。

## 第一次設定

1. `pnpm demo:cursors`：把系統的 Bibata-Modern-Ice 游標轉成 `scripts/demo/assets/cursors.json`。
   換主題就傳目錄進去：`pnpm demo:cursors /path/to/icons/<主題>`
2. `pnpm demo:chrome`，在開出來的視窗裡：
   - 從 Chrome Web Store 安裝 Tampermonkey，到 `chrome://extensions` 打開它的「允許使用者指令碼」。
     MV3 的 Chrome 沒開這個，腳本一個都不會跑
   - 安裝 EVR，執行順序排到最前面
   - `pnpm dev` 之後安裝它印出的 `http://127.0.0.1:5173/__vite-plugin-monkey.install.user.js`。
     loader 的 `@grant`／`@connect` 停在安裝當下的版本，EQT 用到新的 GM API 之後要重開這個網址按 Update
   - 在 EQT 的設定裡把語言設成 English
   - 登入 E-Hentai

profile 放在 `~/.local/share/eqt-demo-chrome`，跟日常用的 Chrome 分開。
Chrome 136 起 `--remote-debugging-port` 對預設 profile 無效，一定要用另一個 `--user-data-dir`。

## 寫劇本

一支劇本是 `scripts/demo/scenarios/<名稱>.mjs`，default export：

| 欄位 | 用途 |
|---|---|
| `url` | 要錄的頁面 |
| `frame` | 裁切的區塊（CSS selector，給一串就取聯集），按鍵指示接在它右邊；劇本途中區塊長高的話，裁切會取錄影前後的聯集。給 `'viewport'` 就錄整個視窗，給開錄後才出現的浮層用 |
| `cursorStart` | 開錄時游標的位置 `[x, y]`，CSS px；錄完游標會回到這裡，GIF 循環才接得上 |
| `viewport` | 覆蓋預設的 `{ width: 1500, height: 760, deviceScaleFactor: 2 }` |
| `buttons` | 覆蓋按鍵指示的樣式；用到中鍵就給 `{ keys: ['left', 'middle', 'right'] }` |
| `css` | 錄影期間加進頁面（含 iframe）的樣式，例如把成人封面打碼 |
| `gifScale` | GIF 寬度是裁切範圍 CSS px 的幾倍，預設 1.6；錄整個視窗時調小 |
| `permissions` | 錄影期間要先給頁面的權限；結束後設回原本的狀態 |
| `ready(actor)` | 開錄前的檢查，例如等元素出現、確認介面是英文 |
| `play(actor)` | 劇本本體 |
| `teardown(actor)` | 錄完或出錯時都會跑，把劇本改過的設定、草稿還原 |

`actor` 的動作在 `actor.mjs`，目標都可以給 selector 或 `{ x, y }`：

| 動作 | 用途 |
|---|---|
| `click(target)` | 移過去按一下；`button: 'right'`／`'middle'` 換鍵 |
| `pressFor(target, ms)` | 按住 `ms` 毫秒再放，給按住會連發的按鈕 |
| `drag(from, to)` | 在 `from` 按住、沿著穿過每個 `to` 的曲線拖過去放開；`tension: 1` 走折線 |
| `hover(target)` | 移過去停著，不按 |
| `type(text)` / `key(name)` | 打字到有焦點的輸入框／按一個鍵 |
| `wheel(dy)` | 在游標位置轉滾輪 |
| `setClipboard(text)` | 讓頁面讀剪貼簿時拿到 `text`，畫面上在游標旁顯示內容，下一次點擊放開後淡出（`label` 可以換顯示的字） |
| `waitFor(selector)` / `waitUntil(fn)` / `wait(ms)` | 等元素出現／等條件成立／等固定時間，不動游標 |
| `at(selector, fx, fy)` | 元素裡的相對位置（0–1），例如滑桿的 80% 處 |

移動都可以給 `via`（途中經過的點，繞開 hover 會跳出東西的元素）和 `bow`（往哪側彎，0 是直線）。
`hold` 是做完之後停多久（ms）。停頓、拖曳速度這類節奏集中在 `PACE`，路徑與時間的算法在 `motion.mjs`。

```js
async play(actor) {
  await actor.click(chip('parody:some parody'), { hold: 1100 })
  await actor.click(chip('character:a'), { button: 'right' })
  await actor.setClipboard('https://e-hentai.org/g/<gid>/<token>/')
  await actor.click('.eqt-gallery-actions__split-btn--import', { hold: 0 })
  await actor.waitFor(chip('character:imported'))
  await actor.drag(chip('character:a'), [chip('character:c'), chip('character:d')], { hold: 2500 })
}
```

## 錄出來的東西會帶著帳號的資料

錄的是登入後的真實頁面，帳號裡的 My Tags 配色、權重都會出現在畫面上。
劇本裡的投票、寫 My Tags 這類動作也會用這個帳號真的送出去。

## 處理過的坑

- **瀏覽器縮放**：profile 會記住每個網站的縮放，CSS px 跟著縮，E-Hentai 會換成窄版排版。
  `record` 會量出縮放倍率，把寬高乘回去、DPR 除回去，`innerWidth` 和 frame 尺寸才固定。
- **screencast 尺寸**：不給 `maxWidth`／`maxHeight` 時 Chrome 會自己縮小 frame；
  裁切範圍記 CSS px，`render` 再照實際的 frame 寬度換算。
- **中途出錯**：`record` 會收掉自己開的分頁，使用者手動開的分頁不碰。
- **剪貼簿**：GNOME 沒有 wlr-data-control，`wl-copy`／`wl-paste` 要搶到鍵盤焦點才會動，錄影時會卡住；
  Wayland 下沒有焦點的 Chrome 呼叫 `navigator.clipboard.writeText` 也會回成功、實際什麼都沒寫。
  EQT 的 dev loader 把程式載進頁面本身的 JS 環境，所以 `setClipboard` 直接在頁面裡換掉 `navigator.clipboard`，不碰系統剪貼簿。
- **游標**：不用 Playwright `mouse.move` 的 `steps`，它每一步都等一次 CDP 來回，移動多久取決於延遲。
  `motion.mjs` 每 1/60 秒照時鐘算出該在的位置再送出；Chrome 本來就把同一幀裡的 mousemove 合併，送更密也沒用。
- **權限**：只用 `Browser.setPermission` 改劇本宣告的那幾個，結束時設回原本的狀態。
  `Browser.resetPermissions` 會把 profile 裡所有網站給過的權限一起清掉。
- **視窗被縮小或蓋住**：Wayland 的 compositor 不再給看不到的視窗 frame callback，頁面停止重繪，
  screencast 不出新的 frame，Playwright 的 click 也卡在等元素 stable。所以錄影用 `--headless=new`，
  同一個 profile 的 Tampermonkey 照樣會跑。headless 的 screencast 不管模擬的 DPR，frame 寬度等於模擬的視窗寬度，
  要加 `--force-device-scale-factor=2` 才錄得到 2 倍的畫面；`pnpm demo:chrome:headless` 兩個都帶了。
- **區域網路存取**：dev loader 從 e-hentai.org 載 `127.0.0.1:5173`，Chrome 157 把權限拆成 `loopback-network` 後，
  這個 profile 查到的是 `denied`、不跳詢問，`Browser.setPermission` 也沒生效。`chrome.mjs` 帶
  `--disable-features=LocalNetworkAccessChecks` 關掉檢查。
- **舊的 dev loader**：`@grant` 少了新 API 時，EQT 拿不到 `GM_*`，退回 `localStorage` 存設定，
  語言之類的設定看起來像被重設，`GM_registerMenuCommand is not a function` 也會一直報錯。重裝 loader 就好。
