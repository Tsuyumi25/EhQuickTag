import { computed, reactive, ref, watch, nextTick, type Ref } from 'vue'
import { cacheGet, cacheSet } from '@/services/gmStorage'
import { toAbsoluteUrl } from '@/utils/ehUrl'
import type { Line, Button, ButtonLine, SeparatorLine, TagButton, UrlButton, LineTextAlign } from '@/types'
import { TAG_DB_MIRRORS, type TagDbMirror } from '@/services/tags/tagDb'
import { TAG_COUNT_MIRRORS, type TagCountMirror } from '@/services/tags/tagCount'
import { TAG_WIKI_MIRRORS, type TagWikiMirror } from '@/services/tags/tagWiki'
import { CJK_DICT_MIRRORS, type CjkDictMirror } from '@/services/tags/cjkDict'
import { LOCALE_TAGS_MIRRORS, type LocaleTagsMirror } from '@/services/tags/localeNames'
import { locale, setLocale, detectLocale, t, type Locale } from '@/composables/useI18n'
import type { Selection } from '@/services/tagPick'
import { MOUSE_BUTTONS, type MouseRoles } from '@/services/mouseRoles'

export const KEYS = {
  profiles: 'eqt_profiles',
  corrupted: 'eqt_profiles_corrupted',  // 解析失敗時備份原始 JSON 列表（CorruptedProfile[]）
  settings: 'eqt_settings',
}

// 無法解析的舊版 profiles 原始資料，列在 SettingsPopup「損壞的資料」section
// 給使用者匯出 / 永久刪除。觸發場景：使用者更新插件後 schema 不相容導致 parse / migration 全部失敗。
export interface CorruptedProfile {
  raw: string         // 原始 JSON 字串（無法解析的整份 profiles 資料）
  savedAt: number     // 偵測到失敗的時間戳
  reason: string      // parse 失敗原因（譬如 JSON syntax error 或 'schema mismatch'）
}

export interface Profile {
  name: string
  lines: Line[]
  isDefault?: boolean
}

export type DblClickAction = 'search' | 'searchNewTab' | 'glance' | 'clearSearch' | 'toggleEdit' | 'openSearchPopup' | 'none'

// --- enum-shape settings：id + i18n labelKey 物件陣列 ---
// 一處定義同時餵 loadAllSettings 的 enum validator + SettingsPopup 的 v-for tristate UI，
// 加第 4 個 mode 只需要 append 一個物件、validation + UI 同步生效。
//
// 形式跟 inline pipe union（如 DblClickAction）的選擇：
//   - inline union → 純型別 / 沒 runtime iterate 需求
//   - 物件陣列 + 派生 type → runtime 需要 iterate id 集合 (validation, v-for)
//                            且每個 id 綁定固定 metadata (i18n key 等)

// 標籤名稱用哪種語言顯示，跟 UI 語言分開設定。'auto' 照 UI 語言推（AUTO_TAG_LANGUAGE）
export const TAG_LANGUAGES = ['auto', 'zh-Hans', 'zh-Hant', 'ja', 'ko', 'en'] as const
export type TagLanguage = typeof TAG_LANGUAGES[number]

export const INTRO_PANEL_PRIMARY_LANGS = [
  { id: 'auto', labelKey: 'settings.introPanelPrimaryLangAuto' },
  { id: 'zh',   labelKey: 'settings.introPanelPrimaryLangZh' },
  { id: 'en',   labelKey: 'settings.introPanelPrimaryLangEn' },
] as const
export type IntroPanelPrimaryLang = typeof INTRO_PANEL_PRIMARY_LANGS[number]['id']

export const READER_PANEL_POSITIONS = [
  { id: 'top',    labelKey: 'settings.readerPanelPositionTop' },
  { id: 'middle', labelKey: 'settings.readerPanelPositionMiddle' },
  { id: 'bottom', labelKey: 'settings.readerPanelPositionBottom' },
] as const
export type ReaderPanelPosition = typeof READER_PANEL_POSITIONS[number]['id']

// 標籤列與搜尋面板各自選一個。onSearch：平常不佔位置，點搜尋框時才浮出來
export const SEARCH_AREA_DISPLAYS = [
  { id: 'always', labelKey: 'settings.displayAlways' },
  { id: 'onSearch', labelKey: 'settings.displayOnSearch' },
  { id: 'off', labelKey: 'settings.displayOff' },
] as const
export type SearchAreaDisplay = typeof SEARCH_AREA_DISPLAYS[number]['id']

export const TAG_SHAPES = [
  { id: 'square', labelKey: 'settings.tagShapeSquare' },
  { id: 'capsule', labelKey: 'settings.tagShapeCapsule' },
  { id: 'pill', labelKey: 'settings.tagShapePill' },
] as const
export type TagShape = typeof TAG_SHAPES[number]['id']

export const TAG_SHADOWS = [
  { id: 'none', labelKey: 'settings.tagShadowNone' },
  { id: 'bottom', labelKey: 'settings.tagShadowBottom' },
  { id: 'corner', labelKey: 'settings.tagShadowCorner' },
] as const
export type TagShadow = typeof TAG_SHADOWS[number]['id']

export const TAG_PRESSES = [
  { id: 'none', labelKey: 'settings.tagPressNone' },
  { id: 'sink', labelKey: 'settings.tagPressSink' },
  { id: 'lift', labelKey: 'settings.tagPressLift' },
] as const
export type TagPress = typeof TAG_PRESSES[number]['id']

// 舊版把外形、陰影、按壓綁成一個 tagStylePreset；'flat' 就是現在三項的預設值
const LEGACY_TAG_STYLES: Record<string, { shape: TagShape, shadow: TagShadow, press: TagPress }> = {
  '3d-border': { shape: 'square', shadow: 'bottom', press: 'lift' },
  'offset-shadow': { shape: 'capsule', shadow: 'corner', press: 'sink' },
  'pushable': { shape: 'capsule', shadow: 'bottom', press: 'sink' },
}

const SELECTIONS: readonly Selection[] = ['positive', 'negative', 'or']

