import { describe, expect, it } from 'vitest'
import { completionSpans } from '@/services/search/tagCompletion'

/** `|` 是游標 */
const spansOf = (typed: string) => completionSpans(typed.replace('|', ''), typed.indexOf('|'))
const read = (typed: string) => spansOf(typed).map(({ sign, ns, query }) => `${sign}${ns ? `${ns}:` : ''}${query}`)

describe('completionSpans', () => {
  it('名稱帶空格時不必加引號，前面幾個字一起查', () => {
    expect(read('two words|')).toEqual(['two words', 'words'])
    expect(read('f:two words|')).toEqual(['female:two words', 'words'])
    expect(read('-two words|')).toEqual(['-two words', 'words'])
    expect(read('one -two|')).toEqual(['-two'])
  })

  it('打完的條件不再查，也不跟後面的字併在一起', () => {
    expect(read('f:"two words$" next|')).toEqual(['next'])
    expect(read('f:one$ next|')).toEqual(['next'])
    expect(read('f:"two words$"|')).toEqual([])
    expect(read('f:one$|')).toEqual([])
    expect(read('one |')).toEqual([])
    expect(read('|')).toEqual([])
  })

  it('引號還沒收尾、只打了分類都查得到；上傳者這類不是標籤', () => {
    expect(read('f:"two wo|')).toEqual(['female:two wo'])
    expect(read('female:|')).toEqual(['female:'])
    expect(read('uploader:some|')).toEqual([])
  })

  it('標出來的範圍就是要被換掉的字，游標停在字中間時整個字都算', () => {
    const replaced = (typed: string) => spansOf(typed).map(({ start, end }) => typed.replace('|', '').slice(start, end))
    expect(replaced('a:x$ -two wo|')).toEqual(['-two wo', 'wo'])
    expect(replaced('tw|o a:x$')).toEqual(['two'])
  })

  it('游標在引號裡：收過尾的整個標籤一起換，還沒收尾的不動到後面的條件', () => {
    const replaced = (typed: string) => spansOf(typed).map(({ start, end }) => typed.replace('|', '').slice(start, end))
    expect(replaced('f:"two| words$" a:"x y$"')).toEqual(['f:"two words$"'])
    expect(replaced('f:"two words|" a:"x y$"')).toEqual(['f:"two words"'])
    expect(replaced('f:"two wo| a:"x y$"')).toEqual(['f:"two wo'])
    expect(replaced('f:"two wo| a:x$')).toEqual(['f:"two wo'])
  })
})
