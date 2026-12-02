// 從 taglist 的票算出統計。只加總頁面上看得到的東西（紅字、粗體、斜體、分值、時間），不推頁面沒給的狀態
import type { TagListGallery, TagListVote } from './tagList'

export type VotePart = 'started' | 'up' | 'down'

/** 斜體是本人發起；其餘照分值正負分成在別人的標籤上贊成、反對。三段互不重疊，加起來就是票數 */
export function votePart(vote: TagListVote): VotePart {
  return vote.started ? 'started' : vote.score > 0 ? 'up' : 'down'
}

export function voteParts(galleries: readonly TagListGallery[]): Record<VotePart, number> {
  const parts = { started: 0, up: 0, down: 0 }
  for (const g of galleries) for (const v of g.votes) parts[votePart(v)]++
  return parts
}
