import { computed, type ComputedRef } from 'vue'
import { useMyTagsPalette } from '@/composables/useMyTagsPalette'
import { sortByNamespace } from '@/services/listing/tagGroups'
import { toCN } from '@/services/tags/cjkDict'
import { DEFAULT_NS_ORDER, entryForTag, tagDbVersion, type TagEntry } from '@/services/tags/tagDb'

/** 有 My Tags 顏色的標籤：清單是 My Tags 本身，照固定的 namespace 順序排，同一類裡維持 My Tags 的順序；查詢字串只做包含比對。
    資料庫的中文名是簡體，打繁體要先轉過才比得到 */
export function useMyTagsEntries(query: () => string, namespace: () => string | null): ComputedRef<TagEntry[]> {
  const palette = useMyTagsPalette()
  return computed(() => {
    void tagDbVersion.value
    const ns = namespace()
    const needle = query().trim().toLowerCase()
    const needleCN = toCN(needle)
    const entries = Object.keys(palette.value ?? {}).map(entryForTag).filter(entry =>
      (!ns || entry.ns === ns)
      && (!needle || entry.fullTag.includes(needle) || entry.rawLow.includes(needle) || entry.nameLow.includes(needle) || entry.nameLow.includes(needleCN) || entry.localNameLow.includes(needle)))
    return sortByNamespace(entries, entry => entry.ns, DEFAULT_NS_ORDER)
  })
}
