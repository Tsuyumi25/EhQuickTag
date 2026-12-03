<script setup lang="ts">
// 概覽分三塊：網站的準確度（全部、近 12 個月）、每個月的準確度、最近 60 天的長條；最後那塊只有那 60 天有逐日資料
import { computed, ref } from 'vue'
import { CalendarDays, TagPlus, Vote } from '@lucide/vue'
import { locale, t } from '@/composables/useI18n'
import { monthLabel, type AccuracyCell, type TagListPage } from '@/services/tagStats/tagList'
import { estimatedErrors } from '@/services/tagStats/metrics'
import ActivityBars from './ActivityBars.vue'
import KindStack from './KindStack.vue'

const props = defineProps<{ all: TagListPage, days: number }>()

// 發起、投票照網站準確度表的兩列；圖示跟紀錄格子那行的發起同一個，投票是贊成反對合起來
const KINDS = [
  { key: 'started', labelKey: 'tagStats.started', icon: TagPlus },
  { key: 'voted', labelKey: 'tagStats.voted', icon: Vote },
] as const
const cellsOf = (key: 'started' | 'voted') => key === 'started' ? props.all.started : props.all.voted

const EMPTY: AccuracyCell = { rate: null, count: null }
const kindsAt = (index: (cells: AccuracyCell[]) => AccuracyCell | undefined) => KINDS.map((k) => {
  const cell = index(cellsOf(k.key)) ?? EMPTY
  return { ...k, cell, count: cell.count }
})

// 準確度表每一列的最後兩格是 Year、Total；一次看一段，用分頁切
const PERIODS = [
  { key: 'total', labelKey: 'tagStats.total', at: -1 },
  { key: 'year', labelKey: 'tagStats.year', at: -2 },
] as const
const period = ref<typeof PERIODS[number]['key']>('total')
const parts = computed(() => kindsAt(cells => cells.at(PERIODS.find(p => p.key === period.value)!.at)))

// 每個月一列，照網站的順序由舊到新往下排。長條長度是那個月的總票數，各月共用一把尺
const monthMax = computed(() => Math.max(1, ...props.all.months.map((_, i) => (props.all.started[i]?.count ?? 0) + (props.all.voted[i]?.count ?? 0))))
const monthRows = computed(() => props.all.months.map((name, i) => {
  const kinds = kindsAt(cells => cells[i])
  const total = kinds.reduce((sum, k) => sum + (k.count ?? 0), 0)
  return { name: monthLabel(name, locale.value), kinds, total, width: (total / monthMax.value) * 100 }
}))
// 段寬不到整條的 5% 就塞不下三位數，票數改放 tooltip
const inBarMin = computed(() => monthMax.value * 0.05)

// 少於 100 票時網站只給票數、不算百分比，那格就空著
const rateText = (cell: AccuracyCell) => cell.rate !== null ? `${cell.rate}%` : ''
</script>

<template>
  <div class="eqt-stats-review">
    <section class="eqt-stats-review__panel">
      <div class="eqt-stats-review__period-tabs" role="group">
        <button
          v-for="p in PERIODS"
          :key="p.key"
          type="button"
          class="eqt-stats-review__period-tab"
          :class="{ 'eqt-stats-review__period-tab--on': period === p.key }"
          :aria-pressed="period === p.key"
          @click="period = p.key"
        >
          {{ t(p.labelKey) }}
        </button>
      </div>

      <span class="eqt-stats-review__stack"><KindStack :parts="parts" :label-min="0" /></span>
      <div class="eqt-stats-review__ends">
        <span v-for="p in parts" :key="p.key" class="eqt-stats-review__ends-item">
          <span class="eqt-stats-review__row-label" :class="`eqt-stats-review__kind--${p.key}`"><component :is="p.icon" :size="13" />{{ t(p.labelKey) }}</span>
          <b v-if="p.cell.rate !== null" class="eqt-stats-review__big">{{ rateText(p.cell) }}</b>
          <small v-if="estimatedErrors(p.cell) !== null" class="eqt-stats-review__errors">{{ t('tagStats.approxErrors', { n: estimatedErrors(p.cell)! }) }}</small>
        </span>
      </div>
    </section>

    <section class="eqt-stats-review__panel">
      <div class="eqt-stats-review__months">
        <h3 class="eqt-stats-review__month-title"><CalendarDays :size="14" />{{ t('tagStats.monthly') }}</h3>
        <span v-for="k in KINDS" :key="k.key" class="eqt-stats-review__month-head" :class="`eqt-stats-review__kind--${k.key}`">
          <i class="eqt-stats-review__swatch" :class="`eqt-stats-review__swatch--${k.key}`" />{{ t(k.labelKey) }}
        </span>
        <template v-for="m in monthRows" :key="m.name">
          <span class="eqt-stats-review__month-name">{{ m.name }}</span>
          <span class="eqt-stats-review__month-track">
            <span v-if="m.total" class="eqt-stats-review__month-stack" :style="{ width: `${m.width}%` }">
              <KindStack :parts="m.kinds" :label-min="inBarMin" />
            </span>
          </span>
          <b v-for="k in m.kinds" :key="k.key" class="eqt-stats-review__month-rate">{{ rateText(k.cell) }}</b>
        </template>
      </div>
    </section>

    <section class="eqt-stats-review__panel">
      <ActivityBars :all="all" :days="days" />
    </section>
  </div>
