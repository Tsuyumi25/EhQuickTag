import { computed, onScopeDispose, ref, watch, type ComputedRef, type Ref } from 'vue'
import { useEventListener } from '@vueuse/core'
import { TOAST_ROOT_ID } from '@/composables/useEqtToast'
import { glanceSrc } from '@/services/appOverlays'
import { confirmRequest } from '@/services/confirmDialog'

const TEXT_FIELD = 'input, textarea, select, [contenteditable]'
// 浮層自己，以及從它開出去、掛在別處的選單與視窗
const OWN_LAYERS = `.eqt-tag-bar__lines--popup, #eqt-app, #${TOAST_ROOT_ID}, .eqt-context-menu, .eqt-anchored-popover`

/**
 * 點搜尋框時叫出的浮層。跟 popup 一樣點自己以外的地方或按 Esc 就收起，
 * 但不鎖捲動、也不攔那一下點擊：旁邊的頁面照常使用
 */
export function useSearchBoxPopup({ input, searchArea, enabled }: {
  input: HTMLInputElement
  searchArea: HTMLElement
  enabled: Ref<boolean>
}): { visible: ComputedRef<boolean>, open: () => void, close: () => void } {
  const opened = ref(false)
  const visible = computed(() => enabled.value && opened.value)

  function open(): void {
    opened.value = enabled.value
  }

  // 焦點還給搜尋框：Tab 走進浮層之後，停著的按鈕會跟著浮層一起消失
  function close(): void {
    opened.value = false
    input.focus({ preventScroll: true })
  }

  const isInside = (path: EventTarget[]) => path.some(el =>
    el === input || (el instanceof Element && el.matches(OWN_LAYERS)))

  // Chrome 點一下空的輸入框就列出以前送出過的字，畫在網頁之上，浮層蓋不過它
  const nativeAutocomplete = input.autocomplete
  watch(enabled, (on) => { input.autocomplete = on ? 'off' : nativeAutocomplete }, { immediate: true })
  onScopeDispose(() => { input.autocomplete = nativeAutocomplete })

  // 聽 click 而不是 focus：切回視窗時瀏覽器會把焦點還給搜尋框，浮層會自己冒出來
  useEventListener(input, 'click', open)

  // 從浮層裡按下、拖到外面才放開，也不算點外面
  let pressedInside = false
  useEventListener(window, 'pointerdown', (event) => { pressedInside = isInside(event.composedPath()) }, true)
  useEventListener(window, 'click', (event) => {
    if (!pressedInside && !isInside(event.composedPath())) opened.value = false
  }, true)

  // 搜尋框到浮層之間隔著原生的按鈕與連結，Tab 經過它們時不收
  useEventListener(window, 'keyup', (event) => {
    if (event.key !== 'Tab' || !document.activeElement) return
    if (document.activeElement === input) open()
    else if (!searchArea.contains(document.activeElement) && !document.activeElement.closest(OWN_LAYERS)) opened.value = false
  })

  useEventListener(window, 'keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || confirmRequest.value || glanceSrc.value || !visible.value) return
    if (event.target !== input && (event.target as Element).closest?.(TEXT_FIELD)) return
    event.preventDefault()
    close()
  })

  // 點標籤時焦點留在搜尋框，挑完直接按 Enter 就送出。
  // Firefox 的 mousedown 被擋下之後不會有 :active，按下的樣子自己標
  let pressed: Element | null = null
  useEventListener(searchArea, 'mousedown', (event) => {
    if (!visible.value || document.activeElement !== input || !isInside(event.composedPath())) return
    const target = event.target as Element
    if (target.closest(TEXT_FIELD)) return
    event.preventDefault()
    if (event.button !== 0) return
    pressed = target.closest('button, a')
    pressed?.setAttribute('data-pressed', '')
  }, true)
  useEventListener(window, 'mouseup', () => {
    pressed?.removeAttribute('data-pressed')
    pressed = null
  }, true)

  return { visible, open, close }
}
