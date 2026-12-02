import { parseAccuracyCell, parseScore, parseUtc, type TagListGallery, type TagListPage } from './tagList'

export class TagListStructureError extends Error {}

const ASSESSED_PREFIX = 'Last bad tagvote assessed:'
// TODO: 這一列的前綴和逗號分隔都還沒在實際的 badtags 頁上確認過
const WITHDRAWN_PREFIX = 'Withdrawn bad tagvotes:'
export const EMPTY_BAD_NOTICE = 'There are no recent tag votes assessed as bad.'

/** 標籤連結的狀態全寫在 inline style 上：紅字、粗體、斜體各自獨立，可以疊在一起 */
function linkFlags(a: HTMLAnchorElement): { bad: boolean, solid: boolean, started: boolean } {
  const style = (a.getAttribute('style') ?? '').replace(/\s+/g, '').toLowerCase()
  return {
    bad: /color:(red|#f00\b|#ff0000|rgb\(255,0,0\))/.test(style),
    solid: style.includes('font-weight:bold'),
    started: style.includes('font-style:italic'),
  }
}

function parseGalleryHeader(cell: HTMLTableCellElement): TagListGallery | null {
  const link = [...cell.querySelectorAll<HTMLAnchorElement>('a[href]')].find(a => /\/g\/\d+\/[0-9a-f]+/.test(a.getAttribute('href')!))
  if (!link) return null
  const m = link.getAttribute('href')!.match(/\/g\/(\d+)\/([0-9a-f]+)/)!
  const category = cell.textContent?.match(/\(([^)]+)\)/)?.[1] ?? ''
  return {
    gid: Number(m[1]),
    token: m[2],
    category,
    title: link.textContent?.trim() ?? '',
    assessedAt: null,
    withdrawn: [],
    votes: [],
  }
}

export function parseTagListDocument(doc: Document): TagListPage {
  const stats = doc.querySelector('#tagstats')
  if (!stats) throw new TagListStructureError('#tagstats not found')

  const header = doc.querySelector('a[href*="showuser="]')
  const uid = Number(doc.body.textContent?.match(/uid=\s*(\d+)/)?.[1] ?? NaN)
  const rows = [...stats.querySelectorAll('tr')]
  const months = [...rows[0]?.querySelectorAll('th') ?? []].slice(1, -2).map(th => th.textContent?.trim() ?? '')
  const rowCells = (label: string) => {
    const row = rows.find(r => r.querySelector('th')?.textContent?.trim() === label)
    return [...row?.querySelectorAll('td') ?? []].map(td => parseAccuracyCell(td.textContent ?? ''))
  }

  const recentMatch = doc.body.textContent?.match(/User has (\d+) recent tags on (\d+) public galleries/)
  const galleries: TagListGallery[] = []
  let current: TagListGallery | null = null
  for (const tr of doc.querySelectorAll<HTMLTableRowElement>('#usertaglist tr')) {
    const cells = [...tr.cells]
    if (cells.length === 1) {
      const text = cells[0].textContent?.trim() ?? ''
      if (text.startsWith(ASSESSED_PREFIX)) {
        if (current) current.assessedAt = parseUtc(text.slice(ASSESSED_PREFIX.length))
        continue
      }
      if (text.startsWith(WITHDRAWN_PREFIX)) {
        if (current) current.withdrawn.push(...text.slice(WITHDRAWN_PREFIX.length).split(',').map(s => s.trim()).filter(Boolean))
        continue
      }
      const gallery = parseGalleryHeader(cells[0])
      if (gallery) {
        galleries.push(gallery)
        current = gallery
      }
      continue
    }
    if (cells.length !== 3 || !current) continue
    const link = cells[2].querySelector<HTMLAnchorElement>('a')
    if (!link) continue
    current.votes.push({
      at: parseUtc(cells[0].getAttribute('title') ?? '') ?? parseUtc(cells[0].textContent ?? ''),
      score: parseScore(cells[1].textContent ?? ''),
      tag: link.textContent?.trim() ?? '',
      ...linkFlags(link),
    })
  }

  const older = [...doc.querySelectorAll<HTMLAnchorElement>('a[href*="from="]')].find(a => a.textContent?.includes('Show Older'))
  return {
    userName: header?.textContent?.trim() ?? '',
    uid,
    months,
    started: rowCells('Started'),
    voted: rowCells('Voted'),
    recent: recentMatch ? { tags: Number(recentMatch[1]), galleries: Number(recentMatch[2]) } : null,
    galleries,
    emptyNotice: doc.body.textContent?.includes(EMPTY_BAD_NOTICE) ?? false,
    olderHref: older ? new URL(older.getAttribute('href')!, 'https://tools.e-hentai.org/').href : null,
  }
}
