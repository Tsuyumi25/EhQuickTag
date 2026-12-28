// 每本的分數先算好放著：改一顆標籤只動有它的那幾本。門檻不參與加總，只決定從哪裡切成兩欄，
// 所以換門檻、換篩選都不用重算分數。

import type { TagFacts, TagImpact } from '@/services/mytags/mytagsScore'
import type { SampleGallery } from '@/services/mytags/mytagsSamples'

type Galleries = Readonly<Record<string, SampleGallery>>
type Facts = ReadonlyMap<string, TagFacts>

export interface SampleFilter {
  tag?: string | null
  /** 只看 key 是這些 gid 的 */
  only?: Readonly<Record<string, unknown>> | null
  expunged?: boolean
  withoutCategories?: ReadonlySet<string>
}

export interface SampleScores {
  /**
   * 兩欄的 gid，離門檻最近的排最前面，硬隱藏的沉到底。
   *
   * 離門檻遠的怎麼調都不會越線；硬隱藏的根本不在這條軸上，調權重對它沒有意義。
   */
  sides: (filter: SampleFilter, threshold: number) => { left: Uint32Array; right: Uint32Array }
  /** 沒有樣本帶這顆標籤時是 undefined */
  impact: (filter: SampleFilter & { tag: string }, threshold: number) => TagImpact | undefined
}

// 排序的依據壓成一個整數，typed array 不經比較函式就能排：硬隱藏幾顆 → 離門檻多遠 → gid
const GID_RANGE = 2 ** 32
const DISTANCE_RANGE = 2 ** 16
const MAX_HIDDEN = 31

const sameFacts = (a: TagFacts | undefined, b: TagFacts | undefined) =>
  a === b || (!!a && !!b && a.weight === b.weight && a.hidden === b.hidden)

export function createSampleScores() {
  let galleries: Galleries = {}
  let facts: Facts = new Map()
  /** 每本一格，只增不減；標籤換過的那本另開一格，舊的留空 */
  let slots: (SampleGallery | null)[] = []
  let score: number[] = []
  let hidden: number[] = []
  let slotOf = new Map<string, number>()
  let byTag = new Map<string, number[]>()

  function contribute(slot: number, at: TagFacts | undefined, sign: 1 | -1): void {
    if (at?.hidden) hidden[slot] += sign
    else if (at) score[slot] += sign * at.weight
  }

  function add(id: string, gallery: SampleGallery): void {
    const slot = slots.push(gallery) - 1
    slotOf.set(id, slot)
    score.push(0)
    hidden.push(0)
    for (const tag of gallery.tags) {
      const holders = byTag.get(tag)
      if (!holders) byTag.set(tag, [slot])
      else if (holders.at(-1) === slot) continue
      else holders.push(slot)
      contribute(slot, facts.get(tag), 1)
    }
  }

  function setFacts(next: Facts): void {
    if (next === facts) return
    for (const tag of new Set([...facts.keys(), ...next.keys()])) {
      const before = facts.get(tag)
      const after = next.get(tag)
      if (sameFacts(before, after)) continue
      for (const slot of byTag.get(tag) ?? []) {
        contribute(slot, before, -1)
        contribute(slot, after, 1)
      }
    }
    facts = next
  }

  function setGalleries(next: Galleries): void {
    if (next === galleries) return
    galleries = next
    let count = 0
    for (const id in next) {
      count += 1
      const gallery = next[id]
      const slot = slotOf.get(id)
      if (slot === undefined) { add(id, gallery); continue }
      const old = slots[slot]!
      if (old === gallery) continue
      if (old.tags.length === gallery.tags.length && old.tags.every((tag, i) => tag === gallery.tags[i])) {
        slots[slot] = gallery
      } else {
        slots[slot] = null
        add(id, gallery)
      }
    }
    if (count === slotOf.size) return
    // 有哪本不見了。只有清除樣本會這樣，整份重建就好
    slots = []
    score = []
    hidden = []
    slotOf = new Map()
    byTag = new Map()
    for (const id in next) add(id, next[id])
  }

  function visit({ tag, only, expunged, withoutCategories }: SampleFilter, use: (slot: number, gallery: SampleGallery) => void): void {
    const consider = (slot: number | undefined) => {
      const gallery = slot === undefined ? null : slots[slot]
      if (!gallery) return
      if (expunged && gallery.expunged !== true) return
      if (withoutCategories?.has(gallery.category)) return
      if (only && tag && !gallery.tags.includes(tag)) return
      use(slot!, gallery)
    }
    if (only) for (const id in only) consider(slotOf.get(id))
    else if (tag) byTag.get(tag)?.forEach(consider)
    else for (let slot = 0; slot < slots.length; slot += 1) consider(slot)
  }

  const passes = (slot: number, threshold: number) => hidden[slot] === 0 && score[slot] >= threshold

  const view: SampleScores = {
    sides(filter, threshold) {
      const left: number[] = []
      const right: number[] = []
      visit(filter, (slot, { gid }) => {
        const away = Math.min(Math.abs(score[slot] - threshold), DISTANCE_RANGE - 1)
        const rank = Math.min(hidden[slot], MAX_HIDDEN) * DISTANCE_RANGE + away
        ;(passes(slot, threshold) ? right : left).push(rank * GID_RANGE + gid)
      })
      // 存進 Uint32Array 會自動只留最低 32 位，剛好就是 gid
      const sorted = (keys: number[]) => Uint32Array.from(Float64Array.from(keys).sort())
      return { left: sorted(left), right: sorted(right) }
    },
    impact(filter, threshold) {
      if (!byTag.has(filter.tag)) return undefined
      const out: TagImpact = { total: 0, left: 0, right: 0 }
      visit(filter, (slot) => {
        out.total += 1
        if (passes(slot, threshold)) out.right += 1
        else out.left += 1
      })
      return out
    },
  }

  return {
    /** 分數就地更新，先前拿到的那份跟著變；每次回傳新的物件，computed 的下游才知道要重讀 */
    update(nextGalleries: Galleries, nextFacts: Facts): SampleScores {
      setFacts(nextFacts)
      setGalleries(nextGalleries)
      return { ...view }
    },
  }
}
