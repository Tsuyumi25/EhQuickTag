<script setup lang="ts">
import { searchPanelShowRaw, effectiveTagLanguage, type TagLanguage } from '@/services/store'
import { t } from '@/composables/useI18n'

// 按鈕寫標籤語言本身的名字，對照「原文」；兩種狀態疊在同一格，切換時寬度不跳。
// 外觀由使用的地方給 class 決定
const LANG_LABEL: Record<Exclude<TagLanguage, 'auto'>, string> = { 'zh-Hans': '中文', 'zh-Hant': '中文', ja: '日本語', ko: '한국어', en: 'English' }

function toggle(): void {
  searchPanelShowRaw.value = !searchPanelShowRaw.value
}
</script>

<template>
  <button type="button" class="eqt-tag-name-toggle" :title="t('tagbar.toggleLang')" @click="toggle">
    <span :class="{ 'eqt-tag-name-toggle__hidden': searchPanelShowRaw }">{{ LANG_LABEL[effectiveTagLanguage] }}</span>
    <span :class="{ 'eqt-tag-name-toggle__hidden': !searchPanelShowRaw }">{{ t('tagbar.rawTag') }}</span>
  </button>
</template>

<style lang="scss">
@use '../../styles/buttons' as *;

.eqt-tag-name-toggle {
  display: inline-grid;
  place-items: center;
  line-height: 1;
  white-space: nowrap;

  > span {
    @include btn-label;
    grid-area: 1 / 1;
  }
}

.eqt-tag-name-toggle__hidden {
  visibility: hidden;
}
</style>
