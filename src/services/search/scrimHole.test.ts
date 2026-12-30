import { describe, expect, it } from 'vitest'
import { scrimHole } from './scrimHole'

describe('scrimHole', () => {
  it('四個角各照自己的圓角，順時針描一圈回到起點', () => {
    expect(scrimHole({ left: 10, top: 20, right: 110, bottom: 70 }, [1, 2, 3, 4], 1)).toBe(
      'M11 20H108A2 2 0 0 1 110 22V67A3 3 0 0 1 107 70H14A4 4 0 0 1 10 66V21A1 1 0 0 1 11 20Z',
    )
  })

  it('邊緣落在實體像素上，縮放 150% 時以 1/1.5 px 為單位', () => {
    const box = { left: 0.4, top: 0.4, right: 9.6, bottom: 9.6 }
    expect(scrimHole(box, [0, 0, 0, 0], 1)).toMatch(/^M0 0H10A/)
    expect(scrimHole(box, [0, 0, 0, 0], 2)).toMatch(/^M0\.5 0\.5H9\.5A/)
    const [, x] = scrimHole(box, [0, 0, 0, 0], 1.5).match(/^M(\S+)/)!
    expect(Number(x) * 1.5).toBeCloseTo(1)
  })
})
