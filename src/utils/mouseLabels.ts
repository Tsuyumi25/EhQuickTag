import { t } from '@/composables/useI18n'
import { MOUSE_BUTTONS, type MouseButtonName } from '@/services/mouseRoles'
import { mouseRoles } from '@/services/store'
import type { Selection } from '@/services/tagPick'

export const MOUSE_LABEL_KEYS: Record<MouseButtonName, string> = {
  left: 'settings.mouseLeft',
  middle: 'settings.mouseMiddle',
  right: 'settings.mouseRight',
}

/** 照使用者的滑鼠設定，做這件事的是哪顆鍵 */
export function mouseLabelOf(role: Selection): string {
  return t(MOUSE_LABEL_KEYS[MOUSE_BUTTONS.find(button => mouseRoles.value[button] === role)!])
}
