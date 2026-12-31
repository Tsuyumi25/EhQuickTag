// ==UserScript==
// @name               EH Quick Tag
// @name:zh-TW         EH 快捷標籤
// @name:zh-CN         EH 快捷标签
// @name:ja            EH クイックタグ
// @name:ko            EH 퀵 태그
// @namespace          https://github.com/Tsuyumi25/EhQuickTag
// @version            0.45.0
// @author             tsuyumi
// @description        E-Hentai / ExHentai quick tag search (custom profiles, multilingual search), visual search filters & search history, gallery tag colors & batch voting, visual My Tags management (batch editing, filter previews)
// @description:zh-TW  E-Hentai / ExHentai 快捷標籤搜尋（自訂配置、多語搜尋）、視覺化搜尋條件 & 搜尋歷史、圖庫標籤顯示顏色 & 批次投票、My Tags 視覺管理（批次編輯、過濾效果預覽）
// @description:zh-CN  E-Hentai / ExHentai 快捷标签搜索（自定义配置、多语言搜索）、可视化搜索条件 & 搜索历史、图库标签显示颜色 & 批量投票、My Tags 可视化管理（批量编辑、过滤效果预览）
// @description:ja     E-Hentai / ExHentai クイックタグ検索（カスタム設定、多言語検索）、検索条件の可視化 & 検索履歴、ギャラリータグの色表示 & 一括投票、My Tags ビジュアル管理（一括編集、フィルタリング結果のプレビュー）
// @description:ko     E-Hentai / ExHentai 빠른 태그 검색(사용자 지정 설정, 다국어 검색), 검색 조건 시각화 & 검색 기록, 갤러리 태그 색상 표시 & 일괄 투표, My Tags 시각적 관리(일괄 편집, 필터링 결과 미리보기)
// @license            MIT
// @icon               https://e-hentai.org/favicon.ico
// @homepageURL        https://github.com/Tsuyumi25/EhQuickTag
// @supportURL         https://github.com/Tsuyumi25/EhQuickTag/issues
// @match              https://exhentai.org/*
// @match              https://e-hentai.org/*
// @require            https://cdn.jsdelivr.net/npm/vue@3.5.34/dist/vue.runtime.global.prod.js#sha256=eaa9c515aff7eaf95da61d4e52e888f17488f00080860df9d85a50a7720f2863
// @connect            raw.githubusercontent.com
// @connect            cdn.jsdelivr.net
// @connect            fastly.jsdelivr.net
// @connect            gcore.jsdelivr.net
// @connect            tools.e-hentai.org
// @grant              GM.deleteValue
// @grant              GM.getValue
// @grant              GM.listValues
// @grant              GM.openInTab
// @grant              GM.setValue
// @grant              GM.xmlHttpRequest
// @grant              GM_addStyle
// @grant              GM_addValueChangeListener
// @grant              GM_info
// @grant              GM_registerMenuCommand
// @grant              GM_removeValueChangeListener
// @grant              GM_unregisterMenuCommand
// @grant              unsafeWindow
// @run-at             document-end
// ==/UserScript==