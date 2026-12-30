import { ref, watch, type Ref } from 'vue'
import type { TagEntry } from '@/services/tags/tagDb'

/** 輸入框配標籤牆的鍵盤操作：上下鍵移游標，Enter 挑中 */
export function useTagWallCursor({ entries, query, inspect, pick }: {
  entries: Ref<TagEntry[]>
  query: Ref<string>
  inspect: (entry: TagEntry) => void
  pick: (entry: TagEntry) => void
}): { selectedIdx: Ref<number>, onKeydown: (event: KeyboardEvent) => void } {
  // 按過上下鍵才有；-1 是沒有
  const selectedIdx = ref(-1)
  watch(entries, () => { selectedIdx.value = -1 })

  function moveTo(index: number): void {
    selectedIdx.value = index
    inspect(entries.value[index])
  }

  function onKeydown(event: KeyboardEvent): void {
    // 輸入法組字時的上下鍵與 Enter 是在選字
    if (event.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (selectedIdx.value < entries.value.length - 1) moveTo(selectedIdx.value + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (selectedIdx.value > 0) moveTo(selectedIdx.value - 1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      // 沒用上下鍵挑過，打了字就取最相關的第一顆；什麼都沒打時畫面上看不出會選到誰，不動作
      const entry = entries.value[selectedIdx.value] ?? (query.value.trim() ? entries.value[0] : undefined)
      if (!entry) return
      pick(entry)
      inspect(entry)
    }
  }

  return { selectedIdx, onKeydown }
}
