import { watch } from 'vue'
import { tagBarZoom, tagPress, tagShadow, tagShape, type TagPress, type TagShadow, type TagShape } from '@/services/store'

const RADIUS: Record<TagShape, number> = { square: 3, capsule: 5, pill: 999 }
const SHADOW: Record<TagShadow, readonly [x: number, y: number]> = { none: [0, 0], bottom: [0, 2], corner: [1.5, 1.5] }

/** 按下時沉進陰影裡，走的距離就是陰影的長度；沒有陰影時往下 1px */
function tagStyleVariables(shape: TagShape, shadow: TagShadow, press: TagPress): Record<string, string> {
  const [x, y] = SHADOW[shadow]
  const [sinkX, sinkY] = press === 'none' ? [0, 0] : shadow === 'none' ? [0, 1] : [x, y]
  const lift = press === 'lift' ? 0.5 : 0
  return {
    'radius': `${RADIUS[shape]}px`,
    'shadow-x': `${x}px`,
    'shadow-y': `${y}px`,
    'lift-x': `${sinkX * lift}px`,
    'lift-y': `${sinkY * lift}px`,
    'lift-shadow': `${1 + lift}`,
    'sink-x': `${sinkX}px`,
    'sink-y': `${sinkY}px`,
    'sink-shadow': press === 'none' ? '1' : '0',
  }
}

// 掛在 <html>：標籤列在 #eqt-bar-anchor，瀏覽標籤與設定頁的預覽在 #eqt-app，兩邊都要讀得到
export function bindTagStyleVariables(root: HTMLElement): void {
  watch([tagShape, tagShadow, tagPress], ([shape, shadow, press]) => {
    for (const [name, value] of Object.entries(tagStyleVariables(shape, shadow, press))) {
      root.style.setProperty(`--eqt-tag-${name}`, value)
    }
  }, { immediate: true })
  watch(tagBarZoom, (zoom) => { root.style.setProperty('--eqt-tag-scale', String(zoom / 100)) }, { immediate: true })
}
