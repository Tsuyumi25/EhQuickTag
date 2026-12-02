import { describe, expect, it } from 'vitest'
import { missingCoverBatches, parseCoverCache, pruneCovers, serializeCoverCache } from './covers'

const ref = (gid: number) => ({ gid, token: 'abcdef1234' })

describe('missingCoverBatches', () => {
  it('asks only for uncached galleries, once each, in batches of the given size', () => {
    const cached = new Map([[2, 'https://example.invalid/2.jpg']])
    const batches = missingCoverBatches([ref(1), ref(2), ref(3), ref(1), ref(4)], cached, 2)
    expect(batches.map(b => b.map(r => r.gid))).toEqual([[1, 3], [4]])
  })

  it('needs no request when everything is cached', () => {
    expect(missingCoverBatches([ref(1)], new Map([[1, 'u']]), 25)).toEqual([])
  })
})

describe('cover cache', () => {
  it('keeps only galleries still in the record', () => {
    const pruned = pruneCovers(new Map([[1, 'a'], [2, 'b']]), new Set([2, 3]))
    expect([...pruned]).toEqual([[2, 'b']])
  })

  it('round-trips through storage and drops malformed entries', () => {
    const covers = new Map([[1, 'https://example.invalid/1.jpg']])
    expect(parseCoverCache(serializeCoverCache(covers))).toEqual(covers)
    expect([...parseCoverCache('{"1":"u","x":"v","2":3}')]).toEqual([[1, 'u']])
    expect(parseCoverCache('not json').size).toBe(0)
    expect(parseCoverCache(null).size).toBe(0)
  })
})
