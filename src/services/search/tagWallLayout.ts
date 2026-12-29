/** 標籤牆的一排，放第 from 到 to - 1 顆；from === to 的是分類名 */
export interface WallRow { ns: string, top: number, from: number, to: number }

/** 照順序一排一排放滿，換分類就另起一段；同一類的必須已經排在一起。標籤庫有四萬多顆，所以逐顆用索引問，不先組陣列 */
export function layoutWall(
  count: number,
  nsOf: (index: number) => string,
  widthOf: (index: number) => number,
  room: number,
  sizes: { head: number, chip: number, gap: number },
): WallRow[] {
  const out: WallRow[] = []
  let top = 0
  let used = 0
  let row: WallRow | null = null
  let current: string | null = null
  for (let index = 0; index < count; index++) {
    const ns = nsOf(index)
    if (ns !== current) {
      current = ns
      if (out.length) top += sizes.gap
      out.push({ ns, top, from: index, to: index })
      top += sizes.head
      row = null
    }
    const width = widthOf(index)
    if (row && used + sizes.gap + width <= room) {
      used += sizes.gap + width
      row.to = index + 1
    } else {
      row = { ns, top, from: index, to: index + 1 }
      out.push(row)
      top += sizes.chip + sizes.gap
      used = width
    }
  }
  return out
}

/** 標籤牆照 namespace 分段，同一類要排在一起，上下鍵才會照畫面順序走 */
export function groupForWall<T extends { ns: string }>(entries: readonly T[]): T[] {
  const groups = new Map<string, T[]>()
  for (const entry of entries) {
    const group = groups.get(entry.ns)
    if (group) group.push(entry)
    else groups.set(entry.ns, [entry])
  }
  return [...groups.values()].flat()
}

/** 高度 y 落在第幾排；比第一排還高的算第一排 */
export function rowIndexAt(rows: readonly WallRow[], y: number): number {
  let low = 0
  let high = rows.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (rows[mid].top <= y) low = mid
    else high = mid - 1
  }
  return low
}
