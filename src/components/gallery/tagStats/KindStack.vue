<script setup lang="ts">
// 發起、投票疊成一條：每段寬度照票數，票數不少於 labelMin 的段把票數寫進段裡；太窄的段只留 tooltip
defineProps<{ parts: { key: 'started' | 'voted', count: number | null }[], labelMin: number }>()
</script>

<template>
  <span class="eqt-kind-stack">
    <template v-for="p in parts" :key="p.key">
      <i
        v-if="p.count"
        class="eqt-kind-stack__part"
        :class="`eqt-kind-stack__part--${p.key}`"
        :style="{ flexGrow: p.count }"
        :title="String(p.count)"
      >{{ p.count >= labelMin ? p.count : '' }}</i>
    </template>
  </span>
</template>

<style lang="scss">
.eqt-kind-stack {
  display: flex;
  gap: 2px;
  overflow: hidden;
  height: 100%;
  border-radius: var(--eqt-radius-sm);
}

.eqt-kind-stack__part {
  display: flex;
  align-items: center;
  flex-basis: 0;
  min-width: 2px;
  padding-left: 4px;
  overflow: hidden;
  color: var(--eqt-text);
  font-size: var(--eqt-fs-xs);
  font-style: normal;
  font-weight: 500;
  white-space: nowrap;

  // 跟 60 天長條同一套顏色，顏色只分種類：發起綠、投票灰
  &--started { background: var(--eqt-status-include); }
  &--voted { background: var(--eqt-border); }
}
</style>
