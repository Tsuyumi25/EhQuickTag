import { describe, it, expect } from 'vitest'
import {
  outcomeOf, compareItems, mainReasons, mismatchOf, enabledTagRows,
  type FactsOf, type PreviewItem,
} from '@/services/mytags/mytagsScore'
import type { SampleGallery } from '@/services/mytags/mytagsSamples'

describe('enabledTagRows', () => {
  it('停用目前組的隱藏與權重不影響計分，也不蓋掉啟用組的同名標籤', () => {
    const active = { id: 1, full: 'parody:sample', weight: 5, hidden: false, watch: false, color: '', tagSet: '1' }
    const disabled = { ...active, id: 2, weight: -99, hidden: true, tagSet: '2' }
    const rows = enabledTagRows([
      { enabled: true, rows: [active] },
      { enabled: false, rows: [disabled] },
    ])
    const outcome = outcomeOf([active.full], tag => rows.find(row => row.full === tag) ?? null, 0)
    expect(outcome.side).toBe('right')
    expect(outcome.score).toBe(5)
    expect(outcome.hiddenBy).toEqual([])
    expect(enabledTagRows([{ enabled: false, rows: [disabled] }])).toEqual([])
  })

  it('啟用中的目前組保留同名標籤的優先權', () => {
    const row = { id: 1, full: 'parody:sample', weight: 5, hidden: false, watch: false, color: '', tagSet: '1' }
    const current = { ...row, id: 2, weight: -10, tagSet: '2' }
    const rows = enabledTagRows([
      { enabled: true, rows: [row] },
      { enabled: true, rows: [current] },
    ])
    expect(rows).toEqual([current])
    expect(outcomeOf([row.full], () => rows[0]!, 0).side).toBe('left')
  })
})

const FACTS: Record<string, { weight: number; hidden: boolean; watch: boolean }> = {
  'male:core': { weight: -20, hidden: false, watch: false },
  'male:mild': { weight: -2, hidden: false, watch: false },
  'male:save': { weight: 10, hidden: false, watch: false },
  'male:fav': { weight: 12, hidden: false, watch: true },
  'male:fav2': { weight: 6, hidden: false, watch: true },
  'male:zero': { weight: 0, hidden: false, watch: false },
  'male:hid': { weight: -40, hidden: true, watch: false },
}
const factsOf: FactsOf = (t) => FACTS[t] ?? null

function run(tags: string[], threshold = -2) {
  return outcomeOf(tags, factsOf, threshold)
}

describe('outcomeOf', () => {
  it('只列有貢獻的，權重 0 的只進 ignored——列出來會淹沒重點', () => {
    const o = run(['male:core', 'male:save', 'male:zero', 'z:noise'])
    expect(o.parts).toEqual([
      { tag: 'male:core', weight: -20 },
      { tag: 'male:save', weight: 10 },
    ])
    expect(o.ignored).toBe(1)          // z:noise 不在清單裡，連 known 都不是
  })

  it('剛好等於閾值算過線——EH 是「小於」才擋', () => {
    expect(run(['male:mild']).side).toBe('right')
    expect(run(['male:mild']).distance).toBe(0)
  })

  it('兩個增信疊起來會跨過去——這個系統說不出「單獨中性」', () => {
    const o = run(['male:mild', 'male:mild'])
    expect(o.score).toBe(-4)
    expect(o.side).toBe('left')
  })

  it('硬隱藏短路：加總是正的照樣被擋', () => {
    const o = run(['male:hid', 'male:save'])
    expect(o.hiddenBy).toEqual(['male:hid'])
    expect(o.score).toBe(10)
    expect(o.side).toBe('left')
  })

  // wiki：「the sum of all tag weights that appear in the gallery」
  it('⭐ watch 不參與計分，帶關注標籤的圖庫照它的權重算', () => {
    const o = run(['male:fav', 'male:save', 'male:core'])
    expect(o.parts.map((p) => p.tag)).toEqual(['male:core', 'male:save', 'male:fav'])
    expect(o.score).toBe(-20 + 10 + 12)
    expect(o.side).toBe('right')       // 2 >= -2，跟 watch 旗標無關
  })
})

function item(gid: number, tags: string[]): PreviewItem {
  const gallery: SampleGallery = { gid, token: 'x', title: 't', category: 'Manga', thumb: '', tags }
  return { gallery, outcome: outcomeOf(tags, factsOf, -2) }
}

describe('compareItems', () => {
  it('離門檻最近的排最前面——遠的怎麼調都不會越線', () => {
    const items = [
      item(1, ['male:core', 'male:core']),   // -40 → 距離 -38
      item(2, ['male:mild']),                //  -2 → 距離   0
      item(3, ['male:save']),                //  10 → 距離  12
    ].sort(compareItems)
    expect(items.map((i) => i.gallery.gid)).toEqual([2, 3, 1])
  })

  it('硬隱藏沉到底——調權重對它沒有意義', () => {
    const items = [item(1, ['male:hid']), item(2, ['male:core'])].sort(compareItems)
    expect(items.map((i) => i.gallery.gid)).toEqual([2, 1])
  })
})

describe('mainReasons', () => {
  const facts: FactsOf = tag => ({
    a: { weight: -5, hidden: false, watch: false },
    b: { weight: -20, hidden: false, watch: false },
    c: { weight: 10, hidden: false, watch: false },
    d: { weight: 40, hidden: false, watch: false },
    hid: { weight: -1, hidden: true, watch: false },
  })[tag] ?? null
  const tagsOf = (tags: string[]) => mainReasons(outcomeOf(tags, facts, 0), 3).map(reason => reason.tag)

  it('被擋的從扣最多分的列起，會顯示的從加最多分的列起，清單外的不列', () => {
    expect(tagsOf(['a', 'b', 'c', 'unlisted'])).toEqual(['b', 'a', 'c'])
    expect(tagsOf(['a', 'b', 'c', 'd'])).toEqual(['d', 'c', 'a'])
  })

  it('硬隱藏排最前面：分數再怎麼調，擋下它的都是這顆', () => {
    expect(tagsOf(['a', 'b', 'c', 'hid'])).toEqual(['hid', 'b', 'a'])
  })
})

describe('mismatchOf', () => {
  it('記號跟欄位不一致就是誤傷或漏網', () => {
    expect(mismatchOf('left', 'keep')).toBe('over')
    expect(mismatchOf('right', 'block')).toBe('leak')
    expect(mismatchOf('left', 'block')).toBe('correct')
    expect(mismatchOf('right', undefined)).toBeNull()
  })
})