// Gallery taglist 專屬 dblclick action。跟 tagbar 的 DblClickAction 分開——tagbar
// 對 search 表單／編輯模式操作，gallery 對選取 chip 集合／vote／picker 操作，
// 動作集合本質上不同（雖然 search / searchNewTab / none 名稱一致但實作路徑走
// 完全不同的分派器）
// vote / clearSelection / openAdd 直接引用 action bar 按鈕已有的 gallery.* label
// key，避免 dropdown 選項跟按鈕本身翻譯不一致；search / searchNewTab / none 沿用
// tagbar dblclick 已有的通用 key，glance 跟它們排成同一組「搜尋（…）」
export const GALLERY_DBL_CLICK_ACTIONS = [
  { id: 'search',         labelKey: 'settings.actionSearchCurrent' },
  { id: 'searchNewTab',   labelKey: 'settings.actionSearchNewTab' },
  { id: 'glance',         labelKey: 'settings.actionSearchGlance' },
  { id: 'vote',           labelKey: 'gallery.vote' },
  { id: 'clearSelection', labelKey: 'gallery.clearSelection' },
  { id: 'openAdd',        labelKey: 'gallery.addTags' },
  { id: 'none',           labelKey: 'settings.actionNone' },
] as const
export type GalleryDblClickAction = typeof GALLERY_DBL_CLICK_ACTIONS[number]['id']

// --- settings: single source of truth ---
// 新增 setting 只要：① INITIAL_SETTINGS 加一欄 + ② 加一行 named export。
// load / save / watch 自動掃描 refs。locale 走獨立處理（從 useI18n import）。
const INITIAL_SETTINGS = {
  fontFamily: '',
  fontWeight: '',
  dblClickLeft: 'search' as DblClickAction,
  dblClickRight: 'searchNewTab' as DblClickAction,
  // 左右雙擊各自的「新分頁搜尋時切換過去」開關——同為 searchNewTab 也可各自配
  dblClickLeftNewTabActive: true,
  dblClickRightNewTabActive: true,
  tagDbMirror: 'jsdelivr' as TagDbMirror,
  tagDbTtlDays: 7,
  tagCountMirror: 'jsdelivr' as TagCountMirror,
  tagCountTtlDays: 7,
  tagWikiMirror: 'jsdelivr' as TagWikiMirror,
  tagWikiTtlDays: 7,
  cjkDictMirror: 'jsdelivr' as CjkDictMirror,
  cjkDictTtlDays: 30,
  localeTagsMirror: 'jsdelivr' as LocaleTagsMirror,
  localeTagsTtlDays: 7,
  // 標籤列、搜尋面板、瀏覽標籤共用的標籤樣式
  tagShape: 'square' as TagShape,
  tagShadow: 'none' as TagShadow,
  tagPress: 'none' as TagPress,
  // 標籤列、搜尋面板、瀏覽標籤的標籤縮放 (%)。按鈕自己的尺寸乘上倍率，不用 CSS zoom：拖曳與間隔調寬都拿滑鼠座標
  // 寫回 CSS px，套了 zoom 兩邊單位就不同
  tagBarZoom: 100,
  buttonLineTextAlign: 'left' as LineTextAlign,
  separatorLineTextAlign: 'left' as LineTextAlign,
  // SearchPanel chip 顯示原文（`f:<某個標籤>$` 這種 token literal）還是譯名。沒有譯名的標籤
  // 在譯名狀態顯示底線換空白的乾淨名稱，所以英文也有兩種狀態可切。預設譯名狀態
  searchPanelShowRaw: false,
  // 搜尋區目前的搜尋詞（不含歷史）用乾淨名稱顯示時，在全小寫與每個字首大寫之間切換；
  // 拖到標籤列時按鈕名也跟著是這個寫法
  searchPanelTitleCase: false,
  // 搜尋頁／收藏頁的標籤列（分組、按鈕行、編輯工具），跟下面的搜尋面板各自選。
  // 兩個都 off 時原生搜尋列不被接管，設定改從 userscript manager 選單進；
  // 接管只在載入時決定，從兩個都 off 的狀態打開要重新整理才生效
  tagBarDisplay: 'always' as SearchAreaDisplay,
  searchPanelDisplay: 'always' as SearchAreaDisplay,
  // 標籤名稱的顯示語言。中文兩種都出自 EhTagTranslation DB（原文簡體）：繁體是過
  // cjkDict.toTW 字面繁化（一對多取第一個、沒考慮地區慣用詞，譬如「软件」→「軟件」
  // 而非「軟體」）。日韓用 localeNames.ts 載入的譯名，沒譯名的退回英文原文
  // 預設 'auto'，locale 變動會自動跟上
  tagLanguage: 'auto' as TagLanguage,
  // SearchPanel 是否記錄 history（dismissTerms / clearSearch 推到 history 列表
  // 並持久化到 GM storage）。隱私考量可關。關掉後 history row 隱藏、不再 push，
  // 既有 storage 內容保留——再開啟時繼續長
  enableHistory: true,
  // Tagging Enhancer：plugin 在 /g/ 詳情頁是否接管原生 taglist UI，提供 vote /
  // search / picker 等強化功能。關掉等於 plugin 在 gallery 頁面完全 stand down
  // ——不 wrap native、不注入 anchor、保留原版介面。
  // App.vue setup 階段讀一次，toggle 後需重新整理頁面才生效（mid-flight 改會
  // 留下半生不熟的 wrap state）
  taggingEnhancerEnabled: true,
  galleryMyTagsColorsEnabled: true,
  galleryMyTagsScoresEnabled: false,
  galleryMyTagsMarksEnabled: true,
  // false = 固定基準高、超過捲動；true = 隨 tag 展開往下長、不留捲軸。
  galleryTaglistExpand: false,
  // taglist 基準高 (px)。預設 330 = 原生 EH meta 區高。
  galleryTaglistHeight: 330,
  // taglist 內容縮放 (%)。用 CSS zoom 縮放 chips 區——zoom 參與 layout（transform
  // 不參與），chip 的 client rect 跟滑鼠座標同步縮放，elementFromPoint hit-test
  // 不需要換算。基準高與縮放正交：高度管盒子、zoom 管內容。
  galleryTaglistZoom: 100,
  // Intro panel 預設先顯示哪邊定義 (中文 trans db / 英文 wiki)，使用者一律可在
  // panel 標題列 toggle 切換、選擇只在當下 panel session 有效，下次點 chip 又
  // 回 primary。'auto' = 標籤語言推 (中文 → zh, 其他 → en)
  introPanelPrimaryLang: 'auto' as IntroPanelPrimaryLang,
  // 閱讀器（MPV）強化：右上角按鈕浮出圖庫資訊面板，在閱讀器裡打標籤
  readerEnhancerEnabled: true,
  // 閱讀器（MPV）裡浮出的圖庫資訊面板貼在畫面上、中、下哪裡
  readerPanelPosition: 'top' as ReaderPanelPosition,
  // 面板露出時的不透明度 (%)
  readerPanelOpacity: 85,
  // Gallery taglist 專屬雙擊動作。跟 tagbar 的 dblClickLeft/Right 分開持久化——
  // gallery 是不同 UI context，使用者可能想在兩邊配不同 shortcut
  galleryDblClickLeft: 'searchNewTab' as GalleryDblClickAction,
  galleryDblClickRight: 'clearSelection' as GalleryDblClickAction,
  // Gallery 左右雙擊各自的切換開關。跟 tagbar 那組分離：兩邊的搜尋語意不完全
  // 一樣，使用者可能希望 tagbar 搜尋前景、gallery 搜尋背景
  galleryDblClickLeftNewTabActive: true,
  galleryDblClickRightNewTabActive: true,
  // Wiki 側 prelude (警告 / Reminder / 前言) 預設是否展開。ehwiki 每頁幾乎都
  // 有一段提醒且通常很長會擋住 90% 定義內容，預設收起 (false)；使用者仍可
  // per-panel 點「▸ Notes」展開，切下個 chip 又回預設
  wikiPreludeExpanded: false,
  // 標籤介面（tagbar、搜尋欄、圖庫、列表）裡三顆滑鼠鍵各自負責的動作，三顆不重複
  mouseRoles: { left: 'positive', middle: 'or', right: 'negative' } as MouseRoles,
  // 拖曳選取時沿游標畫一條會淡掉的軌跡，所有標籤介面共用一個開關（My Tags 的單選刷選也算）
  dragTrailEnabled: true,
  followCurrentSite: true,
  // 列表頁把原生標籤換成插件的 chip（My Tags 顏色、分數、關注／屏蔽標記）；關掉就留原生標籤，
  // 標籤選取跟著不能用，因為選取是做在 chip 上的
  listingTagsEnabled: true,
  listingMyTagsColorsEnabled: true,
  listingMyTagsScoresEnabled: false,
  listingMyTagsMarksEnabled: true,
  // 列表頁接管標籤的點選與拖曳多選並顯示 dock；關掉的話點標籤照原生行為
  listingTagSelectEnabled: true,
  // 沒選標籤時 dock 也一直在，不必先點一個標籤才叫得出來
  listingDockAlwaysVisible: false,
  // 暫停所有圖庫規則在列表上的效果，規則本身不動；想看沒有規則時的列表用
  listingRulesPaused: false,
  // My Tags Enhancer：plugin 在 /mytags 是否接管原生標籤管理 UI。跟
  // taggingEnhancerEnabled 同語意、同時機——App.vue setup 階段讀一次，
  // 關掉就完全不遮蔽原生頁面，toggle 後需重新整理才生效
  myTagsEnhancerEnabled: true,
  myTagsPreviewCoverScale: 100,
  myTagsPanelZoom: 100,
  myTagsLayouts: {} as Record<string, string>,
  myTagsExcludedCategories: [] as string[],
  myTagsGalleryColorsEnabled: true,
  myTagsGalleryScoresEnabled: true,
  myTagsGalleryMarksEnabled: true,
}

