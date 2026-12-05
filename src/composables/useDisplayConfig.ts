import { computed } from 'vue'
import { effectiveTagLanguage } from '@/services/store'
import { toTW } from '@/services/tags/cjkDict'
import { findEntryByNsTag, localeNameOf, localeNamesLanguage, type TagEntry } from '@/services/tags/tagDb'

// === 標籤名稱顯示邏輯：解析標籤語言 ===
//
// 所有顯示標籤名的 consumer 都走 translatedName，標籤語言的解析只有這一處。

export type NameCase = 'lower' | 'title'

export function useDisplayConfig() {
  // 譯名來源：中文出自 EhTagTranslation DB，日韓等 localeNames.ts 的譯名載入後才有，
  // English 不翻
  const tagNameLang = computed<'zh' | 'local' | null>(() => {
    const lang = effectiveTagLanguage.value
    if (lang === 'zh-Hans' || lang === 'zh-Hant') return 'zh'
    if (lang !== 'en' && localeNamesLanguage.value === lang) return 'local'
    return null
  })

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

  /** 用 ns:raw 查的 translatedName，EhTT 沒收錄的標籤也拿得到日韓譯名 */
  function translatedNameOf(ns: string, raw: string): string | null {
    const entry = findEntryByNsTag(ns, raw)
    if (entry) return translatedName(entry)
    return tagNameLang.value === 'local' ? localeNameOf(ns, raw) || null : null
  }

  /**
   * 給人讀的標籤名：有譯名用譯名，沒有就把英文 tag 的底線換空白。
   * lower 照 EH 原樣全小寫，title 每個字首都大寫
   */
  function friendlyName(ns: string, tag: string, nameCase: NameCase = 'lower'): string {
    const translated = translatedNameOf(ns, tag)
    if (translated) return translated
    const spaced = tag.replace(/_/g, ' ')
    if (nameCase === 'lower') return spaced
    return spaced.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
  }

  return { tagNameLang, zhDisplay, translatedName, translatedNameOf, friendlyName }
}
