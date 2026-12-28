import { describe, expect, it } from 'vitest'
import { fc } from '@fast-check/vitest'
import { outcomeOf, type TagFacts } from '@/services/mytags/mytagsScore'
import type { SampleGallery } from '@/services/mytags/mytagsSamples'
import { createSampleScores, type SampleFilter } from '@/services/mytags/mytagsSampleScores'

const facts = (weight: number, hidden = false): TagFacts => ({ weight, hidden, watch: false })

const gallery = (gid: number, tags: string[], rest: Partial<SampleGallery> = {}): SampleGallery =>
  ({ gid, token: '', title: '', category: 'Misc', thumb: '', tags, ...rest })

const table = (...items: SampleGallery[]) => Object.fromEntries(items.map((item) => [item.gid, item]))

/** 不留任何中間結果，每次從頭算 */
function fromScratch(
  galleries: Record<string, SampleGallery>, known: Map<string, TagFacts>, filter: SampleFilter, threshold: number,
) {
  const items = Object.values(galleries)
    .filter((g) => (!filter.tag || g.tags.includes(filter.tag))
      && (!filter.only || String(g.gid) in filter.only)
      && (!filter.expunged || g.expunged === true)
      && !filter.withoutCategories?.has(g.category))
    .map((g) => ({ gid: g.gid, outcome: outcomeOf(g.tags, (tag) => known.get(tag) ?? null, threshold) }))
    .sort((a, b) => a.outcome.hiddenBy.length - b.outcome.hiddenBy.length
      || Math.abs(a.outcome.distance) - Math.abs(b.outcome.distance)
      || a.gid - b.gid)
  const side = (want: 'left' | 'right') => items.filter((item) => item.outcome.side === want).map((item) => item.gid)
  return { left: side('left'), right: side('right') }
}

describe('sample scores', () => {
  it('離門檻近的在前，硬隱藏的沉到底，剛好等於門檻算會顯示', () => {
    const scores = createSampleScores().update(
      table(gallery(1, ['far']), gallery(2, ['near']), gallery(3, ['hid', 'near']), gallery(4, []), gallery(5, ['good'])),
      new Map([['far', facts(-20)], ['near', facts(-2)], ['hid', facts(0, true)], ['good', facts(7)]]),
    )
    const { left, right } = scores.sides({}, 0)
    expect([...left]).toEqual([2, 1, 3])
    expect([...right]).toEqual([4, 5])
    expect(scores.impact({ tag: 'near' }, 0)).toEqual({ total: 2, left: 2, right: 0 })
    expect(scores.impact({ tag: 'unseen' }, 0)).toBeUndefined()
  })

  it('一路增減樣本、改標籤，結果都跟從頭算一樣', () => {
    const TAGS = ['a', 'b', 'c', 'd', 'e']
    const tags = fc.uniqueArray(fc.constantFrom(...TAGS))
    const step = fc.oneof(
      fc.record({
        kind: fc.constant('gallery' as const), gid: fc.integer({ min: 1, max: 12 }), tags,
        category: fc.constantFrom('Misc', 'Manga'), expunged: fc.boolean(),
      }),
      fc.record({
        kind: fc.constant('facts' as const), tag: fc.constantFrom(...TAGS),
        weight: fc.integer({ min: -99, max: 99 }), hidden: fc.boolean(),
      }),
      fc.record({ kind: fc.constant('forget' as const), tag: fc.constantFrom(...TAGS) }),
      fc.record({ kind: fc.constant('remove' as const), gid: fc.integer({ min: 1, max: 12 }) }),
      fc.record({ kind: fc.constant('clear' as const) }),
    )
    const filter: fc.Arbitrary<SampleFilter> = fc.record({
      tag: fc.option(fc.constantFrom(...TAGS)),
      only: fc.option(fc.dictionary(fc.integer({ min: 1, max: 14 }).map(String), fc.constant('keep'))),
      expunged: fc.boolean(),
      withoutCategories: fc.constantFrom(new Set<string>(), new Set(['Manga'])),
    })
    fc.assert(fc.property(
      fc.array(fc.tuple(step, filter, fc.integer({ min: -9999, max: 0 })), { maxLength: 40 }),
      (steps) => {
        const index = createSampleScores()
        let galleries: Record<string, SampleGallery> = {}
        let known = new Map<string, TagFacts>()
        for (const [change, by, threshold] of steps) {
          if (change.kind === 'gallery') {
            const { gid, category, expunged } = change
            galleries = { ...galleries, [gid]: gallery(gid, change.tags, { category, expunged }) }
          } else if (change.kind === 'facts') known = new Map(known).set(change.tag, facts(change.weight, change.hidden))
          else if (change.kind === 'forget') { known = new Map(known); known.delete(change.tag) }
          else if (change.kind === 'clear') galleries = {}
          else { galleries = { ...galleries }; delete galleries[change.gid] }

          const scores = index.update(galleries, known)
          for (const at of [threshold, Math.max(threshold, -60)]) {
            const want = fromScratch(galleries, known, by, at)
            const { left, right } = scores.sides(by, at)
            expect({ left: [...left], right: [...right] }).toEqual(want)
            for (const tag of TAGS) {
              const of = fromScratch(galleries, known, { ...by, tag }, at)
              expect(scores.impact({ ...by, tag }, at) ?? { total: 0, left: 0, right: 0 })
                .toEqual({ total: of.left.length + of.right.length, left: of.left.length, right: of.right.length })
            }
          }
        }
      },
    ), { numRuns: 300 })
  })
})
