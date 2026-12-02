<script setup lang="ts">
import { computed, ref } from 'vue'
import { CalendarArrowDown, CalendarDays, Check, ChevronDown, LayoutGrid, TagPlus, ThumbsDown, ThumbsUp } from '@lucide/vue'
import AnchoredPopover from '@/components/AnchoredPopover.vue'
import { t } from '@/composables/useI18n'
import { groupByDay, SORT_KEYS, sortKey, type SortKey } from './historyViewState'

// 原生 select 的 option 放不進圖示，所以排序做成按鈕＋浮出清單；圖示跟格子底下那行同一套
const SORT_OPTIONS: Record<SortKey, { labelKey: string, icon: typeof TagPlus }> = {
  date: { labelKey: 'tagStats.sortDate', icon: CalendarArrowDown },
  started: { labelKey: 'tagStats.sortStarted', icon: TagPlus },
  up: { labelKey: 'tagStats.sortUp', icon: ThumbsUp },
  down: { labelKey: 'tagStats.sortDown', icon: ThumbsDown },
}
const current = computed(() => SORT_OPTIONS[sortKey.value])

const open = ref(false)
const trigger = ref<HTMLElement | null>(null)
function pick(key: SortKey): void {
  sortKey.value = key
  open.value = false
  trigger.value?.focus()
}
// Esc 只關清單；modal 自己在 window 上聽 Esc 關整個視窗，這裡要先攔下來
function closeMenu(event: KeyboardEvent): void {
  if (!open.value) return
  event.stopPropagation()
  open.value = false
  trigger.value?.focus()
}
</script>

<template>
  <span class="eqt-history-controls">
    <!-- 一顆鈕來回切：圖示和提示都寫現在是哪一種 -->
    <button
      type="button"
      class="eqt-history-controls__group"
      :title="t(groupByDay ? 'tagStats.groupByDay' : 'tagStats.flat')"
      :aria-label="t('tagStats.groupByDay')"
      :aria-pressed="groupByDay"
      @click="groupByDay = !groupByDay"
    >
      <component :is="groupByDay ? CalendarDays : LayoutGrid" :size="14" />
    </button>

    <button
      ref="trigger"
      type="button"
      class="eqt-history-controls__sort"
      :class="`eqt-history-controls__sort--${sortKey}`"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-label="t('tagStats.sortLabel')"
      @click="open = !open"
      @keydown.esc="closeMenu"
    >
      <component :is="current.icon" :size="14" class="eqt-history-controls__icon" />
      <span>{{ t(current.labelKey) }}</span>
      <ChevronDown :size="14" />
    </button>
    <AnchoredPopover v-model:open="open" :anchor="trigger" placement="bottom-end">
      <ul class="eqt-history-sort-menu" role="listbox" :aria-label="t('tagStats.sortLabel')" @keydown.esc="closeMenu">
        <li v-for="key in SORT_KEYS" :key="key" role="option" :aria-selected="sortKey === key">
          <button type="button" class="eqt-history-sort-menu__item" :class="`eqt-history-sort-menu__item--${key}`" @click="pick(key)">
            <component :is="SORT_OPTIONS[key].icon" :size="14" class="eqt-history-controls__icon" />
            <span class="eqt-history-sort-menu__label">{{ t(SORT_OPTIONS[key].labelKey) }}</span>
            <Check v-if="sortKey === key" :size="14" />
          </button>
        </li>
      </ul>
    </AnchoredPopover>
  </span>
</template>

<style lang="scss">
@use '../../../styles/buttons' as *;

.eqt-history-controls {
  display: inline-flex;
  align-items: stretch;
  gap: 6px;
}

.eqt-history-controls__group {
  @include btn-toned;
  padding: 3px 6px;
}

.eqt-history-controls__sort {
  @include btn-toned;
  gap: 4px;
  padding: 0 6px;
  font-size: var(--eqt-fs-sm);
}

// 跟格子底下那行同色：發起、贊成綠，反對紅
.eqt-history-controls__sort--started .eqt-history-controls__icon,
.eqt-history-controls__sort--up .eqt-history-controls__icon,
.eqt-history-sort-menu__item--started .eqt-history-controls__icon,
.eqt-history-sort-menu__item--up .eqt-history-controls__icon {
  color: var(--eqt-green);
}

.eqt-history-controls__sort--down .eqt-history-controls__icon,
.eqt-history-sort-menu__item--down .eqt-history-controls__icon {
  color: var(--eqt-danger-text);
}

// 浮在 body 上，拿不到 #eqt-app 的 box-sizing 重設，要自己補
.eqt-history-sort-menu {
  box-sizing: border-box;
  min-width: 140px;
  margin: 0;
  padding: 4px;
  border: var(--eqt-border-width) solid var(--eqt-border);
  border-radius: var(--eqt-radius-md);
  background: var(--eqt-bg-btn);
  box-shadow: var(--eqt-shadow-popover);
  color: var(--eqt-text);
  font-size: var(--eqt-fs-sm);
  list-style: none;
}

.eqt-history-sort-menu__item {
  display: flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  width: 100%;
  padding: 4px 8px;
  border: none;
  border-radius: var(--eqt-radius-sm);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:hover {
    background: var(--eqt-bg-btn-hover);
  }
}

.eqt-history-sort-menu__label {
  flex: 1;
  white-space: nowrap;
}
</style>
