import { watch } from 'vue'
import { tagBarZoom, tagPress, tagShadow, tagShape, type TagPress, type TagShadow, type TagShape } from '@/services/store'

const RADIUS: Record<TagShape, number> = { square: 3, capsule: 5, pill: 999 }
const SHADOW: Record<TagShadow, readonly [x: number, y: number]> = { none: [0, 0], bottom: [0, 2], corner: [1.5, 1.5] }

/** 縮放之後的框寬，取整。瀏覽器本來就會把框線取整，照沒取整的值算選中的三角形會差一點。
    CSS 的 round() 要到 Chrome 125、Firefox 118，更舊的瀏覽器會把用到它的樣式整條丟掉 */
export function tagBorderWidth(zoom: number): number {
  return Math.max(1, Math.floor(2 * zoom / 100))
}

/** 掛在哪個元素上，裡面的標籤就長那樣。按下時沉進陰影裡，走的距離就是陰影的長度；沒有陰影時往下 1px */
export function tagStyleVariables(shape: TagShape, shadow: TagShadow, press: TagPress): Record<string, string> {
  const [x, y] = SHADOW[shadow]
  const [sinkX, sinkY] = press === 'none' ? [0, 0] : shadow === 'none' ? [0, 1] : [x, y]
  const lift = press === 'lift' ? 0.5 : 0
  return {
    '--eqt-tag-radius': `${RADIUS[shape]}px`,
    '--eqt-tag-shadow-x': `${x}px`,
    '--eqt-tag-shadow-y': `${y}px`,
    '--eqt-tag-lift-x': `${sinkX * lift}px`,
    '--eqt-tag-lift-y': `${sinkY * lift}px`,
    '--eqt-tag-lift-shadow': `${1 + lift}`,
    '--eqt-tag-sink-x': `${sinkX}px`,
    '--eqt-tag-sink-y': `${sinkY}px`,
    '--eqt-tag-sink-shadow': press === 'none' ? '1' : '0',
  }
}

// 掛在 <html>：標籤列在 #eqt-bar-anchor，瀏覽標籤與設定頁的預覽在 #eqt-app，兩邊都要讀得到
export function bindTagStyleVariables(root: HTMLElement): void {
  watch([tagShape, tagShadow, tagPress], ([shape, shadow, press]) => {
    for (const [name, value] of Object.entries(tagStyleVariables(shape, shadow, press))) {
      root.style.setProperty(name, value)
    }
  }, { immediate: true })
  watch(tagBarZoom, (zoom) => {
    root.style.setProperty('--eqt-tag-scale', String(zoom / 100))
    root.style.setProperty('--eqt-tag-border', `${tagBorderWidth(zoom)}px`)
  }, { immediate: true })
}
