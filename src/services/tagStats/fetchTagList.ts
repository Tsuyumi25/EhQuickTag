import { GM } from '$'
import { hasGMXHR } from '@/services/gmStorage'
import { parseTagListDocument } from './parseTagListDocument'
import type { TagListPage } from './tagList'

export const TAGLIST_URL = 'https://tools.e-hentai.org/tools/taglist'

export function tagListUrl(uid: number, badOnly = false, from?: string): string {
  return `${TAGLIST_URL}?uid=${uid}${badOnly ? '&badtags=1' : ''}${from ? `&from=${from}` : ''}`
}

export type TagListErrorKind = 'login' | 'network' | 'structure'

export class TagListFetchError extends Error {
  constructor(readonly kind: TagListErrorKind, message: string) {
    super(message)
  }
}

// tools 是另一個網域、不給 CORS，正式環境只能走 GM_xmlhttpRequest（帶 tools 那邊的登入 cookie）；
// 沒有 GM 的環境（測試）退回 fetch，跟 fetchGzText 同一套
async function fetchText(url: string): Promise<string> {
  if (!hasGMXHR) {
    const res = await fetch(url).catch(() => null)
    if (!res) throw new TagListFetchError('network', 'network error')
    if (!res.ok) throw new TagListFetchError('network', `HTTP ${res.status}`)
    return res.text()
  }
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  GM.xmlHttpRequest({
    method: 'GET',
    url,
    onload: (res) => {
      if (res.status === 200) resolve(res.responseText)
      else reject(new TagListFetchError('network', `HTTP ${res.status}`))
    },
    onerror: () => reject(new TagListFetchError('network', 'network error')),
  })
  return promise
}

async function fetchPage(url: string): Promise<TagListPage> {
  const html = await fetchText(url)
  // 沒登入時整頁只有這一句，沒有 #tagstats
  if (html.includes('You must be logged in')) throw new TagListFetchError('login', 'not logged in')
  const doc = new DOMParser().parseFromString(html, 'text/html')
  try {
    return parseTagListDocument(doc)
  } catch (e) {
    throw new TagListFetchError('structure', (e as Error).message)
  }
}

// 一頁 100 本圖庫，「Show Older」的 from= 是這頁最後一本那票的時間，下一頁只列更舊的、不會跟上一頁重複；
// 所有頁加起來正好是頁首「N recent tags on M public galleries」那份。游標只能往舊翻，只好一頁接一頁抓，
// 抓到一頁就交出去，畫面不用等全部抓完。
// 下一頁的網址只拿頁面上的 from= 自己組：badtags 頁的 Show Older 有沒有帶 badtags=1 沒看過實例，
// 照抄連結的話，萬一沒帶，第二頁起就會把一般紀錄接進標紅那份
export async function* fetchTagListPages(uid: number, badOnly: boolean): AsyncGenerator<TagListPage, void> {
  const first = await fetchPage(tagListUrl(uid, badOnly))
  // 一筆都沒解析到時，要有站方那句「沒有被判定不良的票」才算真的空，不然當成頁面格式變了
  if (badOnly && !first.galleries.length && !first.emptyNotice) {
    throw new TagListFetchError('structure', 'empty badtags page without the site notice')
  }
  yield first
  const seen = new Set<string>()
  for (let from = first.olderFrom; from && !seen.has(from);) {
    seen.add(from)
    const page = await fetchPage(tagListUrl(uid, badOnly, from))
    yield page
    from = page.olderFrom
  }
}
