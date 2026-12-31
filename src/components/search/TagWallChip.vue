<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'
import TagChip from '@/components/TagChip.vue'
import TagIcon from '@/components/TagIcon.vue'
import { TERM_STATE_CLASS } from '@/components/search/SearchTermRows.vue'
import { useMyTagsColors } from '@/composables/useMyTagsColors'
import type { TagColors } from '@/services/mytags/mytagsColors'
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
}>()

const tagChipStyle = useMyTagsColors()
// 選中時底色讓給狀態色，My Tags 的顏色留在框線與右上角
const quickStyle = computed<CSSProperties | undefined>(() => {
  if (!props.colors) return undefined
  const style = tagChipStyle(props.colors)
  const line = { '--line-color': style.borderColor }
  return props.state === TagState.Off ? { ...style, ...line } : line
})
</script>

<template>
  <TagChip
    v-if="look === 'gallery'"
    class="eqt-tag-wall__chip"
    :full="entry.fullTag" :display="name" :icon-url="entry.iconUrl" :colors="colors"
    :selection="selectionOf(PICK_OF_STATE[state])" :tabindex="-1"
  />
  <button
    v-else type="button" tabindex="-1"
    class="eqt-search-panel__button eqt-tag-wall__chip"
    :class="[state !== TagState.Off && TERM_STATE_CLASS[state], { 'eqt-tag-wall__chip--colored': colors }]"
    :style="quickStyle"
  ><TagIcon v-if="entry.iconUrl" :url="entry.iconUrl" /><span class="eqt-search-panel__button-label">{{ name }}</span></button>
</template>
