import { describe, expect, it } from 'vitest'
import { fc, test } from '@fast-check/vitest'
import { layoutWall, rowIndexAt } from './tagWallLayout'

const SIZES = { head: 24, chip: 22, gap: 4 }

const wall = fc.record({
  // 每一段是一個分類，裡面是每顆的寬度
  groups: fc.array(fc.array(fc.integer({ min: 10, max: 300 }), { minLength: 1, maxLength: 12 }), { maxLength: 5 }),
  room: fc.integer({ min: 50, max: 250 }),
}).map(({ groups, room }) => {
  const chips = groups.flatMap((widths, ns) => widths.map(width => ({ ns: `ns${ns}`, width })))
  return { chips, room, rows: layoutWall(chips.length, i => chips[i].ns, i => chips[i].width, room, SIZES) }
})

describe('layoutWall', () => {
  test.prop([wall])('每顆依序剛好出現一次，一排只放同一類', ({ chips, rows }) => {
    expect(rows.flatMap(row => chips.slice(row.from, row.to))).toEqual(chips)
    for (const row of rows) for (const chip of chips.slice(row.from, row.to)) expect(chip.ns).toBe(row.ns)
  })

  test.prop([wall])('不超過可用寬度，除非那一顆自己就比整排寬', ({ chips, room, rows }) => {
    for (const row of rows.filter(row => row.to - row.from > 1)) {
      const widths = chips.slice(row.from, row.to).reduce((sum, chip) => sum + chip.width, 0)
      expect(widths + SIZES.gap * (row.to - row.from - 1)).toBeLessThanOrEqual(room)
    }
  })

  test.prop([wall])('上下排不重疊', ({ rows }) => {
    for (let i = 1; i < rows.length; i++) {
      const above = rows[i - 1]
      expect(rows[i].top).toBeGreaterThanOrEqual(above.top + (above.from === above.to ? SIZES.head : SIZES.chip))
    }
  })
})

describe('rowIndexAt', () => {
  it('落在排與排之間的縫，算上面那一排', () => {
    const rows = layoutWall(3, () => 'a', () => 100, 100, SIZES)
    expect(rows.map(row => row.top)).toEqual([0, 24, 50, 76])
    expect(rowIndexAt(rows, -5)).toBe(0)
    expect(rowIndexAt(rows, 48)).toBe(1)
    expect(rowIndexAt(rows, 50)).toBe(2)
    expect(rowIndexAt(rows, 9999)).toBe(3)
  })
})