type Settings = typeof INITIAL_SETTINGS
type SettingKey = keyof Settings

export type { SettingKey }
export { INITIAL_SETTINGS as DEFAULT_SETTINGS, refs as settingRefs }
const refs = Object.fromEntries(
  Object.entries(INITIAL_SETTINGS).map(([k, v]) => [k, ref(v)]),
) as { [K in SettingKey]: Ref<Settings[K]> }

export const fontFamily        = refs.fontFamily
export const fontWeight        = refs.fontWeight
export const dblClickLeft      = refs.dblClickLeft
export const dblClickRight     = refs.dblClickRight
export const dblClickLeftNewTabActive  = refs.dblClickLeftNewTabActive
export const dblClickRightNewTabActive = refs.dblClickRightNewTabActive
export const tagDbMirror       = refs.tagDbMirror
export const tagDbTtlDays      = refs.tagDbTtlDays
export const tagCountMirror    = refs.tagCountMirror
export const tagCountTtlDays   = refs.tagCountTtlDays
export const tagWikiMirror     = refs.tagWikiMirror
export const tagWikiTtlDays    = refs.tagWikiTtlDays
export const cjkDictMirror     = refs.cjkDictMirror
export const cjkDictTtlDays    = refs.cjkDictTtlDays
export const localeTagsMirror  = refs.localeTagsMirror
export const localeTagsTtlDays = refs.localeTagsTtlDays
export const tagShape          = refs.tagShape
export const tagShadow         = refs.tagShadow
export const tagPress          = refs.tagPress
export const tagBarZoom        = refs.tagBarZoom
export const buttonLineTextAlign = refs.buttonLineTextAlign
export const separatorLineTextAlign = refs.separatorLineTextAlign
export const searchPanelShowRaw = refs.searchPanelShowRaw
export const searchPanelTitleCase = refs.searchPanelTitleCase
export const tagBarDisplay      = refs.tagBarDisplay
export const searchPanelDisplay = refs.searchPanelDisplay
export const tagLanguage = refs.tagLanguage

