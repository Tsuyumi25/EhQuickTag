<script setup lang="ts">
import { computed } from 'vue'
import { Info, Tags } from '@lucide/vue'
import { t } from '@/composables/useI18n'
import SettingsTagAppearanceSection from './SettingsTagAppearanceSection.vue'
import {
  tagLanguage, type TagLanguage,
  taggingEnhancerEnabled, introPanelPrimaryLang, wikiPreludeExpanded,
  INTRO_PANEL_PRIMARY_LANGS,
} from '@/services/store'

// 日韓譯名目前只在 dev 載入（localeNames.ts），build 版不列出選了也沒效果的選項
const tagLanguageOptions = computed<{ value: TagLanguage; label: string }[]>(() => [
  { value: 'auto', label: t('settings.tagLanguageAuto') },
  { value: 'zh-Hant', label: '繁體中文' },
  { value: 'zh-Hans', label: '简体中文' },
  { value: 'en', label: 'English' },
  ...(import.meta.env.DEV ? [{ value: 'ja', label: '日本語' }, { value: 'ko', label: '한국어' }] as const : []),
])
</script>

<template>
  <div class="eqt-settings__tab-content">
    <section class="eqt-settings__section">
      <h4 class="eqt-settings__subtitle"><Tags :size="14" /> {{ t('settings.tagLanguage') }}</h4>
      <div class="eqt-settings__locale-row">
        <button
          v-for="opt in tagLanguageOptions"
          :key="opt.value"
          type="button"
          class="eqt-settings__locale-btn"
          :class="{ 'eqt-settings__locale-btn--active': tagLanguage === opt.value }"
          @click="tagLanguage = opt.value"
        >{{ opt.label }}</button>
      </div>
    </section>

    <section class="eqt-settings__section">
      <h4 class="eqt-settings__subtitle"><Info :size="14" /> {{ t('settings.sectionIntroPanel') }}</h4>
      <div class="eqt-settings__field-row">
        <label class="eqt-settings__field-label">{{ t('settings.introPanelPrimaryLang') }}</label>
        <div class="eqt-settings__locale-row">
          <button
            v-for="m in INTRO_PANEL_PRIMARY_LANGS"
            :key="m.id"
            type="button"
            class="eqt-settings__locale-btn"
            :class="{ 'eqt-settings__locale-btn--active': introPanelPrimaryLang === m.id }"
            @click="introPanelPrimaryLang = m.id"
          >{{ t(m.labelKey) }}</button>
        </div>
      </div>

      <label class="eqt-settings__row">
        <input
          type="checkbox"
          :checked="wikiPreludeExpanded"
          :disabled="!taggingEnhancerEnabled"
          @change="wikiPreludeExpanded = ($event.target as HTMLInputElement).checked"
        />
        <span class="eqt-settings__label">{{ t('settings.wikiPreludeExpanded') }}</span>
      </label>
    </section>

    <SettingsTagAppearanceSection />
  </div>
</template>
