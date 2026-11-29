import { beforeEach, describe, expect, it, vi } from 'vitest'

const { storage } = vi.hoisted(() => {
  // store 連帶載入的 tagDb 在模組頂層就 new DOMParser()
  globalThis.DOMParser ??= class {} as typeof DOMParser
  return { storage: new Map<string, string>() }
})

vi.mock('$', () => ({ GM: {}, GM_addValueChangeListener: () => 0, GM_removeValueChangeListener: () => {} }))
vi.mock('@/services/gmStorage', () => ({
  hasGM: false,
  hasGMXHR: false,
  cacheGet: async (key: string) => storage.get(key) ?? null,
  cacheSet: async (key: string, value: string) => { storage.set(key, value) },
  cacheKeys: async (prefix: string) => [...storage.keys()].filter((key) => key.startsWith(prefix)),
  cacheDelete: async (key: string) => { storage.delete(key) },
}))

// store 是模組層級的單例，每個案例重新載入一份，前一案例設下的值才不會留著
async function loadWithSettings(settings: Record<string, unknown>) {
  storage.set('eqt_settings', JSON.stringify(settings))
  vi.resetModules()
  const store = await import('@/services/store')
  await store.loadStore()
  return store
}

beforeEach(() => storage.clear())

describe('tagLanguage 承接舊版 convertToTraditional', () => {
  it.each([
    [{ convertToTraditional: 'on' }, 'zh-Hant'],
    [{ convertToTraditional: 'off' }, 'zh-Hans'],
    [{ convertToTraditional: 'auto' }, 'auto'],
    [{}, 'auto'],
  ])('%j → %s', async (settings, expected) => {
    const store = await loadWithSettings(settings)
    expect(store.tagLanguage.value).toBe(expected)
  })

  it('已經存過 tagLanguage 就不再看舊值', async () => {
    const store = await loadWithSettings({ convertToTraditional: 'on', tagLanguage: 'en' })
    expect(store.tagLanguage.value).toBe('en')
  })
})
