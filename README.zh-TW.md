# EhQuickTag

[English](README.md) | [Sleazy Fork](https://sleazyfork.org/zh-TW/scripts/578820-eh-quick-tag)

E-Hentai / ExHentai 快捷標籤搜尋（自訂配置、多語搜尋）、視覺化搜尋條件 & 搜尋歷史、圖庫標籤顯示顏色 & 批次投票、My Tags 視覺管理（批次編輯、過濾效果預覽）

## 示範

快捷標籤列
<img width="1492" height="727" alt="快捷標籤列" src="https://github.com/user-attachments/assets/6781c71a-4f05-44d5-8d0f-2af6274214bf" />

編輯模式
<img width="1320" height="616" alt="編輯模式" src="https://github.com/user-attachments/assets/2a390df7-a2b1-45fc-83c7-b590a3cff772" />

圖庫列表強化
<img width="1536" height="864" alt="圖庫列表強化" src="https://github.com/user-attachments/assets/7727ef55-3f1c-40d7-93af-6ed968a56b22" />

Gallery Tagging Enhancer
<img width="1432" height="554" alt="Gallery Tagging Enhancer" src="https://github.com/user-attachments/assets/46276437-0e02-4f40-90f5-752c264dd3f4" />

My Tags Enhancer
<img width="1592" height="1018" alt="My Tags Enhancer" src="https://github.com/user-attachments/assets/55c97664-a004-4a55-8ffb-0992d57ef14f" />

## 功能

- [x] 快捷標籤列
  - [x] Include、OR、Exclude 搜尋狀態切換
  - [x] 標籤行、分隔線與跨行拖曳
  - [x] 分隔線文字、線型、位置、尺寸與對齊
  - [x] 可拖曳調寬、跨行吸附的行內間隔與彈簧
  - [x] EH 搜尋語法編輯器
  - [x] 收藏頁內依目前分類搜尋
- [x] 連結按鈕
  - [x] 以分類、關鍵字與進階選項組出 EH 搜尋網址
  - [x] 一鍵帶入當前頁面的搜尋條件
  - [x] 自動跟隨當前表 / 裡站的連結
- [x] 搜尋面板
  - [x] 視覺化目前搜尋條件
  - [x] 跨頁搜尋歷史
  - [x] 將搜尋條件拖回快捷標籤列
- [x] 標籤資料
  - [x] [EhTagTranslation/Database](https://github.com/EhTagTranslation/Database) 繁中、簡中、日文與英文標籤搜尋
  - [x] 依全站 Gallery 數量排序的標籤建議
  - [x] Gallery 頁的 [ehwiki](https://ehwiki.org/) 中英文標籤定義
  - [x] OpenCC 繁簡顯示轉換
- [x] Gallery Tagging Enhancer
  - [x] 左鍵、右鍵與拖曳選取
  - [x] 批次投票與批次搜尋
  - [x] 內嵌新增標籤 picker
  - [x] 圖庫標籤顯示 My Tags 個人顏色與分數
  - [x] 將選取的圖庫標籤帶到 My Tags 檢視與編輯
  - [x] 在圖庫頁直接新增、關注或修改 My Tags
  - [x] 從其他圖庫導入標籤候選
  - [x] Gallery Tagging Wiki 快捷連結
  - [x] 在多頁檢視器（MPV）裡打標籤
- [x] My Tags Enhancer
  - [x] 以圖庫樣本即時預覽過濾效果
  - [x] 標記「該擋／該留」
  - [x] 跨標籤集集中檢視與批次整理標籤
- [x] 圖庫列表強化（需要 [Eh View Refined](https://github.com/Tsuyumi25/EhViewRefined)）
  - [x] 列表頁顯示完整標籤與 My Tags 個人顏色、分數
  - [x] 左鍵、右鍵與拖曳多選，以及收集選取的 Dock
  - [x] 在 Dock 上直接新增、關注或修改 My Tags
  - [x] 依標籤、分類、上傳者、星數與頁數比對的圖庫規則
  - [x] AND / OR 群組視覺化組合或表達式
  - [x] 規則動作：顏色、淡化、模糊、馬賽克、刪除線、文字樣式、標題前綴、隱藏
  - [x] 編輯規則時在列表上即時預覽
- [x] 個人化
  - [x] 多組獨立標籤配置
  - [x] 標籤組排序、改名、回收桶與 JSON 編輯器
  - [x] 行與按鈕顏色
  - [x] 按鈕樣式與自訂字體
  - [x] 標籤列與 Gallery 雙擊動作
  - [x] E-Hentai 與 ExHentai
  - [x] 繁體中文、簡體中文、英文、日文與韓文介面

## 安裝

需要 [Tampermonkey](https://www.tampermonkey.net/) 或相容的 userscript 管理器。圖庫列表強化另外需要 [Eh View Refined](https://sleazyfork.org/scripts/601247-eh-view-refined)，並把它放在腳本執行順序的最前方。

- [x] [Sleazy Fork](https://sleazyfork.org/zh-TW/scripts/578820-eh-quick-tag)
- [x] [GitHub Releases](https://github.com/Tsuyumi25/EhQuickTag/releases)

## 開發

```bash
git clone https://github.com/Tsuyumi25/EhQuickTag.git
cd EhQuickTag
pnpm install
pnpm dev       # 啟動 dev server，瀏覽器會自動安裝開發用 userscript
pnpm build     # 產出 dist/eh-quick-tag.user.js
```

## 技術棧

- TypeScript + Vue 3 + Vite
- [vite-plugin-monkey](https://github.com/lisonge/vite-plugin-monkey)
- [svelte-dnd-action](https://github.com/isaacHagoel/svelte-dnd-action)（MIT）的拖曳核心，搬進 `src/dnd/vendor/`

## 致謝

- [EhTagTranslation/Database](https://github.com/EhTagTranslation/Database) — 標籤中文翻譯資料庫（CC BY-NC-SA 3.0）
- [e-hentaidb.com](https://e-hentaidb.com/tag/) — 日文標籤譯名（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)），只保留有翻譯的條目
- [E(x)Hentai Japanese tag](https://sleazyfork.org/scripts/391216)（Nu）— 日文標籤譯名（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)），只保留有翻譯的條目
- [EHWiki](https://ehwiki.org/) — 標籤定義、作品與角色日文譯名（[GFDL 1.2+](https://ehwiki.org/wiki/EHWiki:Copyrights)）
- [project-violet/tag-info](https://github.com/project-violet/tag-info) — 韓文標籤譯名（Unlicense）
- [EhPanda-Team/ehpanda-tag-database](https://github.com/EhPanda-Team/ehpanda-tag-database) — 日韓譯名對齊 EhTagTranslation 標籤，每週在 `data` 分支重建
- [EhTagTranslation/EhSyringe](https://github.com/EhTagTranslation/EhSyringe) — 搜尋排序權重邏輯參考（MIT）
- [BYVoid/OpenCC](https://github.com/BYVoid/OpenCC) — 繁簡轉換字表資料（Apache-2.0）
- [URenko/e-hentai-db](https://github.com/URenko/e-hentai-db) — EH metadata nightly SQLite（本 repo tag count 的資料源）

## 靈感來源

- [Add button on exhentai searchbox](https://sleazyfork.org/scripts/454282)
- [ExAdvancedSearchMemo](https://sleazyfork.org/scripts/454209)
- [Lolicon E-Hentai/ExHentai Enhancer](https://sleazyfork.org/scripts/516145)
- [EH Gallery Quick Tag Voting](https://sleazyfork.org/scripts/16450)
- [sk2589822/Exhentai-Enhancer](https://github.com/sk2589822/Exhentai-Enhancer) — 技術棧參考
- [mokurin000/e-hentai-tag-count](https://github.com/mokurin000/e-hentai-tag-count)

## 授權

MIT
