import { watch } from 'vue'
import { locale } from '@/composables/useI18n'
import { setLocaleNames, type LocaleNames } from '@/services/tags/tagDb'

/**
 * 日韓標籤譯名（scripts/gen-locale-tags.py 產生的 data/tags-*.json）跟著 UI locale 載入。
 *
 * 目前只在 dev 載入，由 vite dev server 直接供檔；build 時 import.meta.env.DEV 是常數
 * false，整段被刪掉，userscript 行為跟沒有這份字典時一樣。
 *
 * 網址刻意用 origin 字串拼：`new URL(\`…${l}…\`, import.meta.url)` 會被 vite 認成
 * asset 寫法改寫成 glob import，build 時就會把兩份字典打包進去。
 */
export function watchLocaleNames(): void {
  if (!import.meta.env.DEV) return
  const origin = new URL(import.meta.url).origin
  watch(locale, async (l) => {
    if (l !== 'ja' && l !== 'ko') {
      setLocaleNames(null, null)
      return
    }
    try {
      const res = await fetch(`${origin}/data/tags-${l}.json`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const names = await res.json() as LocaleNames
      // 抓的途中又切了 locale，這份已經不是現在要的
      if (locale.value === l) setLocaleNames(l, names)
    } catch (e) {
      console.error(`[localeNames] ${l} load failed:`, e)
    }
  }, { immediate: true })
}
