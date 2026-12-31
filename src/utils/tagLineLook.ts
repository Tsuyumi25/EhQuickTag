import { parseTerm } from '@/services/search/searchSyntax'
import { findEntryByNsTag, tagDbVersion } from '@/services/tags/tagDb'
import { TagState, type LineTextAlign, type SeparatorLine } from '@/types'

// 標籤列與設定頁的預覽共用，兩邊才會長得一樣

// Off 給 explicit class（即使沒對應 style）：給 e2e / 外部觀察者一個正面條件
// 可 assert，避免「不是 include / or / exclude 就是 Off」的 negate 推論在新 state
// 加入時靜默漏掉
export const BUTTON_STATE_CLASS: Record<TagState, string> = {
  [TagState.Include]: 'eqt-tag-bar__btn--include',
  [TagState.Or]:      'eqt-tag-bar__btn--or',
  [TagState.Exclude]: 'eqt-tag-bar__btn--exclude',
  [TagState.Off]:     'eqt-tag-bar__btn--off',
}

/** 放好幾個標籤的按鈕不屬於哪一個，沒有圖示 */
export function buttonIconUrl(tags: readonly string[]): string | undefined {
  // 標籤庫比標籤列晚到，載完要重畫
  void tagDbVersion.value
  if (tags.length !== 1) return undefined
  const { namespace, tag } = parseTerm(tags[0])
  return namespace ? findEntryByNsTag(namespace, tag)?.iconUrl : undefined
}

export function separatorClass({ style }: SeparatorLine, defaultAlign: LineTextAlign): string[] {
  return [
    `eqt-tag-bar__line--separator-${style?.line ?? 'solid'}`,
    `eqt-tag-bar__line--separator-pos-${style?.linePosition ?? 'middle'}`,
    `eqt-tag-bar__line--separator-align-${style?.textAlign ?? defaultAlign}`,
  ]
}

export function separatorStyle({ color, style }: SeparatorLine): Record<string, string> {
  return {
    ...(color ? { '--line-color': color } : {}),
    ...(style?.lineThickness ? { '--separator-line-thickness': `${style.lineThickness}px` } : {}),
    ...(style?.lineLength !== undefined ? { '--separator-line-length': `${style.lineLength}%` } : {}),
    ...(style?.textSize ? { fontSize: `${style.textSize}px` } : {}),
  }
}
