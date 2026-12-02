import { ref } from 'vue'

/** 日期是新到舊；其餘三種是那一段的票數多到少，同數再照日期 */
export const SORT_KEYS = ['date', 'started', 'up', 'down'] as const
export type SortKey = typeof SORT_KEYS[number]

// 紀錄、標紅兩個分頁共用同一組設定，modal 開著切分頁時沿用；重新整理頁面就回預設
export const groupByDay = ref(true)
export const sortKey = ref<SortKey>('date')
