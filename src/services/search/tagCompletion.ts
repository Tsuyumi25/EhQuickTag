// 找出搜尋框游標前面正在打、還沒完成的那一段字

import { ALL_NS, NS_ALIASES, QUALIFIER_SET } from '@/services/search/searchSyntax'

export interface CompletionSpan {
  start: number
  end: number
  sign: '' | '-' | '~'
  ns: string | null
  query: string
}

// 還沒打完的引號也算一個
const WORD_RE = /[^\s"]*"[^"]*"?[^\s"]*|[^\s"]+/g
const WORD_REST = /^[^\s"]*/
/** 到收尾的引號為止。引號前緊接著冒號、空格或正負號，是下一個條件的開頭，代表這段還沒收尾 */
const QUOTED_REST = /^(?:[^"]*[^\s":~-])?"[^\s"]*/
/** 標籤名稱裡的空格不一定會加引號，往前併這麼多個字一起查 */
const MAX_WORDS = 4
const PLAIN_WORD = /^[^\s":$*%~-][^\s":$*%]*$/
/** 帶正負號或分類的字只能當一段的開頭 */
const OPENING_WORD = /^[-~]?(?:[a-z]+:)?[^\s":$*%]+$/i

function parseSpan(text: string, start: number, end: number, caret: number): CompletionSpan | null {
  let query = text.slice(start, caret)
  const sign = query[0] === '-' || query[0] === '~' ? query[0] : ''
  query = query.slice(sign.length)
  let ns: string | null = null
  const colon = query.indexOf(':')
  if (colon > 0) {
    const head = query.slice(0, colon).toLowerCase()
    if (QUALIFIER_SET.has(head)) return null
    ns = ALL_NS.has(head) ? head : NS_ALIASES[head] ?? null
    if (ns) query = query.slice(colon + 1)
  }
  if (query.startsWith('"')) query = query.slice(1)
  // 結尾是 $ 或收尾引號，已經是一個完整的條件
  if (/["$*%]$/.test(query) || (!query.trim() && !ns)) return null
  return { start, end, sign, ns, query }
}

/** 涵蓋字數多的在前 */
export function completionSpans(text: string, caret: number): CompletionSpan[] {
  const words = [...text.slice(0, caret).matchAll(WORD_RE)]
  const last = words.at(-1)
  if (!last || last.index + last[0].length !== caret) return []
  // 游標停在字中間時，後半截一起換掉
  const rest = last[0].includes('"') ? QUOTED_REST : WORD_REST
  const end = caret + (rest.exec(text.slice(caret))?.[0].length ?? 0)

  let first = words.length - 1
  while (
    first > 0 && words.length - first < MAX_WORDS
    && PLAIN_WORD.test(words[first][0]) && OPENING_WORD.test(words[first - 1][0])
  ) first -= 1

  return words.slice(first).flatMap((word) => parseSpan(text, word.index, end, caret) ?? [])
}
