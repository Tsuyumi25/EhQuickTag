import { shallowRef } from 'vue'
import { fetchThumbs, GDATA_BATCH, type GalleryRef } from '@/composables/useEhSearchListing'
import { cacheDelete } from '@/services/gmStorage'

// 封面網址只放在記憶體，跟 My Tags 的樣本一樣：重新整理頁面之後再打開才重抓
const covers = shallowRef(new Map<number, string>())
// 已經排進佇列的圖庫。紀錄每接上一頁都會帶著整份清單再叫一次，只有新來的才要抓
const requested = new Set<number>()
// gdata 一批接一批打：一頁紀錄就有 4 批，幾頁接連到達時不能同時送出去
let queue: Promise<void> = Promise.resolve()

// 0.33.0 把封面網址存進過 GM storage，現在不存了；第一次用到時清掉那份舊資料
const LEGACY_KEY = 'eqt_tagstats_covers'
let legacyCleared = false

/** 封面只是輔助辨認：gdata 失敗就留著沒有封面的樣子，不擋紀錄本身 */
function ensureCovers(refs: readonly GalleryRef[]): void {
  if (!legacyCleared) {
    legacyCleared = true
    void cacheDelete(LEGACY_KEY)
  }
  const missing = refs.filter((r) => {
    if (requested.has(r.gid)) return false
    requested.add(r.gid)
    return true
  })
  for (let i = 0; i < missing.length; i += GDATA_BATCH) {
    const batch = missing.slice(i, i + GDATA_BATCH)
    queue = queue.then(async () => {
      try {
        const thumbs = await fetchThumbs(batch)
        if (thumbs.size) covers.value = new Map([...covers.value, ...thumbs])
      } catch {
        // 這批拿不到就放掉，下次清單再進來時重排
        for (const r of batch) requested.delete(r.gid)
      }
    })
  }
}

export function useTagStatsCovers() {
  return { covers, ensureCovers }
}