const AUTO_TAG_LANGUAGE: Record<Locale, Exclude<TagLanguage, 'auto'>> = {
  'zh-TW': 'zh-Hant', 'zh-CN': 'zh-Hans', 'en': 'en', 'ja': 'ja', 'ko': 'ko',
}
/** 'auto' 解析過的標籤語言 */
export const effectiveTagLanguage = computed(() =>
  tagLanguage.value === 'auto' ? AUTO_TAG_LANGUAGE[locale.value] : tagLanguage.value,
)
export const enableHistory      = refs.enableHistory
export const taggingEnhancerEnabled = refs.taggingEnhancerEnabled
export const galleryMyTagsColorsEnabled = refs.galleryMyTagsColorsEnabled
export const galleryMyTagsScoresEnabled = refs.galleryMyTagsScoresEnabled
export const galleryMyTagsMarksEnabled = refs.galleryMyTagsMarksEnabled
export const galleryTaglistExpand = refs.galleryTaglistExpand
export const galleryTaglistHeight = refs.galleryTaglistHeight
export const galleryTaglistZoom = refs.galleryTaglistZoom
export const introPanelPrimaryLang = refs.introPanelPrimaryLang
export const galleryDblClickLeft = refs.galleryDblClickLeft
export const galleryDblClickRight = refs.galleryDblClickRight
export const galleryDblClickLeftNewTabActive  = refs.galleryDblClickLeftNewTabActive
export const galleryDblClickRightNewTabActive = refs.galleryDblClickRightNewTabActive
export const wikiPreludeExpanded = refs.wikiPreludeExpanded
export const readerEnhancerEnabled = refs.readerEnhancerEnabled
export const readerPanelPosition = refs.readerPanelPosition
export const readerPanelOpacity = refs.readerPanelOpacity
export const mouseRoles = refs.mouseRoles
export const dragTrailEnabled = refs.dragTrailEnabled
export const followCurrentSite  = refs.followCurrentSite
export const listingTagsEnabled = refs.listingTagsEnabled
export const listingMyTagsColorsEnabled = refs.listingMyTagsColorsEnabled
export const listingMyTagsScoresEnabled = refs.listingMyTagsScoresEnabled
export const listingMyTagsMarksEnabled = refs.listingMyTagsMarksEnabled
export const listingTagSelectEnabled = refs.listingTagSelectEnabled
export const listingDockAlwaysVisible = refs.listingDockAlwaysVisible
export const listingRulesPaused = refs.listingRulesPaused
export const myTagsEnhancerEnabled = refs.myTagsEnhancerEnabled
export const myTagsPreviewCoverScale = refs.myTagsPreviewCoverScale
export const myTagsPanelZoom = refs.myTagsPanelZoom
export const myTagsLayouts = refs.myTagsLayouts
export const myTagsExcludedCategories = refs.myTagsExcludedCategories
export const myTagsGalleryColorsEnabled = refs.myTagsGalleryColorsEnabled
export const myTagsGalleryScoresEnabled = refs.myTagsGalleryScoresEnabled
export const myTagsGalleryMarksEnabled = refs.myTagsGalleryMarksEnabled

// enum-shape setting 的合法 id 集合。壞值 silently fallback 到 INITIAL_SETTINGS 預設——
// 沒這層守門 GM storage 被竄改塞個壞字串會直接灌進 ref，UI 永久卡在「無 active button、
// 沒錯誤訊息」的灰態（三顆 tristate 按鈕沒一個 === 壞值 → 全部沒 highlight）。
// 加新 enum-shape setting 時順手在這註冊一條，validation 自動接管。
const SETTING_VALIDATORS: Partial<{ [K in SettingKey]: (v: unknown) => boolean }> = {
  myTagsPreviewCoverScale: v => typeof v === 'number' && Number.isFinite(v) && v >= 60 && v <= 130,
  myTagsPanelZoom:        v => typeof v === 'number' && Number.isFinite(v) && v >= 50 && v <= 150,
  myTagsLayouts: v => !!v && typeof v === 'object' && !Array.isArray(v)
    && Object.values(v).every(value => typeof value === 'string'),
  mouseRoles: v => {
    if (!v || typeof v !== 'object') return false
    const roles = MOUSE_BUTTONS.map(button => (v as Record<string, unknown>)[button])
    return new Set(roles).size === roles.length && roles.every(role => SELECTIONS.includes(role as Selection))
  },
  tagLanguage:            v => TAG_LANGUAGES.includes(v as TagLanguage),
  tagBarDisplay:          v => SEARCH_AREA_DISPLAYS.some(d => d.id === v),
  searchPanelDisplay:     v => SEARCH_AREA_DISPLAYS.some(d => d.id === v),
  introPanelPrimaryLang:  v => INTRO_PANEL_PRIMARY_LANGS.some(m => m.id === v),
  readerPanelPosition:    v => READER_PANEL_POSITIONS.some(m => m.id === v),
  readerPanelOpacity:     v => typeof v === 'number' && Number.isFinite(v) && v >= 30 && v <= 100,
  galleryDblClickLeft:    v => GALLERY_DBL_CLICK_ACTIONS.some(a => a.id === v),
  galleryDblClickRight:   v => GALLERY_DBL_CLICK_ACTIONS.some(a => a.id === v),
  tagShape:               v => TAG_SHAPES.some(s => s.id === v),
  tagShadow:              v => TAG_SHADOWS.some(s => s.id === v),
  tagPress:               v => TAG_PRESSES.some(p => p.id === v),
  tagBarZoom:             v => typeof v === 'number' && Number.isFinite(v) && v >= 50 && v <= 200,
  galleryTaglistZoom:     v => typeof v === 'number' && Number.isFinite(v) && v >= 50 && v <= 200,
  buttonLineTextAlign:    v => v === 'left' || v === 'center' || v === 'right',
  separatorLineTextAlign: v => v === 'left' || v === 'center' || v === 'right',
  tagDbMirror:            v => typeof v === 'string' && v in TAG_DB_MIRRORS,
  tagCountMirror:         v => typeof v === 'string' && v in TAG_COUNT_MIRRORS,
  tagWikiMirror:          v => typeof v === 'string' && v in TAG_WIKI_MIRRORS,
  cjkDictMirror:          v => typeof v === 'string' && v in CJK_DICT_MIRRORS,
  localeTagsMirror:       v => typeof v === 'string' && v in LOCALE_TAGS_MIRRORS,
}

