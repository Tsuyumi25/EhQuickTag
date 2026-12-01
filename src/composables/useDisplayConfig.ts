import { computed } from 'vue'
import { effectiveTagLanguage } from '@/services/store'
import { toTW } from '@/services/tags/cjkDict'
import { localeNamesLanguage, type TagEntry } from '@/services/tags/tagDb'

// === 標籤名稱顯示邏輯：解析標籤語言 ===
//
// 所有顯示標籤名的 consumer 都走 translatedName，標籤語言的解析只有這一處。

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

  /** 給人讀的標籤名：有譯名用譯名，沒有就把英文 tag 整理成首字大寫、底線換空白 */
  function friendlyName(entry: TagEntry | undefined, tag: string): string {
    const translated = translatedName(entry)
    if (translated) return translated
    const spaced = tag.replace(/_/g, ' ')
    return spaced.charAt(0).toUpperCase() + spaced.slice(1)
  }

  return { tagNameLang, zhDisplay, translatedName, friendlyName }
}
