// 上次從 EH 讀到的標籤集與門檻。開頁先拿它預覽，EH 回應了再對一次

import type { TagSetSnapshot } from '@/composables/useEhMyTagsHost'
import { readDownload, saveDownload } from '@/services/downloadCache'

const SCHEMA = 1

export interface LastSeen {
  /** 當時選單裡的每一組，包含沒啟用的 */
  order: string[]
  threshold: number | null
  sets: TagSetSnapshot[]
}

/** 同一個瀏覽器可能換帳號登入，各記各的 */
const keyOf = (account: number) => `mytags_last_seen_${account}`

/** 標籤集增減過就不算數：少一組也算得出名單，看起來完整，去向卻是錯的 */
export function readLastSeen(account: number, order: readonly string[]): Promise<LastSeen | null> {
  return readDownload(keyOf(account), Infinity, (text) => {
    const saved = JSON.parse(text) as LastSeen & { schema: number }
    return saved.schema === SCHEMA && saved.order.join() === order.join() ? saved : null
  })
}

export function saveLastSeen(account: number, seen: LastSeen): void {
  saveDownload(keyOf(account), JSON.stringify({ schema: SCHEMA, ...seen }))
}
