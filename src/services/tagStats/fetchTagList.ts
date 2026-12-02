import { GM } from '$'
import { hasGMXHR } from '@/services/gmStorage'
import { parseTagListDocument } from './parseTagListDocument'
import type { TagListPage } from './tagList'

export const TAGLIST_URL = 'https://tools.e-hentai.org/tools/taglist'

export function tagListUrl(uid: number, badOnly = false): string {
  return `${TAGLIST_URL}?uid=${uid}${badOnly ? '&badtags=1' : ''}`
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

export async function fetchTagList(uid: number, badOnly: boolean): Promise<TagListPage> {
  const html = await fetchText(tagListUrl(uid, badOnly))
  // 沒登入時整頁只有這一句，沒有 #tagstats
  if (html.includes('You must be logged in')) throw new TagListFetchError('login', 'not logged in')
  const doc = new DOMParser().parseFromString(html, 'text/html')
  let page: TagListPage
  try {
    page = parseTagListDocument(doc)
  } catch (e) {
    throw new TagListFetchError('structure', (e as Error).message)
  }
  // 一筆都沒解析到時，要有站方那句「沒有被判定不良的票」才算真的空，不然當成頁面格式變了
  if (badOnly && !page.galleries.length && !page.emptyNotice) {
    throw new TagListFetchError('structure', 'empty badtags page without the site notice')
  }
  return page
}
