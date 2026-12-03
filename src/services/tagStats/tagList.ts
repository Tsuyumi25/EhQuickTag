// tools.e-hentai.org/tools/taglist 的資料形狀與純函式。這一頁沒有文件，以下是它的實際結構：
// 準確度表 #tagstats 的欄是最近七個月＋Year＋Total，列是 Started／Voted；
// #usertaglist 先是一列 colspan=3 的圖庫標題，接著每票一列「時間｜分值｜標籤」
import { votePart } from './metrics'

/** 少於 100 票時頁面只給灰色的「(n)」，不算百分比；「-」是那段期間沒投 */
export interface AccuracyCell {
  rate: number | null
  count: number | null
}

export interface TagListVote {
  at: Date | null
  /** wiki：該動作當時動用的 power。反對是負數；反對票的分值跟 MP 不一定一樣 */
  score: number
  tag: string
  /** 標籤連結紅字：贊成或發起的標籤後來被消滅，或反對的標籤還活著。分值格的紅色只代表反對，不算 */
  bad: boolean
  /** 粗體：已經是實線標籤 */
  solid: boolean
  /** 斜體：本人發起的標籤 */
  started: boolean
}

export interface TagListGallery {
  gid: number
  token: string
  category: string
  title: string
  /** badtags=1 頁才有的「Last bad tagvote assessed」；整本圖庫共用一個，是最近一次判定的時間，不是某一票的 */
  assessedAt: Date | null
  /** badtags=1 頁才有的「Withdrawn bad tagvotes: …」，冒號後面照逗號切 */
  withdrawn: string[]
  votes: TagListVote[]
}

export interface TagListPage {
  userName: string
  uid: number
  months: string[]
  /** months 對應的格子，最後兩格是 Year、Total */
  started: AccuracyCell[]
  voted: AccuracyCell[]
  recent: { tags: number, galleries: number } | null
  galleries: TagListGallery[]
  /** 頁面上有「There are no recent tag votes assessed as bad.」，badtags 頁是空的要靠這句證明 */
  emptyNotice: boolean
  /** 頁底「Show Older」連結的 from= 游標；最後一頁沒有這個連結 */
  olderFrom: string | null
}

export function parseAccuracyCell(text: string): AccuracyCell {
  const s = text.trim()
  const rate = s.match(/([\d.]+)%/)
  const count = s.match(/\((\d+)\)/)
  return {
    rate: rate ? Number(rate[1]) : null,
    count: count ? Number(count[1]) : null,
  }
}

/** 頁面上的時間是 UTC、沒帶時區：「YYYY-MM-DD HH:mm」，title 裡多帶秒數「YYYY-MM-DD HH:mm:ss」 */
export function parseUtc(text: string): Date | null {
  const m = text.trim().match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/)
  if (!m) return null
  const [, y, mo, d, h, mi, s] = m
  return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, s ? +s : 0))
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** 準確度表的月份表頭是英文全名；換成介面語言的短月名，認不得的照原樣 */
export function monthLabel(name: string, locale: string): string {
  const index = MONTHS.indexOf(name.trim())
  if (index < 0) return name
  return new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, index, 1)))
}

/** 反對票的分值用 U+2212 當減號 */
export function parseScore(text: string): number {
  const n = Number(text.trim().replace('\u2212', '-'))
  return Number.isFinite(n) ? n : 0
}

export interface DayActivity {
  /** 使用者時區的日期，YYYY-MM-DD */
  day: string
  started: number
  up: number
  down: number
  bad: number
}

function dayKey(at: Date, offsetMinutes: number): string {
  return new Date(at.getTime() + offsetMinutes * 60_000).toISOString().slice(0, 10)
}

/**
 * 把每一票歸到使用者時區的那一天，從 now 往回數 days 天，沒有票的日子也留一格。
 * offsetMinutes 是 UTC 往東的分鐘數（UTC+9 是 +540），跟 Date#getTimezoneOffset 的正負相反
 */
export function dailyActivity(
  galleries: readonly TagListGallery[],
  { days, now, offsetMinutes }: { days: number, now: Date, offsetMinutes: number },
): DayActivity[] {
  const buckets = new Map<string, DayActivity>()
  const today = new Date(now.getTime() + offsetMinutes * 60_000)
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i))
    const day = d.toISOString().slice(0, 10)
    buckets.set(day, { day, started: 0, up: 0, down: 0, bad: 0 })
  }
  for (const g of galleries) {
    for (const v of g.votes) {
      if (!v.at) continue
      const bucket = buckets.get(dayKey(v.at, offsetMinutes))
      if (!bucket) continue
      bucket[votePart(v)]++
      if (v.bad) bucket.bad++
    }
  }
  return [...buckets.values()]
}