</template>

<style lang="scss">
.eqt-stats-review {
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-variant-numeric: tabular-nums;
}

.eqt-stats-review__panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border: var(--eqt-border-width-thin) solid var(--eqt-border);
  border-radius: var(--eqt-radius-lg);
  background: var(--eqt-bg-btn);
}

// 跟「最近 N 天」那塊的標題同字級、同圖示大小，三塊面板的標題才是同一層
.eqt-stats-review__month-title {
  display: flex;
  grid-column: 1 / 3;
  align-items: center;
  gap: 5px;
  margin: 0;
  font-size: var(--eqt-fs-md);
}

// 跟 modal 頂端的分頁同一種手勢：文字＋底線，選中的底線壓在分隔線上
.eqt-stats-review__period-tabs {
  display: flex;
  gap: 16px;
  border-bottom: var(--eqt-border-width-thin) solid var(--eqt-divider);
}

.eqt-stats-review__period-tab {
  margin-bottom: calc(-1 * var(--eqt-border-width-thin));
  padding: 0 2px 6px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--eqt-text-hint);
  font: inherit;
  cursor: pointer;

  &:hover {
    color: var(--eqt-text);
  }

  &--on {
    border-bottom-color: var(--eqt-text);
    color: var(--eqt-text);
    font-weight: bold;
  }
}

.eqt-stats-review__row-label {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--eqt-text-hint);
  font-size: var(--eqt-fs-sm);
}

// 發起的圖示跟紀錄格子同色；投票是贊成反對合起來，不上方向色
.eqt-stats-review__kind--started svg {
  color: var(--eqt-green);
}

.eqt-stats-review__swatch {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: var(--eqt-radius-sm);

  &--started { background: var(--eqt-status-include); }
  &--voted { background: var(--eqt-border); }
}

.eqt-stats-review__big {
  font-size: calc(var(--eqt-fs-lg) * 1.5);
  font-weight: 500;
}

.eqt-stats-review__errors {
  color: var(--eqt-text-hint);
  font-size: var(--eqt-fs-sm);
}

// 上方那條比每月粗一點，段裡的票數也大一號。投票段的票數貼右緣，跟底下靠右的投票那組上下對齊
.eqt-stats-review__stack {
  display: block;
  height: 22px;
  border-radius: var(--eqt-radius-sm);
  background: var(--eqt-bg-stripe);

  .eqt-kind-stack__part {
    font-size: var(--eqt-fs-sm);
  }

  .eqt-kind-stack__part--voted {
    justify-content: flex-end;
    padding-right: 4px;
  }
}

.eqt-stats-review__ends {
  display: flex;
  justify-content: space-between;
  margin-top: -4px;
}

.eqt-stats-review__ends-item {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
}

// ── 每月：月份｜長條｜發起準確度｜投票準確度 ──
// 準確度兩欄只撐到最寬那格（通常是欄位標題），多的寬度全給長條；固定欄寬的話，靠右的數字和長條之間會空出一截
.eqt-stats-review__months {
  display: grid;
  grid-template-columns: 3em minmax(0, 1fr) max-content max-content;
  align-items: center;
  gap: 6px 12px;
}

// 準確度欄連同欄位標題一律靠右，各月數字的位數才對得齊
.eqt-stats-review__month-head {
  display: flex;
  align-items: center;
  justify-self: end;
  gap: 4px;
  color: var(--eqt-text-hint);
  font-size: var(--eqt-fs-xs);
}

.eqt-stats-review__month-rate {
  justify-self: end;
  font-size: var(--eqt-fs-sm);
  font-weight: 500;
}

.eqt-stats-review__month-name {
  color: var(--eqt-text-hint);
  font-size: var(--eqt-fs-sm);
}

.eqt-stats-review__month-track {
  height: 16px;
  border-radius: var(--eqt-radius-sm);
  background: var(--eqt-bg-stripe);
}

.eqt-stats-review__month-stack {
  display: block;
  height: 100%;
}
</style>
