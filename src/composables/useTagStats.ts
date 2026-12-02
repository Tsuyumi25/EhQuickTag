import { computed, ref, shallowRef } from 'vue'
import { fetchTagList, TagListFetchError, type TagListErrorKind } from '@/services/tagStats/fetchTagList'
import { redVotes as collectRedVotes, withdrawnEntries, type TagListPage } from '@/services/tagStats/tagList'

// 整頁一次讀完（60 天、近千票也只有幾百 KB），開過一次就留在記憶體裡，重新整理頁面才會再抓
const all = shallowRef<TagListPage | null>(null)
const bad = shallowRef<TagListPage | null>(null)
const loading = ref(false)
const error = ref<{ kind: TagListErrorKind, message: string } | null>(null)
let loadedUid: number | null = null

// 每個排法都用同一份紅字清單，紅字怎麼算只有這裡說了算
const redVotes = computed(() => all.value && bad.value ? collectRedVotes(bad.value.galleries, all.value.galleries) : [])
const withdrawn = computed(() => bad.value ? withdrawnEntries(bad.value.galleries) : [])

async function load(uid: number, force = false): Promise<void> {
  if (loading.value) return
  if (!force && loadedUid === uid && all.value) return
  loading.value = true
  error.value = null
  try {
    // badtags 頁比 60 天還往回，要另外讀 badtags=1 那一頁
    const [allPage, badPage] = await Promise.all([fetchTagList(uid, false), fetchTagList(uid, true)])
    all.value = allPage
    bad.value = badPage
    loadedUid = uid
  } catch (e) {
    error.value = e instanceof TagListFetchError
      ? { kind: e.kind, message: e.message }
      : { kind: 'network', message: String(e) }
  } finally {
    loading.value = false
  }
}

export function useTagStats() {
  return { all, bad, loading, error, load, redVotes, withdrawn }
}
