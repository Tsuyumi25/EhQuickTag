<script setup lang="ts">
import { computed, ref, type Ref } from 'vue'
import { Palette } from '@lucide/vue'
import { t } from '@/composables/useI18n'
import TagChip from '@/components/TagChip.vue'
import { tagColors } from '@/services/mytags/mytagsColors'
import { findEntryByNsTag, tagDbVersion } from '@/services/tags/tagDb'
import { useDisplayConfig } from '@/composables/useDisplayConfig'
import {
  taggingEnhancerEnabled, myTagsEnhancerEnabled,
  galleryMyTagsColorsEnabled, galleryMyTagsScoresEnabled, galleryMyTagsMarksEnabled,
  myTagsGalleryColorsEnabled, myTagsGalleryScoresEnabled, myTagsGalleryMarksEnabled,
  listingTagsEnabled, listingMyTagsColorsEnabled, listingMyTagsScoresEnabled, listingMyTagsMarksEnabled,
} from '@/services/store'

type Scene = 'listing' | 'gallery' | 'mytags'
type Effect = 'colors' | 'scores' | 'marks'

const SCENES: Scene[] = ['listing', 'gallery', 'mytags']
const EFFECTS: Effect[] = ['colors', 'scores', 'marks']
const SCENE_LABEL_KEY: Record<Scene, string> = {
  listing: 'settings.tabListing', gallery: 'settings.tabGallery', mytags: 'settings.tabMyTags',
}
const EFFECT_LABEL_KEY: Record<Effect, string> = {
  colors: 'settings.appearanceColors', scores: 'settings.appearanceScores', marks: 'settings.appearanceMarks',
}

// enabled 是各場景分頁裡的總開關；關掉時這裡整列變灰
const scopes: Record<Scene, Record<'enabled' | Effect, Ref<boolean>>> = {
  listing: { enabled: listingTagsEnabled, colors: listingMyTagsColorsEnabled, scores: listingMyTagsScoresEnabled, marks: listingMyTagsMarksEnabled },
  gallery: { enabled: taggingEnhancerEnabled, colors: galleryMyTagsColorsEnabled, scores: galleryMyTagsScoresEnabled, marks: galleryMyTagsMarksEnabled },
  mytags: { enabled: myTagsEnhancerEnabled, colors: myTagsGalleryColorsEnabled, scores: myTagsGalleryScoresEnabled, marks: myTagsGalleryMarksEnabled },
}

// 三個場景共用一份預覽，跟著游標所在的那列
const focusScene = ref<Scene>('listing')

// 範例用真的標籤，名稱跟著標籤語言走；只挑中性 namespace，日韓快照裡也查得到譯名的
const samples = [
  { tag: 'parody:original', weight: 10, hidden: false, watch: true },
  { tag: 'other:full color', weight: -10, hidden: false, watch: false },
  { tag: 'language:translated', weight: 0, hidden: true, watch: false },
].map(sample => ({ ...sample, colors: tagColors({ color: '', setColor: '', ...sample }) }))

const { translatedName } = useDisplayConfig()
const sampleNames = computed(() => {
  void tagDbVersion.value
  return samples.map(({ tag }) => {
    const colon = tag.indexOf(':')
    return translatedName(findEntryByNsTag(tag.slice(0, colon), tag.slice(colon + 1))) ?? tag.slice(colon + 1)
  })
})
</script>

<template>
  <section class="eqt-settings__section">
    <h4 class="eqt-settings__subtitle"><Palette :size="14" /> {{ t('settings.tagAppearance') }}</h4>
    <div class="eqt-tag-appearance__lines">
      <div
        v-for="scene in SCENES"
        :key="scene"
        class="eqt-tag-appearance__line"
        :class="{
          'eqt-tag-appearance__line--focus': focusScene === scene,
          'eqt-tag-appearance__line--off': !scopes[scene].enabled.value,
        }"
        @mouseenter="focusScene = scene"
      >
        <span>{{ t(SCENE_LABEL_KEY[scene]) }}</span>
        <div class="eqt-tag-appearance__toggles">
          <label v-for="effect in EFFECTS" :key="effect" class="eqt-settings__row">
            <input
              type="checkbox"
              :checked="scopes[scene][effect].value"
              :disabled="!scopes[scene].enabled.value"
              @change="scopes[scene][effect].value = ($event.target as HTMLInputElement).checked"
            />
            <span class="eqt-settings__label">{{ t(EFFECT_LABEL_KEY[effect]) }}</span>
          </label>
        </div>
      </div>
    </div>

    <div class="eqt-tag-appearance__preview" role="group" :aria-label="t('settings.preview')">
      <TagChip
        v-for="(sample, index) in samples"
        :key="sample.tag"
        :full="sample.tag"
        :display="sampleNames[index]"
        :colors="scopes[focusScene].colors.value ? sample.colors : undefined"
        :weight="sample.weight"
        :hidden="sample.hidden"
        :watch="sample.watch"
        :show-score="scopes[focusScene].scores.value"
        :show-marks="scopes[focusScene].marks.value"
      />
    </div>
  </section>
</template>

<style lang="scss">
.eqt-tag-appearance {
  &__lines {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    row-gap: 2px;
    font-size: 13px;
  }

  // subgrid 讓整列是一個實體元素：焦點底色、關閉時的灰都套在整列上，欄寬仍跨列對齊
  &__line {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    column-gap: 16px;
    min-height: var(--eqt-ctrl-h);
    padding: 0 6px;
    border-radius: var(--eqt-radius-sm);

    &--focus {
      background: var(--eqt-bg-hover);
    }

    &--off {
      color: var(--eqt-text-hint);
    }
  }

  &__toggles {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 16px;
  }

  &__preview {
    display: flex;
    flex-wrap: wrap;
    margin-top: 4px;
    // chip 自己帶 5px 的下邊距，底部不再另加
    padding: 4px 4px 0;
    border: var(--eqt-border-width) solid var(--eqt-border);
    border-radius: var(--eqt-radius-sm);
    font-size: var(--eqt-fs-md);
  }
}
</style>
