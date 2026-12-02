import { describe, expect, it } from 'vitest'
import { badGalleries, dailyActivity, forumRequestText, helpAsk, mergeBadGalleries, monthLabel, parseAccuracyCell, parseScore, parseUtc, redVotes, withdrawnEntries, type TagListGallery, type TagListVote } from './tagList'

function vote(at: string, extra: Partial<TagListVote> = {}): TagListVote {
  return { at: parseUtc(at), score: 19, tag: 'female:some tag', bad: false, solid: false, started: false, ...extra }
}

function gallery(gid: number, votes: TagListVote[]): TagListGallery {
  return { gid, token: 'abcdef1234', category: 'Doujinshi', title: `g${gid}`, assessedAt: null, withdrawn: [], votes }
}

describe('parseAccuracyCell', () => {
  it('reads rate and count, the grey count-only cell, and the empty dash', () => {
    expect(parseAccuracyCell('97.3% (412)')).toEqual({ rate: 97.3, count: 412 })
    expect(parseAccuracyCell(' (51) ')).toEqual({ rate: null, count: 51 })
    expect(parseAccuracyCell('-')).toEqual({ rate: null, count: null })
  })
})

describe('parseUtc / parseScore', () => {
  it('treats page timestamps as UTC with or without seconds', () => {
    expect(parseUtc('2026-03-14 08:05')?.toISOString()).toBe('2026-03-14T08:05:00.000Z')
    expect(parseUtc('2026-03-14 08:05:41')?.toISOString()).toBe('2026-03-14T08:05:41.000Z')
    expect(parseUtc('today 02:12')).toBeNull()
  })

  it('reads the minus sign the page uses for down votes', () => {
    expect(parseScore('+19')).toBe(19)
    expect(parseScore('\u221225')).toBe(-25)
    expect(parseScore('?')).toBe(0)
  })
})

describe('monthLabel', () => {
  it('writes the table\'s English month headers in each interface language, and leaves unknown text alone', () => {
    expect(['en', 'zh-TW', 'zh-CN', 'ja', 'ko'].map(l => monthLabel('June', l))).toEqual(['Jun', '6月', '6月', '6月', '6월'])
    expect(monthLabel(' December ', 'en')).toBe('Dec')
    expect(monthLabel('Year', 'ja')).toBe('Year')
  })
})

describe('dailyActivity', () => {
  const now = new Date('2026-03-20T03:00:00Z')

  it('buckets votes by the user\'s local day into started, upvotes and downvotes, keeping empty days', () => {
    const days = dailyActivity([
      gallery(1, [
        vote('2026-03-19 16:00', { started: true }), // UTC+9 是 3/20 01:00
        vote('2026-03-19 14:00'), // UTC+9 是 3/19 23:00
        vote('2026-03-18 10:00', { bad: true, score: -10 }),
      ]),
    ], { days: 3, now, offsetMinutes: 540 })
    expect(days).toEqual([
      { day: '2026-03-18', started: 0, up: 0, down: 1, bad: 1 },
      { day: '2026-03-19', started: 0, up: 1, down: 0, bad: 0 },
      { day: '2026-03-20', started: 1, up: 0, down: 0, bad: 0 },
    ])
  })

  it('drops votes outside the window and votes without a time', () => {
    const days = dailyActivity([gallery(1, [vote('2026-03-17 00:00'), vote('bad time')])], { days: 2, now, offsetMinutes: 0 })
    expect(days.every(d => d.started + d.up + d.down === 0)).toBe(true)
  })
})

describe('badGalleries', () => {
  it('keeps only red votes and drops galleries left without any', () => {
    const result = badGalleries([
      gallery(1, [vote('2026-12-01 00:00'), vote('2026-12-01 00:00', { bad: true, tag: 'male:some tag' })]),
      gallery(2, [vote('2026-12-01 00:00')]),
    ])
    expect(result.map(g => g.gid)).toEqual([1])
    expect(result[0].votes.map(v => v.tag)).toEqual(['male:some tag'])
  })
})

