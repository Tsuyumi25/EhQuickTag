import { computed, ref, shallowRef, type ShallowRef } from 'vue'
import { fetchTagListPages, TagListFetchError, type TagListErrorKind } from '@/services/tagStats/fetchTagList'
import { redVotes as collectRedVotes, withdrawnEntries, type TagListPage } from '@/services/tagStats/tagList'

// 第一頁一到就先畫，後面的頁抓到一頁接一頁；開過一次就留在記憶體裡，重新整理頁面才會再抓
const all = shallowRef<TagListPage | null>(null)
const bad = shallowRef<TagListPage | null>(null)
const loading = ref(false)
const loadingMore = ref(false)
const error = ref<{ kind: TagListErrorKind, message: string } | null>(null)
let loadedUid: number | null = null

// 每個排法都用同一份標紅清單，標紅怎麼算只有這裡說了算。後面的頁還沒到時，有些標紅會晚一點才對得上
const redVotes = computed(() => all.value && bad.value ? collectRedVotes(bad.value.galleries, all.value.galleries) : [])
const withdrawn = computed(() => bad.value ? withdrawnEntries(bad.value.galleries) : [])

function toError(e: unknown): { kind: TagListErrorKind, message: string } {
  return e instanceof TagListFetchError ? { kind: e.kind, message: e.message } : { kind: 'network', message: String(e) }
}

// 準確度表每頁都一樣，留第一頁的；後面的頁只把圖庫接到尾巴，頁面照日期新到舊，接上去的一定排在最後
async function appendRest(pages: AsyncGenerator<TagListPage, void>, target: ShallowRef<TagListPage | null>): Promise<void> {
  for await (const page of pages) {
    target.value = { ...target.value!, galleries: [...target.value!.galleries, ...page.galleries] }
  }
}

async function load(uid: number, force = false): Promise<void> {
  if (loading.value || loadingMore.value) return
  if (!force && loadedUid === uid && all.value) return
  loading.value = true
  error.value = null
  // badtags 頁比 60 天還往回，要另外讀 badtags=1 那一份
  const allPages = fetchTagListPages(uid, false)
  const badPages = fetchTagListPages(uid, true)
  try {
    const [allFirst, badFirst] = await Promise.all([allPages.next(), badPages.next()])
    if (allFirst.done || badFirst.done) return
    all.value = allFirst.value
    bad.value = badFirst.value
    loadedUid = uid
  } catch (e) {
    error.value = toError(e)
    return
  } finally {
    loading.value = false
  }
  // 抓到一半失敗時，已經畫出來的頁留著，錯誤疊在上面講。等兩份都停了才放開重新讀取：
  // 一份先失敗就放開的話，另一份還在背景接頁，會接到重新讀取的新資料尾巴上
  loadingMore.value = true
  const results = await Promise.allSettled([appendRest(allPages, all), appendRest(badPages, bad)])
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
  if (failed) error.value = toError(failed.reason)
  loadingMore.value = false
}

export function useTagStats() {
  return { all, bad, loading, loadingMore, error, load, redVotes, withdrawn }
}
