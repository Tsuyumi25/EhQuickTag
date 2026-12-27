<script setup lang="ts" generic="T extends string">
import { computed } from 'vue'

const props = defineProps<{
  label: string
  options: readonly T[]
}>()
const model = defineModel<T>({ required: true })

const selected = computed(() => props.options.indexOf(model.value))
</script>

<template>
  <div class="eqt-choice" role="group" :aria-label="label" :style="{ '--count': options.length, '--col': selected }">
    <span class="eqt-choice__ring" aria-hidden="true" />
    <button
      v-for="option in options"
      :key="option"
      type="button"
      class="eqt-choice__option"
      :aria-pressed="model === option"
      @click="model = option"
    ><slot :option="option" /></button>
  </div>
</template>

<style lang="scss">
@use '../../styles/buttons' as *;

.eqt-choice {
  // 外框內側與每格之間的縫
  --gap: 2px;
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--count), minmax(0, 1fr));
  @include choice-track(var(--gap));

  // 選中的框自成一層，換選項時滑過去：左右鍵對調時看得出兩邊都換了
  &__ring {
    position: absolute;
    top: var(--gap);
    left: var(--gap);
    box-sizing: border-box;
    width: calc((100% - (var(--count) + 1) * var(--gap)) / var(--count));
    height: calc((100% - (var(--rows, 1) + 1) * var(--gap)) / var(--rows, 1));
    border: var(--eqt-border-width) solid var(--eqt-text);
    border-radius: var(--eqt-radius-md);
    background: var(--eqt-bg);
    transform: translate(calc(var(--col) * (100% + var(--gap))), calc(var(--row, 0) * (100% + var(--gap))));
    transition: transform 0.18s ease-out;

    @media (prefers-reduced-motion: reduce) {
      transition: none;
    }
  }

  &__option {
    position: relative;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 2px;
    height: 32px;
    padding: 0;
    border: none;
    @include choice-option;

    &:hover:not([aria-pressed="true"]) {
      background: var(--eqt-bg-hover);
    }
  }
}
</style>
