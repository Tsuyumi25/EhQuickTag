import { watch, type Ref } from 'vue'
import { fetchGzText } from '@/services/tags/fetchGzText'
import { cacheDelete, cacheGet, cacheSet } from '@/services/gmStorage'
import { setLocaleNames, type LocaleNames, type LocaleNamesLanguage } from '@/services/tags/tagDb'

// 日韓標籤譯名：tag-wiki workflow 每週用 scripts/gen-locale-tags.py 重建，放在 data 分支的 locale-tags/

export type LocaleTagsMirror = 'jsdelivr' | 'fastly' | 'gcore' | 'github'

const ASSET_DIR = 'Tsuyumi25/EhQuickTag@data/locale-tags/'

export const LOCALE_TAGS_MIRRORS: Record<LocaleTagsMirror, { label: string; base: string }> = {
  jsdelivr: { label: 'jsDelivr', base: `https://cdn.jsdelivr.net/gh/${ASSET_DIR}` },
  fastly:   { label: 'jsDelivr (Fastly)', base: `https://fastly.jsdelivr.net/gh/${ASSET_DIR}` },
  gcore:    { label: 'jsDelivr (Gcore)', base: `https://gcore.jsdelivr.net/gh/${ASSET_DIR}` },
  github:   { label: 'GitHub Raw', base: 'https://raw.githubusercontent.com/Tsuyumi25/EhQuickTag/data/locale-tags/' },
}

export function localeTagsUrl(mirror: LocaleTagsMirror, language: LocaleNamesLanguage): string {
  return `${LOCALE_TAGS_MIRRORS[mirror].base}${language}.json.gz`
}

const LANGUAGES: readonly LocaleNamesLanguage[] = ['ja', 'ko']
const CACHE_PREFIX = 'eqt_locale_tags_v1_'
const CACHE_TS_PREFIX = 'eqt_locale_tags_v1_ts_'

function isLocaleNamesLanguage(language: string): language is LocaleNamesLanguage {
  return (LANGUAGES as readonly string[]).includes(language)
}

async function loadLocaleNames(language: LocaleNamesLanguage, mirror: LocaleTagsMirror, ttlDays: number): Promise<LocaleNames> {
  const key = CACHE_PREFIX + language
  const tsKey = CACHE_TS_PREFIX + language
  const cachedTs = Number(await cacheGet(tsKey)) || 0
  if (Date.now() - cachedTs < ttlDays * 24 * 60 * 60 * 1000) {
    const cached = await cacheGet(key)
    if (cached) return JSON.parse(cached) as LocaleNames
  }
  const text = await fetchGzText(localeTagsUrl(mirror, language))
  const names: unknown = JSON.parse(text)
  if (typeof names !== 'object' || names === null) throw new Error('Locale tag names payload is not an object')
  await cacheSet(key, text)
  await cacheSet(tsKey, String(Date.now()))
  return names as LocaleNames
}

async function apply(language: string, mirror: LocaleTagsMirror, ttlDays: number, current: Readonly<Ref<string>>): Promise<void> {
  if (!isLocaleNamesLanguage(language)) {
    setLocaleNames(null)
    return
  }
  const names = await loadLocaleNames(language, mirror, ttlDays)
  // 抓的途中又換了標籤語言，這份已經不是現在要的
  if (current.value === language) setLocaleNames({ language, names })
}

/** 跟著標籤語言載入或卸下日韓譯名 */
export function watchLocaleNames(
  language: Readonly<Ref<string>>,
  mirror: Readonly<Ref<LocaleTagsMirror>>,
  ttlDays: Readonly<Ref<number>>,
): void {
  watch(language, (value) => {
    apply(value, mirror.value, ttlDays.value, language).catch((e) => console.error(`[localeNames] ${value} load failed:`, e))
  }, { immediate: true })
}

/** 丟掉兩種語言的快取，照目前的標籤語言重抓 */
export async function refreshLocaleNames(language: Readonly<Ref<string>>, mirror: LocaleTagsMirror, ttlDays: number): Promise<void> {
  await Promise.all(LANGUAGES.flatMap(l => [cacheDelete(CACHE_PREFIX + l), cacheDelete(CACHE_TS_PREFIX + l)]))
  await apply(language.value, mirror, ttlDays, language)
}
