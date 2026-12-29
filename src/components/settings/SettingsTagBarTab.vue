<script setup lang="ts">
import { LayoutPanelTop, MousePointerClick, ExternalLink } from '@lucide/vue'
import { t } from '@/composables/useI18n'
import {
  dblClickLeft, dblClickRight, dblClickLeftNewTabActive, dblClickRightNewTabActive,
  type DblClickAction,
  tagBarDisplay, searchPanelDisplay, SEARCH_AREA_DISPLAYS, searchBoxSuggest, enableHistory, followCurrentSite,
} from '@/services/store'

const dblClickOptions = [
  { labelKey: 'settings.dblClickLeft', ref: dblClickLeft, newTabRef: dblClickLeftNewTabActive },
  { labelKey: 'settings.dblClickRight', ref: dblClickRight, newTabRef: dblClickRightNewTabActive },
]

const displaySettings = [
  { labelKey: 'settings.tagBarDisplay', ref: tagBarDisplay },
  { labelKey: 'settings.searchPanelDisplay', ref: searchPanelDisplay },
]
</script>

<template>
  <div class="eqt-settings__tab-content">
    <section class="eqt-settings__section">
      <h4 class="eqt-settings__subtitle"><LayoutPanelTop :size="14" /> {{ t('settings.searchBarVisibility') }}</h4>
      <div class="eqt-settings__field-grid">
        <template v-for="{ labelKey, ref: r } in displaySettings" :key="labelKey">
          <span>{{ t(labelKey) }}</span>
          <div class="eqt-settings__locale-row" role="group" :aria-label="t(labelKey)">
            <button
              v-for="display in SEARCH_AREA_DISPLAYS"
              :key="display.id"
              type="button"
              class="eqt-settings__locale-btn"
              :class="{ 'eqt-settings__locale-btn--active': r.value === display.id }"
              :aria-pressed="r.value === display.id"
              @click="r.value = display.id"
            >{{ t(display.labelKey) }}</button>
          </div>
        </template>
      </div>
      <p class="eqt-settings__hint">{{ t('settings.displayOnSearchHint') }}</p>

      <label class="eqt-settings__row">
        <input v-model="searchBoxSuggest" type="checkbox" />
        <span class="eqt-settings__label">{{ t('settings.searchBoxSuggest') }}</span>
      </label>
      <label class="eqt-settings__row">
        <input
          type="checkbox"
          :checked="enableHistory"
          :disabled="searchPanelDisplay === 'off'"
          @change="enableHistory = ($event.target as HTMLInputElement).checked"
        />
        <span class="eqt-settings__label">{{ t('settings.enableHistory') }}</span>
      </label>
    </section>

    <section class="eqt-settings__section">
      <h4 class="eqt-settings__subtitle"><MousePointerClick :size="14" /> {{ t('settings.dblClickActions') }}</h4>
      <div
        v-for="({ labelKey, ref: r, newTabRef }) in dblClickOptions"
        :key="labelKey"
        class="eqt-settings__field-row"
      >
        <label class="eqt-settings__field-label eqt-settings__field-label--aligned">{{ t(labelKey) }}</label>
        <select
          class="eqt-settings__select"
          :value="r.value"
          @change="r.value = ($event.target as HTMLSelectElement).value as DblClickAction"
        >
          <option value="search">{{ t('settings.actionSearchCurrent') }}</option>
          <option value="searchNewTab">{{ t('settings.actionSearchNewTab') }}</option>
          <option value="glance">{{ t('settings.actionSearchGlance') }}</option>
          <option value="clearSearch">{{ t('settings.actionClear') }}</option>
          <option value="toggleEdit">{{ t('settings.actionToggleEdit') }}</option>
          <option value="openSearchPopup">{{ t('settings.actionOpenSearchPopup') }}</option>
          <option value="none">{{ t('settings.actionNone') }}</option>
        </select>
        <label v-if="r.value === 'searchNewTab'" class="eqt-settings__row">
          <input
            type="checkbox"
            :checked="newTabRef.value"
            @change="newTabRef.value = ($event.target as HTMLInputElement).checked"
          />
          <span class="eqt-settings__label">{{ t('settings.newTabActivate') }}</span>
        </label>
      </div>
    </section>

    <section class="eqt-settings__section">
      <h4 class="eqt-settings__subtitle"><ExternalLink :size="14" /> {{ t('settings.sectionUrlButton') }}</h4>
      <label class="eqt-settings__row">
        <input
          type="checkbox"
          :checked="followCurrentSite"
          @change="followCurrentSite = ($event.target as HTMLInputElement).checked"
        />
        <span class="eqt-settings__label">{{ t('settings.followCurrentSite') }}</span>
      </label>
    </section>
  </div>
</template>
