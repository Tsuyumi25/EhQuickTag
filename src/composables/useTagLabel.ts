// 把 `ns:raw` 變成畫得出來的東西：翻譯後的名稱 + 圖示 + 命名空間標籤。
//
// GalleryTagList 內嵌了同一套邏輯（buildChipView）。這裡抽出來給 /mytags 面板
// 用——那頁的標籤跨所有命名空間，沒有 row label 可掛，每個 chip 得自帶 ns。

import { computed } from 'vue'
import { findEntryByNsTag, DEFAULT_NS_ORDER, tagDbVersion } from '@/services/tags/tagDb'
import { useDisplayConfig } from '@/composables/useDisplayConfig'
import { t } from '@/composables/useI18n'

const KNOWN_NS = new Set<string>(DEFAULT_NS_ORDER)

export interface TagLabel {
  ns: string
  raw: string
  /** 照 UI locale 翻好的顯示名（中文套過繁簡設定），沒譯名就是原文 */
  display: string
  /** 命名空間的在地化名稱；EhTagTranslation 沒收錄的 ns 直接用原文 */
  nsLabel: string
  /** 一個標籤一行字時的寫法：「命名空間:名稱」，沒有命名空間就只有名稱 */
  text: string
  iconUrl?: string
}

export function useTagLabel() {
  const { translatedNameOf } = useDisplayConfig()

  // tagDb 是 async 載入的，載完只 bump tagDbVersion——不建立這條依賴的話，
  // 消費端的 computed 不會重算，chip 會一直停在英文原文
  const label = computed(() => {
    void tagDbVersion.value

    return (full: string): TagLabel => {
      const colon = full.indexOf(':')
      const ns = colon > 0 ? full.slice(0, colon) : ''
      const raw = colon > 0 ? full.slice(colon + 1) : full
      const entry = findEntryByNsTag(ns, raw)
      const display = translatedNameOf(ns, raw) ?? raw
      const nsLabel = KNOWN_NS.has(ns) ? t(`ns.${ns}`) : ns
      return {
        ns,
        raw,
        display,
        nsLabel,
        text: nsLabel ? `${nsLabel}:${display}` : display,
        iconUrl: entry?.iconUrl,
      }
    }
  })

  return { label }
}
