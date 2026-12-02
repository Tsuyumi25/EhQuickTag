import { describe, expect, it } from 'vitest'
import { withdrawnTags } from './parseTagListDocument'

describe('withdrawnTags', () => {
  it('reads the tags of a withdrawn row, one or several, and ignores other notice rows', () => {
    expect(withdrawnTags('Withdrawn bad tagvotes: female:some tag')).toEqual(['female:some tag'])
    expect(withdrawnTags('Withdrawn bad tagvotes: female:some tag, male:other tag')).toEqual(['female:some tag', 'male:other tag'])
    expect(withdrawnTags('Withdrawn bad tagvotes:')).toEqual([])
    expect(withdrawnTags('Last bad tagvote assessed: 2026-03-14 08:27')).toBeNull()
  })
})
