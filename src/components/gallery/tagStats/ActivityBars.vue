<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChartColumn } from '@lucide/vue'
import { t } from '@/composables/useI18n'
import { dailyActivity, type TagListPage } from '@/services/tagStats/tagList'
import VoteCounts from './VoteCounts.vue'

const props = defineProps<{ all: TagListPage, days: number }>()

const activity = computed(() => dailyActivity(props.all.galleries, { days: props.days, now: new Date(), offsetMinutes: -new Date().getTimezoneOffset() }))
const dayMax = computed(() => Math.max(1, ...activity.value.map(d => d.started + d.up + d.down)))
// 標題旁那行是這 60 格加起來，跟長條同一段期間
const totals = computed(() => activity.value.reduce(
  (sum, d) => ({ started: sum.started + d.started, up: sum.up + d.up, down: sum.down + d.down }),
  { started: 0, up: 0, down: 0 },
))
// 長條把贊成反對併成「投票」，跟網站準確度表同一個口徑；滑到哪一天，底下那列再拆開寫，有標紅才寫。
// 那列位置固定，滑過一根根長條比對時眼睛不用跟著游標跑。記日期不記那天的物件：
// 後面的頁接上來時 activity 會重算，游標停著不動，數字也要跟著長
const hoveredDay = ref<string | null>(null)
const hovered = computed(() => activity.value.find(d => d.day === hoveredDay.value) ?? null)
const dayLabel = (day: string) => day.slice(5).replace('-', '/')
</script>

<template>
  <section class="eqt-activity-bars">
    <h3 class="eqt-activity-bars__title">
      <ChartColumn :size="14" />{{ t('tagStats.activity', { n: days }) }}
      <VoteCounts class="eqt-activity-bars__totals" :counts="totals" />
      <span class="eqt-activity-bars__legend">
        <i class="eqt-activity-bars__swatch eqt-activity-bars__swatch--started" />{{ t('tagStats.started') }}
        <i class="eqt-activity-bars__swatch eqt-activity-bars__swatch--voted" />{{ t('tagStats.voted') }}
        <i class="eqt-activity-bars__swatch eqt-activity-bars__swatch--red" />{{ t('tagStats.redVotes') }}
      </span>
    </h3>
    <div class="eqt-activity-bars__bars" @mouseleave="hoveredDay = null">
      <div
        v-for="d in activity"
        :key="d.day"
        class="eqt-activity-bars__bar"
        @mouseenter="hoveredDay = d.day"
      >
        <span class="eqt-activity-bars__voted" :style="{ height: `${((d.up + d.down) / dayMax) * 100}%` }" />
        <span class="eqt-activity-bars__started" :style="{ height: `${(d.started / dayMax) * 100}%` }" />
      </div>
    </div>
    <div class="eqt-activity-bars__axis">
      <span class="eqt-activity-bars__marks">
        <span v-for="d in activity" :key="d.day" class="eqt-activity-bars__mark">
          <i v-if="d.bad" class="eqt-activity-bars__red" @mouseenter="hoveredDay = d.day" @mouseleave="hoveredDay = null" />
        </span>
      </span>
      <span>{{ activity[0] ? dayLabel(activity[0].day) : '' }}</span>
      <span>{{ activity.at(-1) ? dayLabel(activity.at(-1)!.day) : '' }}</span>
    </div>
    <div class="eqt-activity-bars__readout">
      <template v-if="hovered">
        <b>{{ dayLabel(hovered.day) }}</b>
        <VoteCounts :counts="hovered" />
        <span v-if="hovered.bad" class="eqt-activity-bars__readout-red"><i class="eqt-activity-bars__red" />{{ t('tagStats.redVotes') }} <b>{{ hovered.bad }}</b></span>
      </template>
    </div>
  </section>
</template>

<style lang="scss">
// 一律對中線：圖示沒有基線，跟字級不同的文字一起對基線的話會高低錯開
.eqt-activity-bars__title {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 0 0 6px;
  font-size: var(--eqt-fs-md);
}

.eqt-activity-bars__totals {
  font-size: var(--eqt-fs-sm);
  font-weight: normal;
}

.eqt-activity-bars__legend {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  color: var(--eqt-text-hint);
  font-size: var(--eqt-fs-xs);
  font-weight: normal;
}

.eqt-activity-bars__swatch {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-left: 6px;
  border-radius: var(--eqt-radius-sm);

  &--started { background: var(--eqt-status-include); }
  &--voted { background: var(--eqt-border); }
  &--red { background: var(--eqt-danger); }
}

.eqt-activity-bars__bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 90px;
}

// 長條由下往上疊：投票在底、發起在上
.eqt-activity-bars__bar {
  display: flex;
  flex: 1;
  flex-direction: column-reverse;
  height: 100%;
  min-width: 0;
  border-radius: var(--eqt-radius-sm) var(--eqt-radius-sm) 0 0;

  &:hover {
    background: var(--eqt-bg-hover);
  }
}

.eqt-activity-bars__voted { background: var(--eqt-border); }
.eqt-activity-bars__started { background: var(--eqt-status-include); }

.eqt-activity-bars__axis {
  position: relative;
  display: flex;
  justify-content: space-between;
  color: var(--eqt-text-hint);
  font-size: var(--eqt-fs-xs);
}

// 紅點那層的格子跟長條同寬同間距，紅點才會落在當天那根長條的正下方
.eqt-activity-bars__marks {
  position: absolute;
  inset: 0;
  display: flex;
  gap: 2px;
  pointer-events: none;
}

.eqt-activity-bars__mark {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-width: 0;
}

.eqt-activity-bars__red {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--eqt-danger);
  pointer-events: auto;
}

// 沒滑到任何一天時這列空著，高度先撐好，滑進滑出面板才不會一跳一跳
.eqt-activity-bars__readout {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 20px;
  margin-top: 4px;
  font-size: var(--eqt-fs-sm);
}

.eqt-activity-bars__readout-red {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--eqt-danger-text);

  b { color: var(--eqt-text); }
}
</style>
