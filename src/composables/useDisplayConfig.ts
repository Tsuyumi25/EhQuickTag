import { computed } from 'vue'
import { searchPanelLangMode, searchPanelShowZh, convertToTraditional } from '@/services/store'
import { isZhLocale, isTWLocale, locale } from '@/composables/useI18n'
import { toTW } from '@/services/tags/cjkDict'
import { localeNamesLocale, type TagEntry } from '@/services/tags/tagDb'

// === SearchPanel / SuggestionList 中文顯示邏輯：解析 langMode + showZh + 簡轉繁 ===
//
// 兩個 consumer 原本各抱一份對稱的 effectiveConvertTW + zhDisplay/zhName 邏輯，
// 改 convertToTraditional 解析（譬如加 zh-HK）要兩處分頭改、漏一處就分裂。
// 統一抽出來後第三個 consumer 出現也是 free 接上來。
//
// resolvedMode + effectiveShowZh 是 SearchPanel 特有需求（SuggestionList 純 locale-
// based 顯示翻譯、沒 toggle 控制），但跟 effectiveConvertTW 同源於「resolve 顯示語言」
// 邏輯、放在一起讀著清楚——SuggestionList 不取就不取，TS 不會抱怨。

export function useDisplayConfig() {
  // 標籤譯名用哪種語言：中文介面用 EhTagTranslation 的中文，日韓介面在該 locale
  // 的譯名載入後用日韓譯名（localeNames.ts），其餘不翻
  const tagNameLang = computed<'zh' | 'local' | null>(() => {
    if (isZhLocale()) return 'zh'
    if (localeNamesLocale.value !== null && localeNamesLocale.value === locale.value) return 'local'
    return null
  })

  // 'auto' 跟著 UI locale 走：有譯名可顯示 → 'toggle'、其他 → 'english-only'。
  // 使用者切 UI 語言時自動跟著變，不需要再回 settings 手動調
  const resolvedMode = computed<'toggle' | 'english-only'>(() => {
    if (searchPanelLangMode.value === 'auto') return tagNameLang.value ? 'toggle' : 'english-only'
    return searchPanelLangMode.value
  })

  // english-only 模式強制忽略 showZh 偏好；toggle 模式才看 showZh ref
  const effectiveShowZh = computed(() => resolvedMode.value === 'toggle' && searchPanelShowZh.value)

  // convertToTraditional 'auto' = zh-TW on、其他 off。'on' 才需要 toTW——
  // EhTagTranslation DB 原文是簡體中文
  const effectiveConvertTW = computed(() => {
    if (convertToTraditional.value === 'auto') return isTWLocale()
    return convertToTraditional.value === 'on'
  })

  // 中文名稱繁化 helper：effectiveConvertTW on 時跑 toTW、否則原文直通
  function zhDisplay(name: string): string {
    return effectiveConvertTW.value ? toTW(name) : name
  }

  /** 照 UI locale 翻好的標籤名；沒有譯名回 null，呼叫端退回英文原文 */
  function translatedName(entry: TagEntry | undefined): string | null {
    if (!entry) return null
    if (tagNameLang.value === 'zh') return zhDisplay(entry.name)
    if (tagNameLang.value === 'local') return entry.localName || null
    return null
  }

  /**
   * 搜尋面板切換鈕用的譯名。這顆鈕在沒有在地譯名的介面（英文，或日韓譯名沒載入）
   * 也能從設定手動打開，那時一直以來顯示的是中文，維持不變
   */
  function panelName(entry: TagEntry): string | null {
    return tagNameLang.value === null ? zhDisplay(entry.name) : translatedName(entry)
  }

  return { tagNameLang, resolvedMode, effectiveShowZh, effectiveConvertTW, zhDisplay, translatedName, panelName }
}
