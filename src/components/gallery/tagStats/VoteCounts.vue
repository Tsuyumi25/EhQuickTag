<script setup lang="ts">
import { TagPlus, ThumbsDown, ThumbsUp } from '@lucide/vue'
import { t } from '@/composables/useI18n'
import type { VotePart } from '@/services/tagStats/metrics'

// 紀錄格子、概覽卡片都用這一行：發起／贊成／反對，圖示上色、數字一律一般文字色。標紅不從這裡講
defineProps<{ counts: Partial<Record<VotePart, number>> }>()

const ORDER: VotePart[] = ['started', 'up', 'down']
const PART = {
  started: { icon: TagPlus, labelKey: 'tagStats.started' },
  up: { icon: ThumbsUp, labelKey: 'tagStats.upvote' },
  down: { icon: ThumbsDown, labelKey: 'tagStats.downvote' },
}
</script>

<template>
  <span class="eqt-vote-counts">
    <template v-for="p in ORDER" :key="p">
      <span v-if="counts[p] !== undefined" class="eqt-vote-counts__part" :class="`eqt-vote-counts__part--${p}`" :title="t(PART[p].labelKey)">
        <component :is="PART[p].icon" :size="13" :aria-label="t(PART[p].labelKey)" />
        <b>{{ counts[p] }}</b>
      </span>
    </template>
  </span>
</template>

<style lang="scss">
.eqt-vote-counts {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px 8px;
}

// 發起、贊成是加上去的那一邊用綠，反對用紅
.eqt-vote-counts__part {
  display: inline-flex;
  align-items: center;
  gap: 3px;

  &--started,
  &--up { color: var(--eqt-green); }
  &--down { color: var(--eqt-danger-text); }

  b { color: var(--eqt-text); }
}
</style>