describe('mergeBadGalleries', () => {
  it('adds red votes the assessed page does not list yet, newest first, keeping the assessed copy', () => {
    const assessed = [{ ...gallery(1, [vote('2026-03-14 00:00', { bad: true })]), assessedAt: parseUtc('2026-03-17 00:00') }]
    const recent = [
      gallery(1, [vote('2026-03-14 00:00', { bad: true })]),
      gallery(2, [vote('2026-04-02 00:00', { bad: true, score: -10 })]),
      gallery(3, [vote('2026-04-06 00:00')]),
    ]
    const result = mergeBadGalleries(assessed, recent)
    expect(result.map(g => g.gid)).toEqual([2, 1])
    expect(result[1].assessedAt).not.toBeNull()
  })
})

describe('helpAsk', () => {
  it('asks for downvotes on red down votes and upvotes on red up votes; non-red votes need nothing', () => {
    expect(helpAsk(vote('2026-12-01 00:00', { bad: true, score: -10 }))).toBe('downvote')
    expect(helpAsk(vote('2026-12-01 00:00', { bad: true, score: 19 }))).toBe('upvote')
    expect(helpAsk(vote('2026-12-01 00:00', { score: -10 }))).toBeNull()
  })
})

describe('redVotes', () => {
  it('flattens every red vote of both pages, telling which galleries the badtags page lists', () => {
    const result = redVotes(
      [{ ...gallery(1, [vote('2026-03-14 00:00', { bad: true, tag: 'female:a' })]), assessedAt: parseUtc('2026-03-17 00:00') }],
      [
        gallery(1, [vote('2026-03-14 00:00', { bad: true, tag: 'female:a' })]),
        gallery(2, [vote('2026-04-02 00:00', { bad: true, score: -10, tag: 'male:b' }), vote('2026-04-02 00:00')]),
      ],
    )
    expect(result.map(r => [r.gid, r.tag, r.ask, r.listed])).toEqual([[2, 'male:b', 'downvote', false], [1, 'female:a', 'upvote', true]])
    expect(result[1].assessedAt).not.toBeNull()
  })
})

describe('withdrawnEntries', () => {
  it('lists only galleries carrying a withdrawn row, with the tags as written', () => {
    const result = withdrawnEntries([
      { ...gallery(1, []), withdrawn: ['female:a', 'male:b'] },
      gallery(2, [vote('2026-03-14 00:00', { bad: true })]),
    ])
    expect(result.map(r => [r.gid, r.tags])).toEqual([[1, ['female:a', 'male:b']]])
  })
})

describe('forumRequestText', () => {
  it('writes a downvote block then an upvote block, each grouping galleries under their tag without repeats', () => {
    expect(forumRequestText([
      { gid: 1, token: 'aaaaaaaaaa', tag: 'female:some tag', ask: 'downvote' },
      { gid: 2, token: 'bbbbbbbbbb', tag: 'male:other tag', ask: 'upvote' },
      { gid: 3, token: 'cccccccccc', tag: 'female:some tag', ask: 'downvote' },
      { gid: 1, token: 'aaaaaaaaaa', tag: 'female:some tag', ask: 'downvote' },
    ])).toBe([
      'please [color=#FF0000]downvote[/color]:',
      '',
      '[b]female:some tag[/b]',
      'https://e-hentai.org/g/1/aaaaaaaaaa/',
      'https://e-hentai.org/g/3/cccccccccc/',
      '',
      'please [color=#33FF33]upvote[/color]:',
      '',
      '[b]male:other tag[/b]',
      'https://e-hentai.org/g/2/bbbbbbbbbb/',
    ].join('\n'))
  })

  it('is empty without any red vote', () => {
    expect(forumRequestText([])).toBe('')
  })
})
