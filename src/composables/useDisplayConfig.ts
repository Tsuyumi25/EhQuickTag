import { computed } from 'vue'
import { searchPanelLangMode, searchPanelShowZh, effectiveTagLanguage } from '@/services/store'
import { toTW } from '@/services/tags/cjkDict'
import { localeNamesLanguage, type TagEntry } from '@/services/tags/tagDb'

// === 標籤名稱顯示邏輯：解析標籤語言 + SearchPanel 的 langMode / showZh ===
//
// 所有顯示標籤名的 consumer 都走 translatedName，標籤語言的解析只有這一處。
//
// resolvedMode + effectiveShowZh 是 SearchPanel 特有需求（其他 consumer 純由標籤
// 語言決定、沒 toggle 控制），但同源於「resolve 顯示語言」邏輯、放在一起讀著清楚。

export function useDisplayConfig() {
  // 譯名來源：中文出自 EhTagTranslation DB，日韓等 localeNames.ts 的譯名載入後才有，
  // English 不翻
  const tagNameLang = computed<'zh' | 'local' | null>(() => {
    const lang = effectiveTagLanguage.value
    if (lang === 'zh-Hans' || lang === 'zh-Hant') return 'zh'
    if (lang !== 'en' && localeNamesLanguage.value === lang) return 'local'
    return null
  })

  // 'auto'：有譯名可顯示 → 'toggle'、其他 → 'english-only'。
  // 使用者換標籤語言時自動跟著變，不需要再回 settings 手動調
  const resolvedMode = computed<'toggle' | 'english-only'>(() => {
    if (searchPanelLangMode.value === 'auto') return tagNameLang.value ? 'toggle' : 'english-only'
    return searchPanelLangMode.value
  })

  // english-only 模式強制忽略 showZh 偏好；toggle 模式才看 showZh ref
  const effectiveShowZh = computed(() => resolvedMode.value === 'toggle' && searchPanelShowZh.value)

  // EhTagTranslation DB 原文是簡體中文，繁體才需要 toTW
  function zhDisplay(name: string): string {
    return effectiveTagLanguage.value === 'zh-Hant' ? toTW(name) : name
  }

  /** 照標籤語言翻好的標籤名；沒有譯名回 null，呼叫端退回英文原文 */
  function translatedName(entry: TagEntry | undefined): string | null {
    if (!entry) return null
    if (tagNameLang.value === 'zh') return zhDisplay(entry.name)
    if (tagNameLang.value === 'local') return entry.localName || null
    return null
  }

  return { tagNameLang, resolvedMode, effectiveShowZh, zhDisplay, translatedName }
}
