<script setup lang="ts">
import { Palette } from '@lucide/vue'
import { t } from '@/composables/useI18n'

defineProps<{ disabled?: boolean }>()
const on = defineModel<boolean>({ required: true })
</script>

<template>
  <button
    type="button" class="eqt-my-tags-only" :aria-pressed="on" :disabled="disabled"
    :title="t('common.onlyMyTagsColored')" :aria-label="t('common.onlyMyTagsColored')"
    @click="on = !on"
  ><Palette aria-hidden="true" /></button>
</template>

<style lang="scss">
@use '../styles/buttons' as *;

// 正方形，高度由使用的地方決定，跟同一排的輸入框齊高
.eqt-my-tags-only {
  @include btn-toned;
  flex: none;
  box-sizing: border-box;
  height: var(--eqt-row-h);
  aspect-ratio: 1;
  padding: 0;

  > svg {
    width: 14px;
    height: 14px;
  }

  &[aria-pressed="true"],
  &[aria-pressed="true"]:hover:not(:disabled) {
    // border-color 只能是單色：框線留透明，讓墊在底下的深色漸層透出來
    border-color: transparent;
    background: var(--eqt-rainbow) padding-box, var(--eqt-rainbow-border) border-box;
    color: var(--eqt-text-on-rainbow);
  }

  &[aria-pressed="true"]:hover:not(:disabled) { filter: brightness(0.94); }
}
</style>