function loadAllSettings(persisted: Partial<Settings>): void {
  for (const key of Object.keys(INITIAL_SETTINGS) as SettingKey[]) {
    if (!(key in persisted)) continue
    const value = persisted[key]
    const validator = SETTING_VALIDATORS[key]
    if (validator && !validator(value)) continue
    (refs[key].value as Settings[typeof key]) = value!
  }
}

function serializeAllSettings(): Settings & { locale: Locale | '' } {
  const out = Object.fromEntries(
    Object.entries(refs).map(([k, r]) => [k, r.value]),
  ) as Settings
  return { ...out, locale: locale.value }
}

// Line definitions without labels — labels are filled by getDefaultLines() based on locale
type DefaultButtonDef =
  | { kind: 'tag'; tags: string[]; labelKey: string }
  | { kind: 'url'; url: string; labelKey: string }

type DefaultLineDef =
  | { kind: 'separator'; labelKey?: string; style?: SeparatorLine['style'] }
  | { kind: 'buttons'; buttons: DefaultButtonDef[] }

const DEFAULT_LINE_DEFS: DefaultLineDef[] = [
  { kind: 'separator', labelKey: 'default.general' },
  { kind: 'buttons', buttons: [
    { kind: 'tag', tags: ['l:chinese$'], labelKey: 'default.chinese' },
    { kind: 'tag', tags: ['l:english$'], labelKey: 'default.english' },
    { kind: 'tag', tags: ['l:japanese$'], labelKey: 'default.japanese' },
    { kind: 'tag', tags: ['l:korean$'], labelKey: 'default.korean' },
    // Japanese tags also apply to Japanese-only galleries; multilingual galleries
    // can still carry other language tags: https://ehwiki.org/wiki/japanese
    // `translated` and `rewrite` are language-agnostic — without them,
    // translations into any language not listed here pass through.
    { kind: 'tag', tags: [
      '-l:translated$',
      '-l:rewrite$',
      '-l:chinese$',
      '-l:english$',
      'l:japanese$',
      '-l:korean$',
      '-l:speechless$',
      '-l:"text cleaned$"',
    ], labelKey: 'default.japaneseOnly' },
    { kind: 'tag', tags: ['l:speechless$'], labelKey: 'default.speechless' },
    { kind: 'tag', tags: ['l:"text cleaned$"'], labelKey: 'default.textCleaned' },
    { kind: 'tag', tags: ['l:translated$'], labelKey: 'default.translated' },
  ] },
  { kind: 'buttons', buttons: [
    { kind: 'tag', tags: ['o:"full color$"'], labelKey: 'default.fullColor' },
    { kind: 'tag', tags: ['o:uncensored$'], labelKey: 'default.uncensored' },
    { kind: 'tag', tags: ['-o:"ai generated$"'], labelKey: 'default.excludeAI' },
    { kind: 'tag', tags: ['-o:"rough translation$"'], labelKey: 'default.excludeRoughTL' },
  ] },
  { kind: 'buttons', buttons: [
    { kind: 'url', url: 'https://e-hentai.org/?f_cats=0&f_search=o%3A%22how+to%24%22', labelKey: 'default.howto' },
    { kind: 'url', url: 'https://e-hentai.org/?f_cats=0&f_search=o%3Aartbook%24', labelKey: 'default.artbook' },
    { kind: 'url', url: 'https://e-hentai.org/?f_cats=991', labelKey: 'default.imageset' },
    { kind: 'url', url: 'https://e-hentai.org/?f_cats=1019&f_search=o%3Atankoubon%24', labelKey: 'default.tankoubon' },
    { kind: 'url', url: 'https://e-hentai.org/?f_cats=1019&f_search=o%3Aanthology%24', labelKey: 'default.anthology' },
  ] },
  { kind: 'separator' },
  { kind: 'buttons', buttons: [] },
]

export function getDefaultLines(): Line[] {
  return DEFAULT_LINE_DEFS.map<Line>(def => {
    if (def.kind === 'separator') {
      return {
        kind: 'separator',
        ...(def.labelKey ? { label: t(def.labelKey) } : {}),
        ...(def.style ? { style: def.style } : {}),
      }
    }
    return {
      kind: 'buttons',
      buttons: def.buttons.map<Button>(b => b.kind === 'tag'
        ? { kind: 'tag', tags: b.tags, label: t(b.labelKey) }
        : { kind: 'url', url: b.url, label: t(b.labelKey) },
      ),
    }
  })
}

// --- legacy migration ---
// 一次性 read-time adapter：把舊版 { tags: QuickTag[], color?, separator? } 結構
// 轉成新版 Line union。load 後寫回 storage 就是純新格式，下次 load 直接走 fast path。
// 既有欄位永不改名/改型別/改語意（strict additive）；未來新增功能用 union variant 或
// optional 欄位處理，不再需要 migration。

function splitMultiTagLegacy(tag: string): string[] {
  return tag.split(',').map(s => s.trim()).filter(Boolean)
}

function migrateLegacyButton(x: unknown): Button | null {
  if (!x || typeof x !== 'object') return null
  const o = x as any
  // 已是新格式
  if (o.kind === 'tag' || o.kind === 'url') return o as Button
  // 舊 QuickTag：tag='' + url 非空 = URL entry；否則 tag entry
  if (typeof o.url === 'string' && o.url !== '') {
    return { kind: 'url', url: o.url, ...(o.label ? { label: o.label } : {}), ...(o.color ? { color: o.color } : {}) }
  }
  if (typeof o.tag === 'string' && o.tag !== '') {
    return {
      kind: 'tag',
      tags: splitMultiTagLegacy(o.tag),
      ...(o.label ? { label: o.label } : {}),
      ...(o.color ? { color: o.color } : {}),
    }
  }
  return null
}

