<script setup lang="ts">
import { computed } from 'vue'
import { CircleX, TagPlus, ThumbsDown, ThumbsUp } from '@lucide/vue'
import TagIcon from '@/components/TagIcon.vue'
import { locale, t } from '@/composables/useI18n'
import { useTagLabel } from '@/composables/useTagLabel'
import type { RedVote } from '@/services/tagStats/tagList'

const props = defineProps<{ vote: RedVote }>()

const { label } = useTagLabel()
const timeFormat = computed(() => new Intl.DateTimeFormat(locale.value, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }))
// 跟紀錄格子那行同一套圖示：發起、贊成、反對。分值對同一個人幾乎是常數，只留在滑過的提示裡
const kind = computed(() => props.vote.started
  ? { icon: TagPlus, labelKey: 'tagStats.started' }
  : props.vote.score > 0
    ? { icon: ThumbsUp, labelKey: 'tagStats.upvote' }
    : { icon: ThumbsDown, labelKey: 'tagStats.downvote' })
// 畫面上是照標籤語言翻好的名稱；提示最前面留原文，跟網站對照時不用自己翻回去
const title = computed(() => {
  const score = props.vote.score > 0 ? `+${props.vote.score}` : String(props.vote.score)
  return [props.vote.tag, `${t(kind.value.labelKey)} ${score}`, props.vote.at && timeFormat.value.format(props.vote.at)].filter(Boolean).join(' · ')
})
</script>

<template>
  <span class="eqt-red-vote" :class="{ 'eqt-red-vote--started': vote.started }" :title="title">
    <CircleX :size="12" />
    <component :is="kind.icon" :size="12" />
    <TagIcon :url="label(vote.tag).iconUrl" />
    {{ label(vote.tag).text }}
  </span>
</template>

<style lang="scss">
.eqt-red-vote {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0 6px;
  border: var(--eqt-border-width-thin) solid var(--eqt-danger-text);
  border-radius: var(--eqt-radius-sm);
  color: var(--eqt-danger-text);
  font-size: var(--eqt-fs-sm);

  &--started {
    font-style: italic;
  }
}
</style>
