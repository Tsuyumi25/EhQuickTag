import { describe, expect, beforeEach, vi } from 'vitest'
import { test, fc } from '@fast-check/vitest'
import { effectScope, ref, nextTick } from 'vue'
import { tokenIdentity } from '@/services/search/tagState'
import { tokenArb } from '@/services/search/test-helpers'
import { cacheSet } from '@/services/gmStorage'

// === Mocks ===
// searchSession 依賴 gmStorage（persist） + store（enableHistory）。
// 測試環境用 in-memory mock，避免 GM/localStorage 副作用。

vi.mock('@/services/gmStorage', () => ({
  hasGM: false,
  hasGMXHR: false,
  cacheGet: vi.fn(async () => null),
  cacheSet: vi.fn(async () => {}),
}))

vi.mock('@/services/store', async () => {
  const { ref } = await import('vue')
  return { enableHistory: ref(true) }
})

import {
  sessionTerms,
  history,
  bindSearchBar,
  buttonState,
  clearSearch,
  clearHistory,
  recordSubmitAndFlush,
  pressButton,
  pressTerm,
  termState,
} from './searchSession'
import { parseTerm, serializeTerm } from '@/services/search/searchSyntax'
import type { Selection } from '@/services/tagPick'
import { TagState } from '@/types'

// === Session test 環境 ===
//
// searchSession 是 module-level singleton；每個 test 前重置 ref + 在
// effectScope 內呼 bindSearchBar，讓 watch / onScopeDispose 有 scope 可掛。
// scope.stop() 在 test 結束時收尾。

let scope: ReturnType<typeof effectScope> | null = null
// searchText 用 ref 而非 let—— bindSearchBar 內 watch(opts.modelValue) 需要
// reactive deps 才會 fire。modelValue: () => searchText.value 讓 watch 追到。
const searchText = ref('')

function setupSession(initial = ''): void {
  searchText.value = initial
  scope = effectScope()
  scope.run(() => {
    bindSearchBar({
      modelValue: () => searchText.value,
      emitUpdate: (v) => { searchText.value = v },
    })
  })
}

function teardownSession(): void {
  scope?.stop()
  scope = null
  sessionTerms.value = []
  history.value = []
  searchText.value = ''
}

beforeEach(() => {
  // 每個 test 清乾淨，避免 module-level singleton 殘留
  sessionTerms.value = []
  history.value = []
  searchText.value = ''
})

// === I1 / I3 / I4 驗算 helper ===

function activeIds(): Set<string> {
  return new Set(
    sessionTerms.value.filter(c => c.active)
      .map(c => tokenIdentity(c.positive))
      .filter((x): x is string => !!x),
  )
}

function offIds(): Set<string> {
  return new Set(
    sessionTerms.value.filter(c => !c.active)
      .map(c => tokenIdentity(c.positive))
      .filter((x): x is string => !!x),
  )
}

function historyIds(): Set<string> {
  return new Set(
    history.value.map(p => tokenIdentity(p)).filter((x): x is string => !!x),
  )
}

function textIds(): Set<string> {
  return new Set(
    searchText.value.split(/\s+/).filter(Boolean)
      .map(p => tokenIdentity(p))
      .filter((x): x is string => !!x),
  )
}

function verifyInvariants(): void {
  const A = activeIds()
  const O = offIds()
  const H = historyIds()
  const T = textIds()

  // I1: A === T
  expect(A).toEqual(T)

  // I3: O ⊆ H（enableHistory=true 在 mock 內）
  for (const id of O) expect(H.has(id)).toBe(true)

  // I4: A ∩ O === ∅（by construction，entry.active 互斥）
  for (const id of A) expect(O.has(id)).toBe(false)
}

// ============================================================
// bindSearchBar 契約
// ============================================================

describe('bindSearchBar 契約', () => {
  test('在 effectScope 外呼叫 → throw', () => {
    expect(() => bindSearchBar({
      modelValue: () => '',
      emitUpdate: () => {},
    })).toThrow(/effect scope/)
  })

  test('在 effectScope 內呼叫 → OK', () => {
    const s = effectScope()
    expect(() => s.run(() => bindSearchBar({
      modelValue: () => '',
      emitUpdate: () => {},
    }))).not.toThrow()
    s.stop()
  })
})

// ============================================================
// 單一 command 後 invariant 成立
// ============================================================

describe('單一 command 後 invariant 成立', () => {
  test('關掉一個標籤後 I1/I3/I4 成立', async () => {
    setupSession('foo$ bar$')
    pressTerm('foo$', 'positive')
    expect(searchText.value).toBe('bar$')
    await nextTick()
    verifyInvariants()
    teardownSession()
  })

  test('clearSearch 後 I1/I3/I4 成立', async () => {
    setupSession('foo$ bar$')
    clearSearch()
    await nextTick()
    verifyInvariants()
    teardownSession()
  })

  test('clearHistory 後 I1/I3/I4 成立', async () => {
    setupSession('foo$ bar$')
    clearSearch()         // 把它們踢進 history（O ⊆ H）
    await nextTick()
    clearHistory()        // 清掉 H \ O → O 部分被保留
    await nextTick()
    verifyInvariants()
    teardownSession()
  })

  test('recordSubmitAndFlush 後 I1/I3/I4 成立', async () => {
    setupSession('foo$ bar$')
    await recordSubmitAndFlush()
    await nextTick()
    verifyInvariants()
    teardownSession()
  })

  test('歷史加回搜尋後 I1/I3/I4 成立', async () => {
    setupSession('foo$')
    clearSearch()         // foo$ 變 off entry + 進 H
    await nextTick()
    pressTerm('bar$', 'positive')
    await nextTick()
    verifyInvariants()
    teardownSession()
  })
})

