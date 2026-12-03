import { describe, expect, it } from 'vitest'
import { estimatedErrors, voteParts } from './metrics'
import { parseUtc, type TagListGallery, type TagListVote } from './tagList'

function vote(extra: Partial<TagListVote> = {}): TagListVote {
  return { at: parseUtc('2026-12-01 00:00'), score: 19, tag: 'female:some tag', bad: false, solid: false, started: false, ...extra }
}

function gallery(votes: TagListVote[]): TagListGallery {
  return { gid: 1, token: 'abcdef1234', category: 'Doujinshi', title: 't', assessedAt: null, withdrawn: [], votes }
}

describe('voteParts', () => {
  it('splits votes into started, upvotes and downvotes that add up to the total; red and solid do not move a vote', () => {
    const votes = [
      vote({ started: true, bad: true }),
      vote({ solid: true }),
      vote(),
      vote({ score: -10, bad: true }),
    ]
    const parts = voteParts([gallery(votes)])
    expect(parts).toEqual({ started: 1, up: 2, down: 1 })
    expect(parts.started + parts.up + parts.down).toBe(votes.length)
  })
})

describe('estimatedErrors', () => {
  it('turns rate and count back into a rough number of wrong votes', () => {
    expect(estimatedErrors({ rate: 99.8, count: 4108 })).toBe(8)
    expect(estimatedErrors({ rate: 100, count: 1166 })).toBe(0)
    // 100 - 99.9 在浮點數下是 0.0999…，不能因此少算一票
    expect(estimatedErrors({ rate: 99.9, count: 1000 })).toBe(1)
  })

  it('gives nothing when the site shows no rate', () => {
    expect(estimatedErrors({ rate: null, count: 57 })).toBeNull()
    expect(estimatedErrors({ rate: null, count: null })).toBeNull()
  })
})
