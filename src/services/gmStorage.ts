import { GM, GM_info } from '$'

export const hasGM = typeof GM?.getValue === 'function'
export const hasGMXHR = typeof GM?.xmlHttpRequest === 'function'

/** 無痕視窗的 IndexedDB 關掉就沒了，GM storage 卻可能跟一般視窗共用 */
export function isIncognito(): boolean {
  return (GM_info as { isIncognito?: boolean } | undefined)?.isIncognito === true
}

export async function cacheGet(key: string): Promise<string | null> {
  if (hasGM) return (await GM.getValue<string>(key, '')) || null
  return localStorage.getItem(key)
}

export async function cacheSet(key: string, value: string): Promise<void> {
  if (hasGM) { await GM.setValue(key, value); return }
  localStorage.setItem(key, value)
}

export async function cacheKeys(prefix: string): Promise<string[]> {
  const keys = hasGM ? await GM.listValues() : Object.keys(localStorage)
  return keys.filter((key) => key.startsWith(prefix))
}

export async function cacheDelete(key: string): Promise<void> {
  if (hasGM) { await GM.deleteValue(key); return }
  localStorage.removeItem(key)
}
