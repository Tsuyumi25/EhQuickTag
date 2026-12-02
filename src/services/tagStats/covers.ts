// 投過票的圖庫封面快取：封面網址跟著圖庫走，抓過一次就不用再抓
interface Ref {
  gid: number
  token: string
}

/** 快取裡沒有的圖庫，切成 gdata 一次吃得下的批次；同一本只問一次 */
export function missingCoverBatches<T extends Ref>(refs: readonly T[], cached: ReadonlyMap<number, string>, batchSize: number): T[][] {
  const seen = new Set<number>()
  const missing = refs.filter((r) => {
    if (cached.has(r.gid) || seen.has(r.gid)) return false
    seen.add(r.gid)
    return true
  })
  const batches: T[][] = []
  for (let i = 0; i < missing.length; i += batchSize) batches.push(missing.slice(i, i + batchSize))
  return batches
}

/** 只留還在紀錄裡的圖庫：滑出 60 天又不在 badtags 頁上的，之後也不會再顯示 */
export function pruneCovers(cached: ReadonlyMap<number, string>, keep: ReadonlySet<number>): Map<number, string> {
  return new Map([...cached].filter(([gid]) => keep.has(gid)))
}

export function parseCoverCache(raw: string | null): Map<number, string> {
  if (!raw) return new Map()
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object') return new Map()
    return new Map(Object.entries(value).flatMap(([gid, url]) => typeof url === 'string' && /^\d+$/.test(gid) ? [[Number(gid), url] as const] : []))
  } catch {
    return new Map()
  }
}

export function serializeCoverCache(covers: ReadonlyMap<number, string>): string {
  return JSON.stringify(Object.fromEntries(covers))
}
