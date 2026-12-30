import { nextTick, ref, shallowRef, type InjectionKey } from 'vue'
import { conditionsFromTerms, type MaterialCondition } from '@/services/listing/galleryRules'
import { inGlanceFrame } from '@/utils/glanceFrame'

export const showSettings = ref(false)
export const initialSettingsTab = ref<string | null>(null)
export const showSearchPopup = ref(false)
export const showRules = ref(false)
/** 規則頁收起來、讓出搜尋頁給使用者看即時效果 */
export const rulesCollapsed = ref(false)
// 放在頁面層級而不是規則頁元件裡：規則頁關掉再打開，素材還在
export const ruleMaterials = ref<MaterialCondition[]>([])
/** 條件用原始寫法編輯；關掉是圖形介面 */
export const ruleConditionSource = ref(false)
/** 打開規則頁時要選中的規則；規則頁接手之後清回 null */
export const requestedRuleId = ref<number | null>(null)

export function openRules(terms: readonly string[] = []): void {
  ruleMaterials.value.push(...conditionsFromTerms(terms, ruleMaterials.value))
  rulesCollapsed.value = false
  showRules.value = true
}

export function openRule(id: number): void {
  requestedRuleId.value = id
  rulesCollapsed.value = false
  showRules.value = true
}

export function openSettings(tab: string | null = null): void {
  initialSettingsTab.value = tab
  showSettings.value = true
}

/** 圖庫標籤區的設定按鈕落到哪一頁。/g/ 上沒人提供，維持 'gallery'；閱讀器裡接手的那份提供 'reader' */
export const GALLERY_SETTINGS_TAB: InjectionKey<string> = Symbol('gallerySettingsTab')

// EVR 的整合文件（docs/integration.md）寫明的 hook。先關掉我們的設定頁：它靠 onClickOutside 判斷關閉，
// EVR 的面板蓋上來之後，第一下點進 EVR 就會把它在背後關掉；等它卸載了再請 EVR 打開
export async function openEvrSettings(): Promise<void> {
  showSettings.value = false
  await nextTick()
  document.dispatchEvent(new Event('evr:open-settings'))
}

export function openSearchPopup(): void {
  showSearchPopup.value = true
}

/** 點搜尋框時冒出來的標籤列浮層；null 是收著 */
export const tagBarPopup = shallowRef<HTMLElement | null>(null)
/** 在搜尋框打字時跳出的標籤建議開著 */
export const searchSuggestOpen = ref(false)

/** 搜尋預覽框載入的網址；null 是關著 */
export const glanceSrc = ref<string | null>(null)

// 預覽框裡不再開一層框：已經是在看預覽了，「預覽」就等於在框裡直接搜過去。
// 雙擊動作、搜尋 popup 背景雙擊在框裡也走得到這裡；可見的預覽按鈕在框內另外藏起來
export function openGlance(href: string): void {
  if (inGlanceFrame) {
    location.href = href
    return
  }
  glanceSrc.value = href
}