// ============================================================
// 刷選：一個事件裡連按好幾顆，中間沒有 nextTick
// ============================================================

describe('同一個事件裡連續按下', () => {
  test('每一顆都留得住', () => {
    setupSession('')
    for (const tag of ['a$', 'b$', 'c$']) pressTerm(tag, 'positive')
    expect(searchText.value).toBe('a$ b$ c$')
    teardownSession()
  })

  // 組合按鈕跟單顆按鈕管到同一個標籤：關掉其中一顆，另一顆當下就不再是選中，
  // 刷選才會跟慢慢刷的時候一樣跳過它
  test('狀態立刻反映前一顆剛改的結果', () => {
    setupSession('a$ -b$')
    const combo = ['a$', '-b$']
    expect(buttonState(combo)).toBe(TagState.Include)
    pressButton(['a$'], 'positive')
    expect(buttonState(combo)).toBe(TagState.Off)
    expect(termState('b$')).toBe(TagState.Exclude)
    teardownSession()
  })
})

// ============================================================
// 隨機 command 序列下 invariant 永遠成立（fc.commands-like）
// ============================================================

describe('隨機 command 序列', () => {
  type Command =
    | { kind: 'press'; positive: string; key: Selection }
    | { kind: 'clearSearch' }
    | { kind: 'clearHistory' }
    | { kind: 'recordSubmit' }
    | { kind: 'setText'; text: string }

  const commandArb: fc.Arbitrary<Command> = fc.oneof(
    fc.tuple(tokenArb, fc.constantFrom<Selection>('positive', 'negative', 'or'))
      .map(([token, key]) => ({ kind: 'press' as const, positive: serializeTerm({ ...parseTerm(token), prefix: null }), key })),
    fc.constant({ kind: 'clearSearch' as const }),
    fc.constant({ kind: 'clearHistory' as const }),
    fc.constant({ kind: 'recordSubmit' as const }),
    fc.array(tokenArb, { maxLength: 4 }).map(arr => ({ kind: 'setText' as const, text: arr.join(' ') })),
  )

  test.prop([
    fc.array(tokenArb, { maxLength: 4 }).map(arr => arr.join(' ')),
    fc.array(commandArb, { maxLength: 8 }),
  ])(
    '任意 command 序列後 I1/I3/I4 都成立',
    async (initialText, commands) => {
      setupSession(initialText)
      try {
        for (const cmd of commands) {
          switch (cmd.kind) {
            case 'press':
              pressTerm(cmd.positive, cmd.key)
              break
            case 'clearSearch':
              clearSearch()
              break
            case 'clearHistory':
              clearHistory()
              break
            case 'recordSubmit':
              await recordSubmitAndFlush()
              break
            case 'setText':
              searchText.value = cmd.text
              break
          }
          // 每個 command 後 await nextTick 讓 watch 觸發 syncFromSearch，
          // 再驗 I1/I3/I4
          await nextTick()
          verifyInvariants()
        }
      } finally {
        teardownSession()
      }
    },
  )
})

describe('歷史存檔', () => {
  const saved = vi.mocked(cacheSet)
  const press = async (...terms: string[]) => {
    for (const term of terms) pressTerm(term, 'positive')
    await nextTick()
    await vi.advanceTimersByTimeAsync(150)
  }

  beforeEach(() => {
    vi.useFakeTimers()
    saved.mockClear()
    return () => {
      teardownSession()
      saved.mockImplementation(async () => {})
      vi.useRealTimers()
    }
  })

  test('反覆刷掉同一排標籤只存一次，順序變了才再存', async () => {
    setupSession('')
    for (let i = 0; i < 6; i++) await press('sample1', 'sample2')
    expect(saved.mock.calls.map(call => call[1])).toEqual(['["sample2","sample1"]'])
    for (let i = 0; i < 4; i++) await press('sample2', 'sample1')
    expect(saved.mock.calls.map(call => call[1]).slice(1)).toEqual(['["sample1","sample2"]'])
  })

  test('本頁的歷史是空的，清除歷史照樣寫入：別的分頁可能存過', async () => {
    setupSession('')
    clearHistory()
    await vi.advanceTimersByTimeAsync(150)
    expect(saved.mock.calls.map(call => call[1])).toEqual(['[]'])
  })

  test('送出搜尋前會等還在寫的那一筆寫完', async () => {
    saved.mockImplementation(() => new Promise(resolve => setTimeout(resolve, 400)))
    setupSession('')
    await press('sample1')
    await press('sample1')
    expect(saved).toHaveBeenCalledTimes(1)

    let flushed = false
    const flush = recordSubmitAndFlush().then(() => { flushed = true })
    await vi.advanceTimersByTimeAsync(100)
    expect(flushed).toBe(false)
    await vi.advanceTimersByTimeAsync(400)
    await flush
  })

  test('存不了也不擋住送出搜尋', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    saved.mockRejectedValue(new Error('storage full'))
    setupSession('sample1')
    await expect(recordSubmitAndFlush()).resolves.toBeUndefined()
    report.mockRestore()
  })
})
