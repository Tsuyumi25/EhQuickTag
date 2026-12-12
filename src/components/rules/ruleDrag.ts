import { itemHeight, MAX_GROUP_DEPTH, type RuleConditionItem } from '@/services/listing/galleryRules'

// 各層群組與素材清單共用一個 type，素材才能拖進任何一層，條件也能丟回素材
export const RULE_CONDITIONS_GROUP = 'eqt-rule-conditions'

// 條件只從 chip 本體、數值條件的標籤與群組標題拖得起來；欄位、下拉選單與 chip 上的按鈕留給點擊
export const RULE_ITEM_HANDLE = '.eqt-gallery-chip, .eqt-rule-page__range, .eqt-rule-page__group-head'
export const RULE_ITEM_FILTER = 'input, select, .eqt-rule-page__chip-remove, .eqt-rule-page__polarity, .eqt-number-field'

/** 第 depth 層的清單收下這個項目之後，群組巢狀不會超過上限 */
export function fitsGroupDepth(depth: number, item: object): boolean {
  return depth + itemHeight(item as RuleConditionItem) <= MAX_GROUP_DEPTH
}
