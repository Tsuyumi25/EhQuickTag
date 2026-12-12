[繁體中文](README.zh-TW.md) | [Sleazy Fork](https://sleazyfork.org/zh-TW/scripts/578820-eh-quick-tag)

E-Hentai / ExHentai quick tag search (custom profiles, multilingual search), visual search filters & search history, gallery tag colors & batch voting, visual My Tags management (batch editing, filter previews)

[tag-bar-and-search-panel.webm](https://github.com/user-attachments/assets/f3db2250-dc81-4e15-b50c-1555502debbb)

[gallery-tagging.webm](https://github.com/user-attachments/assets/77448a48-2d9c-485c-aa8c-81d14e806e95)

## Screenshots

Normal mode
<img width="1857" height="1295" alt="Normal mode" src="https://github.com/user-attachments/assets/a60eddbb-692d-4620-9411-99c66ad221a1" />

Edit mode
<img width="2232" height="1226" alt="Edit mode" src="https://github.com/user-attachments/assets/caba3961-3067-48fa-b2f5-aa203dfac410" />

Tag editor
<img width="2078" height="992" alt="Tag editor" src="https://github.com/user-attachments/assets/16f28de7-dd27-4d94-a4ff-468234c795af" />

Link button editor
<img width="2067" height="1272" alt="Link button editor" src="https://github.com/user-attachments/assets/d2bbc76a-615b-42a4-872e-9fa6b219d898" />

Tag browser
<img width="2366" height="2008" alt="Tag browser" src="https://github.com/user-attachments/assets/6ed46053-80c7-4df9-a56b-4e92e21659c8" />

Gallery List Enhancer
<img width="3400" height="1744" alt="Gallery List Enhancer" src="https://github.com/user-attachments/assets/5d2b5af3-ff96-48d6-8fe2-c3204ef7bd4b" />
<img width="3305" height="1797" alt="Gallery List Enhancer" src="https://github.com/user-attachments/assets/2757d456-99fb-403e-ba3a-bf2cd3e418b6" />

Gallery Tagging Enhancer
<img width="1493" height="873" alt="Gallery Tagging Enhancer" src="https://github.com/user-attachments/assets/288883b5-a667-4f71-88be-203c1b5b0bac" />

My Tags Enhancer
<img width="3333" height="1953" alt="My Tags Enhancer" src="https://github.com/user-attachments/assets/0a17e645-d9ce-4af0-9e10-ec844751cc51" />

## Features

- [x] Quick tag bar
  - [x] Include, OR, and Exclude search states
  - [x] Tag rows, separators, and cross-row dragging
  - [x] Separator text, line style, position, size, and alignment
  - [x] Inline gaps and springs, drag-resizable with cross-row snapping
  - [x] EH search syntax editor
  - [x] Favorites-page search within the current category
- [x] Link buttons
  - [x] Build EH search URLs from categories, keywords, and advanced options
  - [x] Fill in the current page's search conditions in one click
  - [x] Links matching the current site (e-hentai / exhentai)
- [x] Search panel
  - [x] Visual search terms
  - [x] Cross-page search history
  - [x] Drag search terms back into the quick tag bar
- [x] Tag data
  - [x] [EhTagTranslation/Database](https://github.com/EhTagTranslation/Database) integration for tag search in Traditional Chinese, Simplified Chinese, Japanese, and English
  - [x] Site-wide tag usage statistics for ranking suggestions by Gallery count
  - [x] [ehwiki](https://ehwiki.org/) tag definition integration with Chinese and English descriptions on Gallery pages
  - [x] OpenCC Simplified/Traditional display conversion
- [x] Gallery Tagging Enhancer
  - [x] Left-click, right-click, and drag selection
  - [x] Batch voting and batch search
  - [x] Inline add-tag picker
  - [x] Display My Tags personal colors and scores on gallery tags
  - [x] Open selected gallery tags in My Tags for inspection and editing
  - [x] Add, watch, or edit My Tags right on the gallery page
  - [x] Import tag candidates from other galleries
  - [x] Gallery Tagging Wiki shortcut
  - [x] Tag from the Multi-Page Viewer
- [x] My Tags Enhancer
  - [x] Preview filtering on gallery samples in real time
  - [x] Mark galleries as “block” or “keep”
  - [x] View and organize tags across tag sets with bulk actions
- [x] Gallery List Enhancer (needs [Eh View Refined](https://github.com/Tsuyumi25/EhViewRefined))
  - [x] Every tag on listing pages, with My Tags colors and scores
  - [x] Left-click, right-click, and drag selection, gathered in a Dock
  - [x] Add, watch, or edit My Tags from the Dock
  - [x] Gallery rules by tags, categories, uploaders, stars, and pages
  - [x] Visual AND / OR groups or expression syntax
  - [x] Rule actions: color, fade, blur, mosaic, strikethrough, text style, title prefix, hide
  - [x] Live preview on the listing while editing rules
- [x] Personalization
  - [x] Multiple independent tag profiles
  - [x] Profile ordering, renaming, trash, and JSON editor
  - [x] Row and button colors
  - [x] Button styles and custom fonts
  - [x] Configurable tag bar and Gallery double-click actions
  - [x] E-Hentai and ExHentai support
  - [x] Traditional Chinese, Simplified Chinese, English, Japanese, and Korean UI

## Install

Requires [Tampermonkey](https://www.tampermonkey.net/) or a compatible userscript manager. The Gallery List Enhancer also needs [Eh View Refined](https://sleazyfork.org/scripts/601247-eh-view-refined), placed first in the execution order.

- [x] [Sleazy Fork](https://sleazyfork.org/zh-TW/scripts/578820-eh-quick-tag)
- [x] [GitHub Releases](https://github.com/Tsuyumi25/EhQuickTag/releases)

## Development

```bash
git clone https://github.com/Tsuyumi25/EhQuickTag.git
cd EhQuickTag
pnpm install
pnpm dev       # Start dev server; the browser will auto-install the dev userscript
pnpm build     # Output dist/eh-quick-tag.user.js
```

## Tech Stack

- TypeScript + Vue 3 + Vite
- [vite-plugin-monkey](https://github.com/lisonge/vite-plugin-monkey)
- Drag-and-drop core from [svelte-dnd-action](https://github.com/isaacHagoel/svelte-dnd-action) (MIT), vendored in `src/dnd/vendor/`

## Credits

- [EhTagTranslation/Database](https://github.com/EhTagTranslation/Database) — Tag translation database (CC BY-NC-SA 3.0)
- [e-hentaidb.com](https://e-hentaidb.com/tag/) — Japanese tag names ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)); only translated entries are kept
- [E(x)Hentai Japanese tag](https://sleazyfork.org/scripts/391216) by Nu — Japanese tag names ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)); only translated entries are kept
- [EHWiki](https://ehwiki.org/) — Tag definitions; Japanese names for parodies and characters ([GFDL 1.2+](https://ehwiki.org/wiki/EHWiki:Copyrights))
- [project-violet/tag-info](https://github.com/project-violet/tag-info) — Korean tag names (Unlicense)
- [EhPanda-Team/ehpanda-tag-database](https://github.com/EhPanda-Team/ehpanda-tag-database) — Japanese and Korean names aligned to EhTagTranslation tags; rebuilt weekly on the `data` branch
- [EhTagTranslation/EhSyringe](https://github.com/EhTagTranslation/EhSyringe) — Search ranking logic reference (MIT)
- [BYVoid/OpenCC](https://github.com/BYVoid/OpenCC) — CJK character mapping data (Apache-2.0)
- [URenko/e-hentai-db](https://github.com/URenko/e-hentai-db) — Nightly EH metadata SQLite (source for the tag count weight)

## Inspiration

- [Add button on exhentai searchbox](https://sleazyfork.org/scripts/454282)
- [ExAdvancedSearchMemo](https://sleazyfork.org/scripts/454209)
- [Lolicon E-Hentai/ExHentai Enhancer](https://sleazyfork.org/scripts/516145)
- [EH Gallery Quick Tag Voting](https://sleazyfork.org/scripts/16450)
- [sk2589822/Exhentai-Enhancer](https://github.com/sk2589822/Exhentai-Enhancer) — Tech stack reference
- [mokurin000/e-hentai-tag-count](https://github.com/mokurin000/e-hentai-tag-count)

## License

MIT
