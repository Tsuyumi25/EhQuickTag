import { useEventListener } from '@vueuse/core'
import type { MaybeRefOrGetter } from 'vue'

/** 元素在不在釘在畫面上的那一層裡（自己或祖先是 position: fixed） */
export function isPinned(el: Element | null): boolean {
  for (let node = el; node; node = node.parentElement) {
    if (getComputedStyle(node).position === 'fixed') return true
  }
  return false
}

function canScroll(el: Element, axis: 'x' | 'y', delta: number): boolean {
  const style = getComputedStyle(el)
  const [overflow, at, max] = axis === 'y'
    ? [style.overflowY, el.scrollTop, el.scrollHeight - el.clientHeight]
    : [style.overflowX, el.scrollLeft, el.scrollWidth - el.clientWidth]
  if (overflow !== 'auto' && overflow !== 'scroll') return false
  // 捲到底時 scrollTop 可能帶小數，跟整數的上限差不到 1px
  return delta < 0 ? at > 0 : at < max - 1
}

/**
 * 滾輪落在這個浮層上時，不捲到背後的頁面。
 * overscroll-behavior: contain 不夠用：Firefox 裡內容剛好放得下、不必捲的框不算數，照樣傳到背後
 */
export function useContainWheel(layer: MaybeRefOrGetter<HTMLElement | null>, enabled: () => boolean = () => true): void {
  useEventListener(layer, 'wheel', (event: WheelEvent) => {
    // Ctrl 加滾輪是縮放頁面
    if (event.ctrlKey || !enabled()) return
    const [axis, delta] = Math.abs(event.deltaY) >= Math.abs(event.deltaX)
      ? ['y', event.deltaY] as const
      : ['x', event.deltaX] as const
    const root = event.currentTarget as Element
    for (let node = event.target as Element | null; node; node = node === root ? null : node.parentElement) {
      if (canScroll(node, axis, delta)) return
    }
    event.preventDefault()
  }, { passive: false })
}