function migrateLegacyLine(x: unknown): Line | null {
  if (!x || typeof x !== 'object') return null
  const o = x as any
  // 已是新格式
  if (o.kind === 'buttons' || o.kind === 'separator') return o as Line
  // 舊 TagLine：有 separator 欄位 → SeparatorLine；否則 ButtonLine
  if (o.separator && typeof o.separator === 'object') {
    const sep = o.separator
    const style: SeparatorLine['style'] = {}
    if (typeof sep.style === 'string') style.line = sep.style
    if (typeof sep.textAlign === 'string') style.textAlign = sep.textAlign
    if (typeof sep.textSize === 'number') style.textSize = sep.textSize
    if (typeof sep.lineThickness === 'number') style.lineThickness = sep.lineThickness
    // 舊 preset → linePosition：header 樣式（label 上、線下）= bottom；
    // divider 樣式（label 中、線兩邊）= middle（也是新預設，省略不寫）
    if (sep.preset === 'header') style.linePosition = 'bottom'
    return {
      kind: 'separator',
      ...(sep.label ? { label: sep.label } : {}),
      ...(Object.keys(style).length ? { style } : {}),
      ...(o.color ? { color: o.color } : {}),
    }
  }
  if (Array.isArray(o.tags)) {
    const buttons = o.tags.map(migrateLegacyButton).filter((b: Button | null): b is Button => b !== null)
    return { kind: 'buttons', buttons, ...(o.color ? { color: o.color } : {}) }
  }
  return null
}

// --- type guards ---
// strict additive 策略：只驗 discriminant + required 欄位。未知欄位由 JS 物件天然 tolerate。
// 未來新增功能用 optional 欄位 / 新 union variant，這些 guard 不需要改動。

function isValidButton(x: unknown): x is Button {
  if (!x || typeof x !== 'object') return false
  const o = x as any
  if (o.kind === 'tag') return Array.isArray(o.tags) && o.tags.every((t: unknown) => typeof t === 'string' && t !== '')
  if (o.kind === 'url') return typeof o.url === 'string' && o.url !== ''
  if (o.kind === 'spacer') {
    return (o.mode === 'flex' || o.mode === 'fixed')
      && (o.width === undefined || (typeof o.width === 'number' && Number.isFinite(o.width) && o.width > 0))
  }
  return false
}

export function isValidLine(x: unknown): x is Line {
  if (!x || typeof x !== 'object') return false
  const o = x as any
  if (o.kind === 'buttons') return Array.isArray(o.buttons) && o.buttons.every(isValidButton)
  if (o.kind === 'separator') return true
  return false
}

interface ProfilesData {
  active: number
  profiles: Profile[]
  deleted?: Profile[]
}

function isValidProfile(x: unknown): x is Profile {
  if (!x || typeof x !== 'object') return false
  const o = x as Record<string, unknown>
  return typeof o.name === 'string'
    && Array.isArray(o.lines)
    && o.lines.every(isValidLine)
}

function isValidProfilesData(x: unknown): x is ProfilesData {
  if (!x || typeof x !== 'object') return false
  const o = x as Record<string, unknown>
  return typeof o.active === 'number'
    && Array.isArray(o.profiles) && o.profiles.every(isValidProfile)
    && (o.deleted === undefined || (Array.isArray(o.deleted) && o.deleted.every(isValidProfile)))
}

// load 時對每個 line 跑 migration。已是新格式直接 return；舊格式轉換後 isValidLine
// 會接住。drop 掉的 line 是 corrupted/empty/不認識的 entry。
// 舊版欄位叫 `tagLines`（已 rename 為 `lines`），這裡同時接受兩個 key。
function migrateProfile(p: any): Profile | null {
  if (!p || typeof p !== 'object' || typeof p.name !== 'string') return null
  const rawLines = Array.isArray(p.lines) ? p.lines : Array.isArray(p.tagLines) ? p.tagLines : null
  if (!rawLines) return null
  const lines = rawLines.map(migrateLegacyLine).filter((l: Line | null): l is Line => l !== null && isValidLine(l))
  return { name: p.name, lines, ...(p.isDefault ? { isDefault: true } : {}) }
}

function migrateProfilesData(data: any): ProfilesData | null {
  if (!data || typeof data !== 'object' || typeof data.active !== 'number' || !Array.isArray(data.profiles)) return null
  const profiles = data.profiles.map(migrateProfile).filter((p: Profile | null): p is Profile => p !== null)
  if (!profiles.length) return null
  const deleted = Array.isArray(data.deleted) ? data.deleted.map(migrateProfile).filter((p: Profile | null): p is Profile => p !== null) : undefined
  return { active: data.active, profiles, ...(deleted ? { deleted } : {}) }
}

// 解析失敗時備份原始 JSON 到 corruptedProfiles reactive list。
// 透過 startAutoSave 的 watcher 持久化到 KEYS.corrupted（陣列格式）。
// 使用者可在 SettingsPopup「損壞的資料」section 查看 / 匯出 / 永久刪除。
function backupCorrupted(raw: string, reason: string) {
  corruptedProfiles.push({ raw, savedAt: Date.now(), reason })
  console.error(`[eqt] profiles parse failed (${reason}). Preserved in corrupted list (see SettingsPopup → 損壞的資料).`)
}

// --- reactive state (profiles) ---

export const profiles = reactive<Profile[]>([])
export const deletedProfiles = reactive<Profile[]>([])
export const corruptedProfiles = reactive<CorruptedProfile[]>([])
export const activeProfileIdx = ref(0)
export const lines = reactive<Line[]>([])

// 舊版 default line definitions 會把 separator 的視覺預設 `textAlign: left`
// 寫進 profile。新增全域 separator 對齊後，這個顯式值會遮住 fallback。
// isDefault profile 尚未被使用者修改，可安全移除舊內建值；其他 style 保留。
// deletedProfiles 也要跑：被刪除的 default profile 復原時直接 push 回
// profiles、不會再經過這裡，舊值會一路殘留。
function normalizeDefaultProfileLineAlignment(): void {
  for (const profile of [...profiles, ...deletedProfiles]) {
    if (!profile.isDefault) continue
    for (const line of profile.lines) {
      if (line.kind !== 'separator' || line.style?.textAlign === undefined) continue
      const style = { ...line.style }
      delete style.textAlign
      line.style = Object.keys(style).length ? style : undefined
    }
  }
}