/** 只留標籤標紅的票，沒有標紅的圖庫整本拿掉 */
export function badGalleries(galleries: readonly TagListGallery[]): TagListGallery[] {
  return galleries
    .map(g => ({ ...g, votes: g.votes.filter(v => v.bad) }))
    .filter(g => g.votes.length > 0)
}

function latest(g: TagListGallery): number {
  return Math.max(g.assessedAt?.getTime() ?? 0, ...g.votes.map(v => v.at?.getTime() ?? 0))
}

/**
 * 兩頁的標紅圖庫合在一起：同一本以 badtags 頁那份為準（帶判定時間），
 * 只在 60 天清單裡標紅的接在後面，整份照最近的判定或投票時間排
 */
export function mergeBadGalleries(assessed: readonly TagListGallery[], recent: readonly TagListGallery[]): TagListGallery[] {
  const merged = badGalleries(assessed)
  const seen = new Set(merged.map(g => g.gid))
  for (const g of badGalleries(recent)) {
    if (!seen.has(g.gid)) merged.push(g)
  }
  return merged.sort((a, b) => latest(b) - latest(a))
}

/**
 * 每張標紅票都可以去論壇請別人補票，只差方向：反對票標紅＝標籤還活著，請人補反對；
 * 贊成票標紅＝標籤被消滅了，請人補贊成。這只是建議的動作，不保證補完之後紀錄會怎麼變
 */
export type HelpAsk = 'downvote' | 'upvote'

export function helpAsk(vote: TagListVote): HelpAsk | null {
  if (!vote.bad || vote.score === 0) return null
  return vote.score < 0 ? 'downvote' : 'upvote'
}

interface GalleryRef {
  gid: number
  token: string
  title: string
  category: string
}

export interface RedVote extends GalleryRef {
  /**
   * 這本圖庫在不在 badtags 頁上（站方原文 assessed bad tagvotes）。不在的話只知道它現在標紅，
   * 系統有沒有判定、正確率有沒有扣，頁面都沒說
   */
  listed: boolean
  /** 圖庫層級的最近判定時間，只有 listed 才可能有 */
  assessedAt: Date | null
  tag: string
  score: number
  started: boolean
  at: Date | null
  ask: HelpAsk
}

/** 兩頁合併後的每一張標紅票，同一本的排在一起 */
export function redVotes(assessed: readonly TagListGallery[], recent: readonly TagListGallery[]): RedVote[] {
  const listed = new Set(badGalleries(assessed).map(g => g.gid))
  return mergeBadGalleries(assessed, recent).flatMap(g => g.votes.flatMap((v) => {
    const ask = helpAsk(v)
    if (!ask) return []
    const { gid, token, title, category, assessedAt } = g
    return [{ gid, token, title, category, listed: listed.has(gid), assessedAt, tag: v.tag, score: v.score, started: v.started, at: v.at, ask }]
  }))
}

export interface WithdrawnEntry extends GalleryRef {
  tags: string[]
}

/** badtags 頁上「Withdrawn bad tagvotes」那一列：照頁面原文列出，不推它的意思 */
export function withdrawnEntries(assessed: readonly TagListGallery[]): WithdrawnEntry[] {
  return assessed
    .filter(g => g.withdrawn.length > 0)
    .map(({ gid, token, title, category, withdrawn }) => ({ gid, token, title, category, tags: withdrawn }))
}

export const TAGGING_ASSISTANCE_REPLY_URL = 'https://forums.e-hentai.org/index.php?act=post&do=reply_post&f=74&t=274004'

const ASK_HEADER: Record<HelpAsk, string> = {
  downvote: 'please [color=#FF0000]downvote[/color]:',
  upvote: 'please [color=#33FF33]upvote[/color]:',
}

/**
 * Tagging and Mistagging Assistance 串的求助格式：反對、贊成各一段，開頭一句請大家補哪一種票，
 * 接著每個標籤一小段，標籤粗體、底下一行一本圖庫。論壇上的人多半看 e-hentai，連結一律用 e-hentai 網域
 */
export function forumRequestText(votes: readonly Pick<RedVote, 'gid' | 'token' | 'tag' | 'ask'>[]): string {
  const blocks: string[] = []
  for (const ask of ['downvote', 'upvote'] as const) {
    const byTag = new Map<string, string[]>()
    for (const v of votes) {
      if (v.ask !== ask) continue
      const url = `https://e-hentai.org/g/${v.gid}/${v.token}/`
      const urls = byTag.get(v.tag) ?? []
      if (!urls.includes(url)) urls.push(url)
      byTag.set(v.tag, urls)
    }
    if (!byTag.size) continue
    const sections = [...byTag].map(([tag, urls]) => `[b]${tag}[/b]\n${urls.join('\n')}`)
    blocks.push(`${ASK_HEADER[ask]}\n\n${sections.join('\n\n')}`)
  }
  return blocks.join('\n\n')
}
