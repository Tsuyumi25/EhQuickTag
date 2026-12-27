import { computed, type ComputedRef } from 'vue'
import { useMyTagsPalette } from '@/composables/useMyTagsPalette'
import { entryForTag, tagDbVersion, type TagEntry } from '@/services/tags/tagDb'

/** 有 My Tags 顏色的標籤：清單是 My Tags 本身，照 My Tags 的順序，查詢字串只做包含比對 */
export function useMyTagsEntries(query: () => string, namespace: () => string | null): ComputedRef<TagEntry[]> {
  const palette = useMyTagsPalette()
  return computed(() => {
    void tagDbVersion.value
    const ns = namespace()
    const needle = query().trim().toLowerCase()
    return Object.keys(palette.value ?? {}).map(entryForTag).filter(entry =>
      (!ns || entry.ns === ns)
      && (!needle || entry.fullTag.includes(needle) || entry.rawLow.includes(needle) || entry.nameLow.includes(needle) || entry.localNameLow.includes(needle)))
  })
}
