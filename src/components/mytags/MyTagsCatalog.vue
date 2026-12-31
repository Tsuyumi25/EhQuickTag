<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { entryForTag, getFallbackEntries, tagDbVersion, type TagEntry } from '@/services/tags/tagDb'
import { useTagSuggestions } from '@/composables/useTagSuggestions'
import { t } from '@/composables/useI18n'
import { useTagWallCursor } from '@/composables/useTagWallCursor'
import { groupForWall } from '@/services/search/tagWallLayout'
import TagWall from '@/components/search/TagWall.vue'
import NamespaceFilter from '@/components/NamespaceFilter.vue'
import type { TagColors } from '@/services/mytags/mytagsColors'
import type { TagFacts } from '@/services/mytags/mytagsScore'

// 編輯單元放在 slot 裡；這裡只負責從字典和圖庫帶來的標籤裡挑一顆交給它

const props = defineProps<{
  colorsOf: (entry: TagEntry) => TagColors | undefined
  factsOf: (entry: TagEntry) => TagFacts | undefined
  /** 正在檢視的標籤；空字串是沒有 */
  viewed: string
  /** 從圖庫頁帶過來的標籤；有的話「選中」篩選一開始就打開 */
  picked: string[]
}>()

const emit = defineEmits<{
  pick: [entry: TagEntry]
}>()

const query = ref('')
const selectedNs = ref<string | null>(null)

const { dbReady, suggestions } = useTagSuggestions({
  query: () => query.value,
  namespaces: () => selectedNs.value ? [selectedNs.value] : undefined,
  emptyFallback: () => getFallbackEntries({ namespaces: selectedNs.value ? [selectedNs.value] : undefined }),
})

const pickedMode = ref(false)
watch(() => props.picked, (tags) => {
  pickedMode.value = tags.length > 0
}, { immediate: true })

// 圖庫上的標籤不一定在字典裡，也不必走字典搜尋：數量就那幾個，直接比對名稱和翻譯
const pickedEntries = computed(() => {
  // 日韓譯名晚到時只改寫 entry 欄位、bump tagDbVersion，查詢要跟著重算
  void tagDbVersion.value
  if (!dbReady.value) return []
  const q = query.value.trim().toLowerCase()
  return props.picked
    .map(entryForTag)
    .filter((entry) => !q || entry.fullTag.toLowerCase().includes(q) || entry.nameLow.includes(q) || entry.localNameLow.includes(q))
})
const candidates = computed(() => groupForWall(pickedMode.value ? pickedEntries.value : suggestions.value))

// 上下鍵只移游標，按 Enter 才換編輯對象：編輯區可能有還沒送出的草稿
const { selectedIdx, onKeydown } = useTagWallCursor({ entries: candidates, query, inspect: () => {}, pick })

function pick(entry: TagEntry): void {
  selectedIdx.value = candidates.value.indexOf(entry)
  emit('pick', entry)
}

function press(entry: TagEntry): void {
  const unloads = entry.fullTag === props.viewed
  pick(entry)
  // 游標跟選著的那顆畫同一種框，用滑鼠卸下後留著會像沒卸掉
  if (unloads) selectedIdx.value = -1
}
</script>

<template>
  <section class="eqt-tag-catalog eqt-taglist">
    <slot />

    <div class="eqt-tag-catalog__browser">
      <NamespaceFilter
        v-model="selectedNs"
        v-model:picked="pickedMode"
        :picked-count="picked.length"
      />

      <div class="eqt-tag-catalog__candidates">
        <div class="eqt-tag-catalog__search">
          <input
            v-model="query"
            class="eqt-tag-catalog__search-input"
            type="text"
            :placeholder="dbReady ? t('manage.searchPlaceholder') : t('tagConfig.loadingPlaceholder')"
            :disabled="!dbReady"
            autocomplete="off"
            spellcheck="false"
            @keydown="onKeydown"
          >
        </div>

        <TagWall
          v-if="candidates.length"
          class="eqt-tag-catalog__results"
          :suggestions="candidates"
          :selected-idx="selectedIdx"
          :colors-of="colorsOf"
          :facts-of="factsOf"
          :current="viewed"
          single
          @select="press"
        />
        <p v-else-if="dbReady" class="eqt-tag-catalog__empty">{{ t('tagConfig.noResult') }}</p>
      </div>
    </div>
  </section>
</template>

<style lang="scss">

.eqt-tag-catalog {
  display: flex;
  flex-direction: column;
  gap: calc(var(--eqt-checkbox-size) / 3);
  min-width: 0;
  min-height: 0;

  &__browser {
    display: flex;
    flex: 1 1 auto;
    gap: calc(var(--eqt-checkbox-size) / 3);
    min-width: 0;
    min-height: 0;
  }

  &__candidates {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: calc(var(--eqt-checkbox-size) / 4);
    min-width: 0;
    min-height: 0;
  }

  &__search {
    flex: 0 0 auto;
  }

  &__search-input {
    width: 100%;
    height: var(--eqt-checkbox-size);
    box-sizing: border-box;
    padding: 0 calc(var(--eqt-checkbox-size) / 3);
    border: var(--eqt-border-width) solid var(--eqt-border);
    border-radius: var(--eqt-radius-sm);
    background: var(--eqt-bg-elevated);
    color: var(--eqt-text);
    font: inherit;
    font-size: var(--eqt-fs-md);
  }

  &__results {
    flex: 1 1 auto;
    min-height: 0;
  }

  &__empty {
    margin: 0;
    padding: calc(var(--eqt-checkbox-size) / 2);
    color: var(--eqt-text-hint);
    text-align: center;
  }
}
</style>
