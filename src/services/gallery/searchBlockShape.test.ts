import { describe, expect, it } from 'vitest'
import { test, fc } from '@fast-check/vitest'
import { searchBlockShape, SEARCH_BLOCK_GAP, type Box } from './searchBlockShape'

const inside = (b: Box, w: number, h: number): boolean =>
  b.x >= -1e-6 && b.y >= -1e-6 && b.x + b.width <= w + 1e-6 && b.y + b.height <= h + 1e-6

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width - 1e-6 && b.x < a.x + a.width - 1e-6 && a.y < b.y + b.height - 1e-6 && b.y < a.y + a.height - 1e-6

describe('searchBlockShape', () => {
  it('還沒量到尺寸時不畫', () => {
    expect(searchBlockShape({ width: 0, height: 65, radius: 3, glance: true })).toBeNull()
  })

  it('預覽的下緣落在上排按鈕的下緣，跟右邊的「新增｜導入」對齊', () => {
    const height = 65
    const shape = searchBlockShape({ width: 180, height, radius: 3, glance: true })!
    const rowHeight = (height - SEARCH_BLOCK_GAP) / 2
    expect(shape.glanceContent!.y + shape.glanceContent!.height).toBeCloseTo(rowHeight)
    expect(shape.counts.y).toBeCloseTo(rowHeight + SEARCH_BLOCK_GAP)
  })

  test.prop([fc.double({ min: 80, max: 400, noNaN: true }), fc.double({ min: 40, max: 120, noNaN: true })])(
    '內容格都在長方形裡，彼此不重疊',
    (width, height) => {
      const shape = searchBlockShape({ width, height, radius: 3, glance: true })!
      const boxes = [shape.label, shape.counts, shape.glanceContent!]
      for (const b of boxes) expect(inside(b, width, height)).toBe(true)
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i], boxes[j])).toBe(false)
      }
    },
  )

  it('框內沒有預覽時，搜尋是完整的長方形，數字改放右半邊整個高度', () => {
    const shape = searchBlockShape({ width: 180, height: 65, radius: 3, glance: false })!
    expect(shape.glance).toBeNull()
    expect(shape.glanceContent).toBeNull()
    expect(shape.counts).toMatchObject({ y: 0, height: 65 })
    expect(overlaps(shape.label, shape.counts)).toBe(false)
  })
})