function normalizeButtonUrls(): void {
  for (const profile of [...profiles, ...deletedProfiles]) {
    for (const line of profile.lines) {
      if (line.kind !== 'buttons') continue
      for (const b of line.buttons) {
        if (b.kind !== 'url') continue
        b.url = toAbsoluteUrl(b.url)?.href ?? b.url
      }
    }
  }
}

// --- load from GM ---

export async function loadStore(): Promise<void> {
  const [savedProfiles, savedSettings, savedCorrupted] = await Promise.all([
    cacheGet(KEYS.profiles),
    cacheGet(KEYS.settings),
    cacheGet(KEYS.corrupted),
  ])

  // corrupted list — 先載入既有列表，這樣 backupCorrupted 在 parse profiles 失敗時可以 append
  if (savedCorrupted) {
    try {
      const arr: unknown = JSON.parse(savedCorrupted)
      if (Array.isArray(arr)) {
        const valid = arr.filter((c): c is CorruptedProfile =>
          !!c && typeof c === 'object'
            && typeof (c as any).raw === 'string'
            && typeof (c as any).savedAt === 'number'
            && typeof (c as any).reason === 'string'
        )
        corruptedProfiles.splice(0, corruptedProfiles.length, ...valid)
      }
      // 舊版單一 raw string 格式不 migrate（不是 JSON array），忽略
    } catch { /* parse 失敗忽略（譬如舊單 string 格式） */ }
  }

  // profiles — 先試 strict 驗證，失敗就跑一次 legacy migration。兩者都失敗才備份 + 用 default。
  let loaded = false
  if (savedProfiles) {
    try {
      const raw: unknown = JSON.parse(savedProfiles)
      const data = isValidProfilesData(raw) ? raw : migrateProfilesData(raw)
      if (!data) throw new Error('schema mismatch')
      profiles.splice(0, profiles.length, ...data.profiles)
      deletedProfiles.splice(0, deletedProfiles.length, ...(data.deleted ?? []))
      activeProfileIdx.value = Math.min(Math.max(data.active, 0), profiles.length - 1)
      loaded = true
    } catch (err) {
      backupCorrupted(savedProfiles, (err as Error).message)
    }
  }
  if (!loaded) {
    profiles.splice(0, profiles.length, { name: t('default.profileName'), lines: getDefaultLines(), isDefault: true })
    activeProfileIdx.value = 0
  }

  normalizeDefaultProfileLineAlignment()
  normalizeButtonUrls()

  lines.splice(0, lines.length, ...profiles[activeProfileIdx.value].lines)

  // settings
  const parsed = savedSettings ? JSON.parse(savedSettings) as Partial<Settings & { locale?: Locale | '' }> : {}
  loadAllSettings(parsed)
  // legacy migration：舊版單一 newTabActive / galleryNewTabActive 拆成左右各自
  // 的開關。首次以新版載入時把舊值播種到同 scope 兩側；新 key 一旦被存過就不再看舊值
  const legacy = parsed as {
    newTabActive?: unknown
    galleryNewTabActive?: unknown
    searchPanelLangMode?: unknown
    searchPanelShowZh?: unknown
    searchPanelShowCJK?: unknown
    tagBarEnabled?: unknown
    showSearchPanel?: unknown
    tagStylePreset?: unknown
  }
  const legacyStyle = LEGACY_TAG_STYLES[String(legacy.tagStylePreset)]
  if (legacyStyle && !('tagShape' in parsed)) {
    refs.tagShape.value = legacyStyle.shape
    refs.tagShadow.value = legacyStyle.shadow
    refs.tagPress.value = legacyStyle.press
  }
  // 舊版標籤列與搜尋面板各是一個開關
  if (legacy.tagBarEnabled === false && !('tagBarDisplay' in parsed)) refs.tagBarDisplay.value = 'off'
  if (legacy.showSearchPanel === false && !('searchPanelDisplay' in parsed)) refs.searchPanelDisplay.value = 'off'
  // 舊版的搜尋面板分「跟著 UI 語言／中英切換／只顯示英文」三種模式，英文那面就是現在的原文。
  // 明確選過只顯示英文、或在切換模式下停在英文的，升級後留在原文；
  // 非中文介面沒動過的 auto 本來就只能看英文，改成新的乾淨名稱
  if (!('searchPanelShowRaw' in parsed)) {
    const showZh = typeof legacy.searchPanelShowZh === 'boolean' ? legacy.searchPanelShowZh : legacy.searchPanelShowCJK
    const zhUi = (parsed.locale || detectLocale()).startsWith('zh')
    const toggled = legacy.searchPanelLangMode === 'toggle' || (legacy.searchPanelLangMode !== 'english-only' && zhUi)
    if (legacy.searchPanelLangMode === 'english-only' || (toggled && showZh === false)) refs.searchPanelShowRaw.value = true
  }
  if (typeof legacy.newTabActive === 'boolean' && !('dblClickLeftNewTabActive' in parsed)) {
    refs.dblClickLeftNewTabActive.value = legacy.newTabActive
    refs.dblClickRightNewTabActive.value = legacy.newTabActive
  }
  if (typeof legacy.galleryNewTabActive === 'boolean' && !('galleryDblClickLeftNewTabActive' in parsed)) {
    refs.galleryDblClickLeftNewTabActive.value = legacy.galleryNewTabActive
    refs.galleryDblClickRightNewTabActive.value = legacy.galleryNewTabActive
  }
  setLocale(parsed.locale ? parsed.locale as Locale : detectLocale())
}

// --- profile switching ---

let localeChanging = false

function syncLinesToActiveProfile() {
  const p = profiles[activeProfileIdx.value]
  p.lines = JSON.parse(JSON.stringify(lines))
  if (p.isDefault && !localeChanging) p.isDefault = false
}

