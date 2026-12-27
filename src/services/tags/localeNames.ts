import { watch, type Ref } from 'vue'
import { fetchGzText } from '@/services/tags/fetchGzText'
import { dropDownload, readDownload, saveDownload } from '@/services/downloadCache'
import { setLocaleNames, type LocaleNames, type LocaleNamesLanguage } from '@/services/tags/tagDb'

// 日韓標籤譯名：tag-wiki workflow 每天用 scripts/gen-locale-tags.py 重建，放在 data 分支的 locale-tags/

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

function isLocaleNamesLanguage(language: string): language is LocaleNamesLanguage {
  return (LANGUAGES as readonly string[]).includes(language)
}

function parseNames(text: string): LocaleNames | null {
  const names: unknown = JSON.parse(text)
  return typeof names === 'object' ? names as LocaleNames | null : null
}

async function loadLocaleNames(language: LocaleNamesLanguage, mirror: LocaleTagsMirror, ttlDays: number): Promise<LocaleNames> {
  return await readDownload(CACHE_PREFIX + language, ttlDays, parseNames) ?? fetchLocaleNames(language, mirror)
}

async function fetchLocaleNames(language: LocaleNamesLanguage, mirror: LocaleTagsMirror): Promise<LocaleNames> {
  const text = await fetchGzText(localeTagsUrl(mirror, language))
  const names = parseNames(text)
  if (!names) throw new Error('Locale tag names payload is not an object')
  saveDownload(CACHE_PREFIX + language, text)
  return names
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

/** 不看快取，重抓目前的標籤語言；另一種語言的快取丟掉，換過去時再抓 */
export async function refreshLocaleNames(language: Readonly<Ref<string>>, mirror: LocaleTagsMirror): Promise<void> {
  const active = language.value
  for (const other of LANGUAGES) if (other !== active) dropDownload(CACHE_PREFIX + other)
  if (!isLocaleNamesLanguage(active)) return
  const names = await fetchLocaleNames(active, mirror)
  if (language.value === active) setLocaleNames({ language: active, names })
}
