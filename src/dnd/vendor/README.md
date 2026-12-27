# vendor/svelte-dnd-action

來源：[isaacHagoel/svelte-dnd-action](https://github.com/isaacHagoel/svelte-dnd-action) 0.9.81，
commit `063f2c52c34bcf66f4667a09d13484f463eff993`，MIT（`svelte-dnd-action/LICENSE`）。

只搬了 pointer 路徑：`pointerAction.js`、`constants.js`、`featureFlags.js` 與 `helpers/` 裡它用到的檔案。
鍵盤拖曳（`keyboardAction.js`、`helpers/aria.js`）、`action.js` 與 `wrappers/` 沒有搬；把手改由下面的 `handle` 選項處理。
這些檔案不依賴 Svelte，Vue 這邊的接法在 `../useDndZone.ts`。

## 與上游的差異

改動處都標了 `// EQT:`，對照上游時搜這個字串。

- `dndzone` 多三個選項：
  - `handle`：選擇器；按下的位置不在它裡面就不起拖，而且不攔截事件，讓外層的 zone 接手
  - `filter`：選擇器；按在它裡面就不起拖
  - `draggedElementRoot`：跟著游標的複本掛在哪個元素底下，取代原本的 `dialog` / `[popover]` / `getRootNode()` 判斷
- 有 `handle` 的 zone 不替項目設 `cursor: grab` 與 `user-select: none`
- 有 `handle` 的 zone 在把手裡的按鈕、欄位上按下也照樣起拖；上游一律不從巢狀的輸入元素起拖，
  這裡改由 `filter` 列出要留給點擊的元素
- 不收這次拖曳的 zone 不參與落點判定：上游照樣判定它們，游標底下最深的 zone 就算不收也會擋住外層收的那一個
- 被標了 `data-eqt-dnd-cover` 的浮層蓋住的 zone 不參與落點判定，浮層裡面的照常：上游只比座標，
  會把東西放進看不見的 zone
- 落點在游標移動的下一個 frame 就重新判定，移動 1px 就算數；上游每隔 `max(flipDurationMs, 100) × 1.07` ms
  輪詢一次，而且要移動 10px 才重新判定。輪詢還在，負責游標停著時的自動捲動
- 變形時抄樣式先把值全部讀完再寫：上游讀一個寫一個，每抄一個屬性就逼瀏覽器重算一次樣式
- 殘影還是同一個元素時不重新變形：上游在殘影所在的 zone 每更新一次就變形一次
- 手上的複本在判定落點之後才移動（同一個 frame 裡）：上游在 mousemove 當下就寫 transform，判定時讀位置得先重算樣式
- 游標離開所有 zone 時，殘影先留在最後經過的位置（那個 zone 標上 `data-eqt-dnd-pointer-outside`，給殘影變淡用），
  在外面停超過 1000ms 才回到原位；這段時間內進入別的 zone，就直接從最後那個 zone 拿掉。
  在外面放開時 finalize 的 trigger 仍是 `DROPPED_OUTSIDE_OF_ANY`，由 `../useDndZone.ts` 當成取消。
  上游離開時立刻把殘影放回原位，經過兩個 zone 之間的空隙時原位會冒出來又收回去

## 更新上游

拿新版的同名檔案覆蓋，再把 `// EQT:` 的改動補回去。
