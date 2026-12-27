<script setup lang="ts">
import { ref } from 'vue'
import { Download, Images, ToggleLeft, Upload } from '@lucide/vue'
import { t } from '@/composables/useI18n'
import { myTagsEnhancerEnabled } from '@/services/store'
import { clearSamples, exportSamples, importSamples, SampleFileError } from '@/services/mytags/mytagsSampleStore'
import { downloadJson } from '@/utils/downloadJson'
import { askConfirm } from '@/services/confirmDialog'
import { useEqtToast } from '@/composables/useEqtToast'
import { siteLinkTarget } from '@/utils/glanceFrame'

const samplesBusy = ref(false)
const importInput = ref<HTMLInputElement | null>(null)
const toast = useEqtToast()

async function onClearSamples(): Promise<void> {
  if (samplesBusy.value) return
  samplesBusy.value = true
  try {
    if (!await askConfirm(t('settings.myTagsClearSamplesConfirm'), t('settings.myTagsClearSamples'))) return
    await clearSamples()
    toast.success(t('settings.myTagsSamplesCleared'))
  } catch {
    toast.error(t('settings.myTagsClearSamplesFailed'))
  } finally {
    samplesBusy.value = false
  }
}

async function onExportSamples(): Promise<void> {
  samplesBusy.value = true
  try {
    const now = new Date()
    downloadJson(`EhQuickTag-samples-${location.hostname}-${now.toISOString().slice(0, 10)}.json`, await exportSamples(now))
  } catch (e) {
    toast.error(t('settings.myTagsExportSamplesFailed'))
    console.error('exportSamples failed', e)
  } finally {
    samplesBusy.value = false
  }
}

async function onImportFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // 清掉選取，同一個檔案再選一次也會觸發 change
  input.value = ''
  if (!file) return
  samplesBusy.value = true
  try {
    toast.success(t('settings.myTagsSamplesImported', { n: await importSamples(await file.text()) }))
  } catch (e) {
    toast.error(t(e instanceof SampleFileError ? 'settings.myTagsImportSamplesInvalid' : 'settings.myTagsImportSamplesFailed'))
    console.error('importSamples failed', e)
  } finally {
    samplesBusy.value = false
  }
}
</script>

<template>
  <div class="eqt-settings__tab-content">
    <section class="eqt-settings__section">
      <h4 class="eqt-settings__subtitle"><ToggleLeft :size="14" /> {{ t('settings.sectionMyTagsToggles') }}</h4>
      <label class="eqt-settings__row">
        <input
          type="checkbox"
          :checked="myTagsEnhancerEnabled"
          @change="myTagsEnhancerEnabled = ($event.target as HTMLInputElement).checked"
        />
        <span class="eqt-settings__label">{{ t('settings.myTagsEnhancer') }}</span>
      </label>
      <p class="eqt-settings__hint">
        <template v-for="(part, i) in t('settings.myTagsEnhancerHint').split(/(\{mytags\})/)" :key="i">
          <a v-if="part === '{mytags}'" href="/mytags" :target="siteLinkTarget" rel="noopener noreferrer">/mytags</a>
          <template v-else>{{ part }}</template>
        </template>
      </p>
    </section>
    <section class="eqt-settings__section">
      <h4 class="eqt-settings__subtitle"><Images :size="14" /> {{ t('settings.sectionMyTagsSamples') }}</h4>
      <div class="eqt-settings__row">
        <button class="eqt-settings__data-btn" type="button" :disabled="samplesBusy" @click="onExportSamples">
          <Download :size="12" /> {{ t('settings.myTagsExportSamples') }}
        </button>
        <button class="eqt-settings__data-btn" type="button" :disabled="samplesBusy" @click="importInput?.click()">
          <Upload :size="12" /> {{ t('settings.myTagsImportSamples') }}
        </button>
        <input ref="importInput" type="file" accept=".json,application/json" hidden @change="onImportFile" />
      </div>
      <p class="eqt-settings__hint">{{ t('settings.myTagsTransferSamplesHint') }}</p>
      <button
        type="button"
        class="eqt-settings__clear-samples"
        :disabled="samplesBusy"
        @click="onClearSamples"
      >{{ t('settings.myTagsClearSamples') }}</button>
      <p class="eqt-settings__hint">{{ t('settings.myTagsClearSamplesHint') }}</p>
    </section>
  </div>
</template>

<style lang="scss">
@use '../../styles/buttons' as *;

.eqt-settings__clear-samples {
  @include btn-danger;
  align-self: flex-start;
  min-height: var(--eqt-checkbox-size);
  padding: calc(var(--eqt-checkbox-size) / 6) calc(var(--eqt-checkbox-size) / 3);
}
</style>