export function switchProfile(idx: number): void {
  if (idx < 0 || idx >= profiles.length || idx === activeProfileIdx.value) return
  syncLinesToActiveProfile()
  activeProfileIdx.value = idx
  lines.splice(0, lines.length, ...profiles[idx].lines)
}

export function renameProfile(idx: number, name: string): void {
  profiles[idx].name = name
  saveProfiles()
}

export function createProfile(name: string): void {
  syncLinesToActiveProfile()
  const lineCount = lines.length
  const emptyLines = (): Line[] => Array.from({ length: lineCount }, () => ({ kind: 'buttons', buttons: [] }))
  profiles.push({ name, lines: emptyLines() })
  activeProfileIdx.value = profiles.length - 1
  lines.splice(0, lines.length, ...emptyLines())
}

export function deleteProfile(idx: number): void {
  if (profiles.length <= 1) return
  syncLinesToActiveProfile()
  const [removed] = profiles.splice(idx, 1)
  deletedProfiles.push(removed)
  const active = activeProfileIdx.value
  const newIdx = idx < active ? active - 1 : Math.min(idx, profiles.length - 1)
  activeProfileIdx.value = newIdx
  lines.splice(0, lines.length, ...profiles[newIdx].lines)
}

export function restoreProfile(idx: number): void {
  const [restored] = deletedProfiles.splice(idx, 1)
  profiles.push(restored)
}

export function purgeProfile(idx: number): void {
  deletedProfiles.splice(idx, 1)
}

export function purgeCorrupted(idx: number): void {
  corruptedProfiles.splice(idx, 1)
}

export function reorderProfiles(fromIdx: number, toIdx: number): void {
  if (fromIdx === toIdx) return
  syncLinesToActiveProfile()
  const [moved] = profiles.splice(fromIdx, 1)
  profiles.splice(toIdx, 0, moved)
  // update activeProfileIdx to follow the active profile
  const active = activeProfileIdx.value
  if (active === fromIdx) {
    activeProfileIdx.value = toIdx
  } else if (fromIdx < active && toIdx >= active) {
    activeProfileIdx.value = active - 1
  } else if (fromIdx > active && toIdx <= active) {
    activeProfileIdx.value = active + 1
  }
  saveProfiles()
}

export function updateProfileLines(idx: number, newLines: Line[]): void {
  profiles[idx].lines = newLines
  if (profiles[idx].isDefault) profiles[idx].isDefault = false
  if (idx === activeProfileIdx.value) {
    lines.splice(0, lines.length, ...newLines)
    // watcher on `lines` will call saveProfiles()
  } else {
    saveProfiles()
  }
}

export function moveLineToProfile(lineIdx: number, targetProfileIdx: number): void {
  if (lineIdx < 0 || lineIdx >= lines.length) return
  if (targetProfileIdx < 0 || targetProfileIdx >= profiles.length || targetProfileIdx === activeProfileIdx.value) return
  const [moved] = lines.splice(lineIdx, 1)
  profiles[targetProfileIdx].lines.push(JSON.parse(JSON.stringify(moved)))
  if (profiles[targetProfileIdx].isDefault) profiles[targetProfileIdx].isDefault = false
  saveProfiles()
}

// 把 button 追加到 lineList 的最後一個普通行；只有 separator 或空列表時
// 建一個普通行承接。跨 profile 搬移與 TagBar 的「新增空位」入口共用這條
// 承接政策——政策若要改（例如跳過某類行、限制每行數量）只改這裡。
export function appendToLastButtonLine(lineList: Line[], button: Button): void {
  for (let i = lineList.length - 1; i >= 0; i--) {
    const candidate = lineList[i]
    if (candidate.kind === 'buttons') {
      candidate.buttons.push(button)
      return
    }
  }
  lineList.push({ kind: 'buttons', buttons: [button] })
}

export function moveButtonToProfile(lineIdx: number, buttonIdx: number, targetProfileIdx: number): void {
  const sourceLine = lines[lineIdx]
  if (!sourceLine || sourceLine.kind !== 'buttons' || buttonIdx < 0 || buttonIdx >= sourceLine.buttons.length) return
  if (targetProfileIdx < 0 || targetProfileIdx >= profiles.length || targetProfileIdx === activeProfileIdx.value) return

  const [moved] = sourceLine.buttons.splice(buttonIdx, 1)
  const targetProfile = profiles[targetProfileIdx]
  // Profile 是目標層級，沒有要求使用者再選一次 row
  appendToLastButtonLine(targetProfile.lines, JSON.parse(JSON.stringify(moved)) as Button)
  if (targetProfile.isDefault) targetProfile.isDefault = false
  saveProfiles()
}

// --- auto-save on change ---

function saveProfiles() {
  syncLinesToActiveProfile()
  cacheSet(KEYS.profiles, JSON.stringify({
    active: activeProfileIdx.value,
    profiles: profiles.map(p => ({ name: p.name, lines: p.lines, ...(p.isDefault ? { isDefault: true } : {}) })),
    deleted: deletedProfiles.map(p => ({ name: p.name, lines: p.lines, ...(p.isDefault ? { isDefault: true } : {}) })),
  }))
}

function saveSettings() {
  cacheSet(KEYS.settings, JSON.stringify(serializeAllSettings()))
}

function saveCorrupted() {
  cacheSet(KEYS.corrupted, JSON.stringify(corruptedProfiles))
}

export function startAutoSave(): void {
  watch([lines, deletedProfiles], saveProfiles)
  watch(corruptedProfiles, saveCorrupted, { deep: true })
  // locale 是從 useI18n import 的獨立 ref，不在 refs 物件裡——明確加進 watch list
  watch([...Object.values(refs), locale], saveSettings, { deep: true })

  // When locale changes, update default profiles' labels
  watch(locale, async () => {
    localeChanging = true
    for (const p of profiles) {
      if (!p.isDefault) continue
      p.name = t('default.profileName')
      p.lines = getDefaultLines()
      if (activeProfileIdx.value === profiles.indexOf(p)) {
        lines.splice(0, lines.length, ...p.lines)
      }
    }
    await nextTick()
    localeChanging = false
  })
}
