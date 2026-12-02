import { shallowRef } from 'vue'
import { fetchThumbs, GDATA_BATCH, type GalleryRef } from '@/composables/useEhSearchListing'
import { cacheGet, cacheSet } from '@/services/gmStorage'
import { missingCoverBatches, parseCoverCache, pruneCovers, serializeCoverCache } from '@/services/tagStats/covers'

const STORAGE_KEY = 'eqt_tagstats_covers'
// EHWiki API 頁：一批 25 本，連續 4–5 次通常沒事，之後要等 5 秒左右
const BURST = 4
const BURST_PAUSE_MS = 5000

const covers = shallowRef(new Map<number, string>())
let loaded: Promise<void> | null = null
const inFlight = new Set<number>()

async function loadCache(): Promise<void> {
  covers.value = parseCoverCache(await cacheGet(STORAGE_KEY))
}

/**
 * 把 refs 裡還沒有封面的補齊，並把快取修剪到 keep 這些圖庫。
 * 封面只是輔助辨認：gdata 失敗就留著沒有封面的樣子，不擋紀錄本身
 */
async function ensureCovers(refs: readonly GalleryRef[], keep: ReadonlySet<number>): Promise<void> {
  await (loaded ??= loadCache())
  const batches = missingCoverBatches(refs.filter(r => !inFlight.has(r.gid)), covers.value, GDATA_BATCH)
  let changed = false
  for (const [i, batch] of batches.entries()) {
    if (i > 0 && i % BURST === 0) {
      const pause = Promise.withResolvers<void>()
      setTimeout(pause.resolve, BURST_PAUSE_MS)
      await pause.promise
    }
    for (const r of batch) inFlight.add(r.gid)
    try {
      const thumbs = await fetchThumbs(batch)
      if (thumbs.size) {
        covers.value = new Map([...covers.value, ...thumbs])
        changed = true
      }
    } catch {
      // 封面拿不到就算了，下次打開再補
    } finally {
      for (const r of batch) inFlight.delete(r.gid)
    }
  }
  const pruned = pruneCovers(covers.value, keep)
  if (pruned.size !== covers.value.size) {
    covers.value = pruned
    changed = true
  }
  if (changed) await cacheSet(STORAGE_KEY, serializeCoverCache(covers.value))
}

export function useTagStatsCovers() {
  return { covers, ensureCovers }
}
