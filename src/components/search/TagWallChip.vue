<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'
import { Ban, Eye } from '@lucide/vue'
import TagChip from '@/components/TagChip.vue'
import TagIcon from '@/components/TagIcon.vue'
import { TERM_STATE_CLASS } from '@/components/search/SearchTermRows.vue'
import { useMyTagsColors } from '@/composables/useMyTagsColors'
import { chipBadges } from '@/services/mytags/chipBadges'
import type { TagColors } from '@/services/mytags/mytagsColors'
import type { TagFacts } from '@/services/mytags/mytagsScore'
import { PICK_OF_STATE } from '@/services/search/tagState'
import { selectionOf } from '@/services/tagPick'
import type { TagEntry } from '@/services/tags/tagDb'
import { TagState } from '@/types'

const props = defineProps<{
  entry: TagEntry
  name: string
  look: 'quick' | 'gallery'
  state: TagState
  colors?: TagColors
  facts?: TagFacts
}>()

const tagChipStyle = useMyTagsColors()
// 選中時底色讓給狀態色，My Tags 的顏色留在框線與右上角
const quickStyle = computed<CSSProperties | undefined>(() => {
  if (!props.colors) return undefined
  const style = tagChipStyle(props.colors)
  const line = { '--line-color': style.borderColor }
  return props.state === TagState.Off ? { ...style, ...line } : line
})
const badges = computed(() => props.facts && chipBadges({ ...props.facts, showScore: true, showMarks: true }))
</script>

<template>
  <TagChip
    v-if="look === 'gallery'"
    class="eqt-tag-wall__chip"
    :full="entry.fullTag" :display="name" :icon-url="entry.iconUrl" :colors="colors"
    :weight="facts?.weight" :hidden="facts?.hidden" :watch="facts?.watch"
    :selection="selectionOf(PICK_OF_STATE[state])" :tabindex="-1"
  />
  <button
    v-else type="button" tabindex="-1"
    class="eqt-search-panel__button eqt-tag-wall__chip"
    :class="[state !== TagState.Off && TERM_STATE_CLASS[state], { 'eqt-tag-wall__chip--colored': colors }]"
    :style="quickStyle"
  >
    <TagIcon v-if="entry.iconUrl" :url="entry.iconUrl" /><span class="eqt-search-panel__button-label">{{ name }}</span>
    <Eye v-if="badges?.watch" class="eqt-tag-wall__badge" />
    <Ban v-if="badges?.hidden" class="eqt-tag-wall__badge" />
    <span v-else-if="badges?.score" class="eqt-search-panel__button-label eqt-tag-wall__badge">{{ badges.score }}</span>
  </button>
</template>
