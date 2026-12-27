<script setup lang="ts">
import { computed, ref } from 'vue'
import { Eye, LayoutPanelTop, Palette } from '@lucide/vue'
import { t } from '@/composables/useI18n'
import { nextTagState } from '@/services/search/tagState'
import {
  getDefaultLines, mouseRoles,
  TAG_SHAPES, TAG_SHADOWS, TAG_PRESSES, tagShape, tagShadow, tagPress, tagBarZoom,
  buttonLineTextAlign, separatorLineTextAlign,
} from '@/services/store'
import type { Selection } from '@/services/tagPick'
import { TagState, type SeparatorLine, type TagButton } from '@/types'
import { buttonPreviewLabel } from '@/utils/buttonPreview'

const styleSettings = [
  { labelKey: 'settings.tagShape', ref: tagShape, options: TAG_SHAPES },
  { labelKey: 'settings.tagShadow', ref: tagShadow, options: TAG_SHADOWS },
  { labelKey: 'settings.tagPress', ref: tagPress, options: TAG_PRESSES },
]

const alignSettings = [
  { labelKey: 'settings.buttonLineTextAlign', ref: buttonLineTextAlign },
  { labelKey: 'settings.separatorLineTextAlign', ref: separatorLineTextAlign },
]

const STATE_CLASS: Record<TagState, string> = {
  [TagState.Off]: '',
  [TagState.Include]: 'eqt-tag-bar__btn--include',
  [TagState.Or]: 'eqt-tag-bar__btn--or',
  [TagState.Exclude]: 'eqt-tag-bar__btn--exclude',
}

// 預覽用標籤列的同一套 class，四種狀態、有沒有自訂顏色都擺出來
const samples = ref<{ state: TagState, color?: string }[]>([
  { state: TagState.Off },
  { state: TagState.Include },
  { state: TagState.Or },
  { state: TagState.Exclude },
  { state: TagState.Off, color: '#5b8def' },
  { state: TagState.Include, color: '#5b8def' },
  { state: TagState.Or, color: '#c060b0' },
  { state: TagState.Exclude, color: '#c060b0' },
])
// 綁多個標籤或本身就是排除的按鈕，能切的狀態比較少，不拿來當範例
const previewLines = computed(() => {
  const defaults = getDefaultLines()
  return {
    separator: defaults.find((line): line is SeparatorLine => line.kind === 'separator')!,
    buttons: defaults.flatMap(line => line.kind === 'buttons' ? line.buttons : [])
      .filter((b): b is TagButton => b.kind === 'tag' && b.tags.length === 1 && !b.tags[0].startsWith('-'))
      .slice(0, samples.value.length),
  }
})

function press(index: number, key: Selection): void {
  const button = previewLines.value.buttons[index]
  samples.value[index].state = nextTagState(button.tags, samples.value[index].state, key)
}
</script>

<template>
  <div class="eqt-settings__tab-content">
    <section class="eqt-settings__section">
      <h4 class="eqt-settings__subtitle"><Palette :size="14" /> {{ t('settings.tagStyle') }}</h4>
      <div class="eqt-settings__field-grid">
        <template v-for="{ labelKey, ref: r, options } in styleSettings" :key="labelKey">
          <span>{{ t(labelKey) }}</span>
          <div class="eqt-settings__locale-row" role="group" :aria-label="t(labelKey)">
            <button
              v-for="option in options"
              :key="option.id"
              type="button"
              class="eqt-settings__locale-btn"
              :class="{ 'eqt-settings__locale-btn--active': r.value === option.id }"
              :aria-pressed="r.value === option.id"
              @click="r.value = option.id"
            >{{ t(option.labelKey) }}</button>
          </div>
        </template>
        <span>{{ t('settings.galleryTaglistZoom') }}</span>
        <div class="eqt-settings__field-row">
          <input
            v-model.number="tagBarZoom"
            class="eqt-settings__range"
            type="range"
            min="50"
            max="200"
            step="5"
            :aria-label="t('settings.galleryTaglistZoom')"
          />
          <span class="eqt-settings__label">{{ tagBarZoom }}%</span>
        </div>
      </div>
    </section>

    <section class="eqt-settings__section">
      <h4 class="eqt-settings__subtitle"><LayoutPanelTop :size="14" /> {{ t('settings.sectionLineAlignment') }}</h4>
      <div class="eqt-settings__field-grid">
        <template v-for="{ labelKey, ref: r } in alignSettings" :key="labelKey">
          <span>{{ t(labelKey) }}</span>
          <div class="eqt-settings__locale-row" role="group" :aria-label="t(labelKey)">
            <button
              v-for="align in (['left', 'center', 'right'] as const)"
              :key="align"
              type="button"
              class="eqt-settings__locale-btn"
              :class="{ 'eqt-settings__locale-btn--active': r.value === align }"
              :aria-pressed="r.value === align"
              @click="r.value = align"
            >{{ t(`tagbar.separatorTextAlign_${align}`) }}</button>
          </div>
        </template>
      </div>
    </section>

    <!-- 放最後：縮放會改變它的高度，底下有東西的話滑桿會跟著跑 -->
    <section class="eqt-settings__section">
      <h4 class="eqt-settings__subtitle"><Eye :size="14" /> {{ t('settings.preview') }}</h4>
      <div class="eqt-style-preview">
        <div
          class="eqt-tag-bar__line eqt-tag-bar__line--separator eqt-tag-bar__line--separator-pos-middle"
          :class="`eqt-tag-bar__line--separator-align-${separatorLineTextAlign}`"
        ><span class="eqt-tag-bar__separator-label">{{ previewLines.separator.label }}</span></div>
        <div class="eqt-tag-bar__line" :class="`eqt-tag-bar__line--buttons-align-${buttonLineTextAlign}`">
          <button
            v-for="(button, i) in previewLines.buttons"
            :key="i"
            type="button"
            class="eqt-tag-bar__btn"
            :class="[STATE_CLASS[samples[i].state], { 'eqt-tag-bar__btn--colored': samples[i].color }]"
            :style="samples[i].color ? { '--line-color': samples[i].color } : undefined"
            @click="press(i, $event.detail === 0 ? 'positive' : mouseRoles.left)"
            @contextmenu.prevent="press(i, mouseRoles.right)"
            @mousedown.middle.prevent
            @auxclick.middle="press(i, mouseRoles.middle)"
          >{{ buttonPreviewLabel(button) }}</button>
        </div>
      </div>
    </section>
  </div>
</template>

<style lang="scss">
.eqt-style-preview {
  display: grid;
  gap: calc(4px * var(--eqt-tag-scale));
  padding: 8px;
  border: var(--eqt-border-width) solid var(--eqt-border);
  border-radius: var(--eqt-radius-sm);
}
</style>
