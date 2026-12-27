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
}))

beforeEach(() => {
  vi.resetModules()
  storage.clear()
})

async function load(settings: object) {
  storage.set('eqt_settings', JSON.stringify(settings))
  const store = await import('@/services/store')
  await store.loadStore()
  return store
}

describe('舊版設定升級', () => {
  it.each([
    ['flat', 'square', 'none', 'none'],
    ['3d-border', 'square', 'bottom', 'lift'],
    ['offset-shadow', 'capsule', 'corner', 'sink'],
    ['pushable', 'capsule', 'bottom', 'sink'],
  ])('標籤樣式 %s', async (tagStylePreset, shape, shadow, press) => {
    const store = await load({ tagStylePreset })
    expect([store.tagShape.value, store.tagShadow.value, store.tagPress.value]).toEqual([shape, shadow, press])
  })

  it('新的外形已經選過，留著的舊樣式不蓋回去', async () => {
    const store = await load({ tagStylePreset: '3d-border', tagShape: 'pill', tagShadow: 'none', tagPress: 'none' })
    expect([store.tagShape.value, store.tagShadow.value, store.tagPress.value]).toEqual(['pill', 'none', 'none'])
  })

  it.each([[true, 'always'], [false, 'off']])('標籤列與搜尋面板的開關 %s', async (on, display) => {
    const store = await load({ tagBarEnabled: on, showSearchPanel: on })
    expect([store.tagBarDisplay.value, store.searchPanelDisplay.value]).toEqual([display, display])
  })
})
