<script setup lang="ts">
import { computed, ref } from 'vue'
import { Eye, LayoutPanelTop, Mouse, Palette } from '@lucide/vue'
import { useDragSelect } from '@/composables/useDragSelect'
import { useSettingsReset } from '@/composables/useSettingsReset'
import { t } from '@/composables/useI18n'
import { MOUSE_BUTTONS, assignRole, type MouseButtonName } from '@/services/mouseRoles'
import { PICK_OF_STATE, nextTagState } from '@/services/search/tagState'
import {
  getDefaultLines, mouseRoles, dragTrailEnabled,
  TAG_SHAPES, TAG_SHADOWS, TAG_PRESSES, tagShape, tagShadow, tagPress, tagBarZoom,
  buttonLineTextAlign, separatorLineTextAlign,
} from '@/services/store'
import type { Selection } from '@/services/tagPick'
import { TagState, type SeparatorLine, type TagButton } from '@/types'
import { buttonPreviewLabel } from '@/utils/buttonPreview'
import { tagStyleVariables } from '@/utils/tagStyleVariables'
import SettingsChoice from './SettingsChoice.vue'

const PRESS_IDS = TAG_PRESSES.map(p => p.id)
const PRESS_LABEL_KEYS = Object.fromEntries(TAG_PRESSES.map(p => [p.id, p.labelKey]))
const ALIGNS = ['left', 'center', 'right'] as const

const styleReset = useSettingsReset('tagShape', 'tagShadow', 'tagPress', 'tagBarZoom')
const alignReset = useSettingsReset('buttonLineTextAlign', 'separatorLineTextAlign')
const mouseReset = useSettingsReset('mouseRoles', 'dragTrailEnabled')

const alignSettings = [
  { labelKey: 'settings.buttonLineTextAlign', ref: buttonLineTextAlign, line: false },
  { labelKey: 'settings.separatorLineTextAlign', ref: separatorLineTextAlign, line: true },
]

const BUTTON_LABEL_KEYS: Record<MouseButtonName, string> = {
  left: 'settings.mouseLeft',
  middle: 'settings.mouseMiddle',
  right: 'settings.mouseRight',
}
const ROLE_IDS = ['positive', 'or', 'negative'] as const satisfies readonly Selection[]
const ROLES: Record<Selection, { labelKey: string, chip: string }> = {
  positive: { labelKey: 'settings.rolePositive', chip: 'eqt-tag-bar__btn--include' },
  or: { labelKey: 'settings.roleOr', chip: 'eqt-tag-bar__btn--or' },
  negative: { labelKey: 'settings.roleNegative', chip: 'eqt-tag-bar__btn--exclude' },
}

const STATE_CLASS: Record<TagState, string> = {
  [TagState.Off]: '',
  [TagState.Include]: 'eqt-tag-bar__btn--include',
  [TagState.Or]: 'eqt-tag-bar__btn--or',
  [TagState.Exclude]: 'eqt-tag-bar__btn--exclude',
}

// 預覽用標籤列的同一套 class。一開始都沒選，讓使用者自己從頭按；有沒有自訂顏色都要看得到
const samples = ref<{ state: TagState, color?: string }[]>(
  [undefined, undefined, undefined, undefined, '#5b8def', '#5b8def', '#c060b0', '#c060b0']
    .map(color => ({ state: TagState.Off, color })),
)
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

const previewEl = ref<HTMLElement | null>(null)
const { onAreaMouseDown } = useDragSelect({
  chipAt: (x, y) => {
    const chip = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-sample]')
    if (!chip || !previewEl.value?.contains(chip)) return null
    const id = chip.dataset.sample!
    return { id, state: PICK_OF_STATE[samples.value[Number(id)].state] }
  },
  applySelection: (id, mode) => press(Number(id), mode),
})
</script>

<template>
  <div class="eqt-settings__tab-content eqt-quick-tags-tab">
    <div class="eqt-quick-tags-tab__columns">
      <div class="eqt-quick-tags-tab__column">
        <section class="eqt-quick-tags-tab__group">
          <h4 class="eqt-settings__subtitle">
            <Palette :size="14" /> {{ t('settings.tagStyle') }}
            <button type="button" class="eqt-quick-tags-tab__reset" :disabled="styleReset.disabled.value" @click="styleReset.toggle">
              {{ t(styleReset.canUndo.value ? 'settings.undoReset' : 'settings.resetTitle') }}
            </button>
          </h4>
          <!-- 每一格就是那個外形加那個陰影，跟著目前的按壓與縮放 -->
          <div class="eqt-quick-tags-tab__looks">
            <div class="eqt-quick-tags-tab__shapes">
              <span v-for="shape in TAG_SHAPES" :key="shape.id" :class="{ 'eqt-quick-tags-tab__name--on': tagShape === shape.id }">{{ t(shape.labelKey) }}</span>
            </div>
            <div class="eqt-quick-tags-tab__shadows">
              <span v-for="shadow in TAG_SHADOWS" :key="shadow.id" :class="{ 'eqt-quick-tags-tab__name--on': tagShadow === shadow.id }">{{ t(shadow.labelKey) }}</span>
            </div>
            <div
              class="eqt-choice eqt-quick-tags-tab__grid"
              role="group"
              :aria-label="t('settings.tagStyle')"
              :style="{
                '--count': TAG_SHAPES.length,
                '--rows': TAG_SHADOWS.length,
                '--col': TAG_SHAPES.findIndex(s => s.id === tagShape),
                '--row': TAG_SHADOWS.findIndex(s => s.id === tagShadow),
              }"
            >
              <span class="eqt-choice__ring" aria-hidden="true" />
              <template v-for="shadow in TAG_SHADOWS" :key="shadow.id">
                <button
                  v-for="shape in TAG_SHAPES"
                  :key="shape.id"
                  type="button"
                  class="eqt-choice__option"
                  :aria-label="`${t(shape.labelKey)}, ${t(shadow.labelKey)}`"
                  :aria-pressed="tagShape === shape.id && tagShadow === shadow.id"
                  @click="tagShape = shape.id; tagShadow = shadow.id"
                ><span class="eqt-tag-bar__btn" :style="tagStyleVariables(shape.id, shadow.id, tagPress)">{{ t('settings.tagSample') }}</span></button>
              </template>
            </div>
          </div>
          <div class="eqt-quick-tags-tab__row">
            <span>{{ t('settings.tagPress') }}</span>
            <SettingsChoice v-slot="{ option }" v-model="tagPress" :label="t('settings.tagPress')" :options="PRESS_IDS">
              <span class="eqt-tag-bar__btn" :style="tagStyleVariables(tagShape, tagShadow, option)">{{ t(PRESS_LABEL_KEYS[option]) }}</span>
            </SettingsChoice>
          </div>
          <div class="eqt-quick-tags-tab__row">
            <span>{{ t('settings.galleryTaglistZoom') }}</span>
            <div class="eqt-quick-tags-tab__zoom">
              <span aria-hidden="true">A</span>
              <input
                v-model.number="tagBarZoom"
                class="eqt-settings__range"
                type="range"
                min="50"
                max="200"
                step="5"
                :aria-label="t('settings.galleryTaglistZoom')"
              />
              <span aria-hidden="true">A</span>
              <output>{{ tagBarZoom }}%</output>
            </div>
          </div>
        </section>

        <section class="eqt-quick-tags-tab__group">
          <h4 class="eqt-settings__subtitle">
            <LayoutPanelTop :size="14" /> {{ t('settings.sectionLineAlignment') }}
            <button type="button" class="eqt-quick-tags-tab__reset" :disabled="alignReset.disabled.value" @click="alignReset.toggle">
              {{ t(alignReset.canUndo.value ? 'settings.undoReset' : 'settings.resetTitle') }}
            </button>
          </h4>
          <div v-for="{ labelKey, ref: r, line } in alignSettings" :key="labelKey" class="eqt-quick-tags-tab__row">
            <span>{{ t(labelKey) }}</span>
            <SettingsChoice v-slot="{ option }" v-model="r.value" :label="t(labelKey)" :options="ALIGNS">
              <span class="eqt-quick-tags-tab__figure" :class="[`eqt-quick-tags-tab__figure--${option}`, { 'eqt-quick-tags-tab__figure--line': line }]" aria-hidden="true"><i /><b /><i /></span>
              {{ t(`tagbar.separatorTextAlign_${option}`) }}
            </SettingsChoice>
          </div>
        </section>
      </div>

      <div class="eqt-quick-tags-tab__column">
        <section class="eqt-quick-tags-tab__group">
          <h4 class="eqt-settings__subtitle"><Eye :size="14" /> {{ t('settings.preview') }}</h4>
          <div ref="previewEl" class="eqt-quick-tags-tab__preview" @mousedown="onAreaMouseDown" @contextmenu.prevent>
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
                :data-sample="i"
                @click="$event.detail === 0 && press(i, 'positive')"
              >{{ buttonPreviewLabel(button) }}</button>
            </div>
          </div>
        </section>

        <section class="eqt-quick-tags-tab__group">
          <h4 class="eqt-settings__subtitle">
            <Mouse :size="14" /> {{ t('settings.sectionMouseButtons') }}
            <button type="button" class="eqt-quick-tags-tab__reset" :disabled="mouseReset.disabled.value" @click="mouseReset.toggle">
              {{ t(mouseReset.canUndo.value ? 'settings.undoReset' : 'settings.resetTitle') }}
            </button>
          </h4>
          <div v-for="button in MOUSE_BUTTONS" :key="button" class="eqt-quick-tags-tab__row">
            <span>{{ t(BUTTON_LABEL_KEYS[button]) }}</span>
            <SettingsChoice
              v-slot="{ option }"
              :label="t(BUTTON_LABEL_KEYS[button])"
              :options="ROLE_IDS"
              :model-value="mouseRoles[button]"
              @update:model-value="mouseRoles = assignRole(mouseRoles, button, $event)"
            >
              <span class="eqt-tag-bar__btn" :class="ROLES[option].chip">{{ t(ROLES[option].labelKey) }}</span>
            </SettingsChoice>
          </div>
          <label class="eqt-settings__row">
            <input
              type="checkbox"
              :checked="dragTrailEnabled"
              @change="dragTrailEnabled = ($event.target as HTMLInputElement).checked"
            />
            <span class="eqt-settings__label">{{ t('settings.dragTrail') }}</span>
          </label>
        </section>
      </div>
    </div>
  </div>
</template>

<style lang="scss">
@use '../../styles/tag-chip' as *;

.eqt-quick-tags-tab {
  container-type: inline-size;

  &__columns {
    display: grid;
    grid-template-columns: 352px minmax(0, 1fr);
    gap: 24px 36px;

    @container (width < 600px) {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  &__column {
    display: grid;
    align-content: start;
    gap: 24px;
  }

  &__group {
    display: grid;
    gap: 6px;
  }

  // 沒東西可重置時留著位置，出現時標題列不會變高
  &__reset {
    margin-left: auto;
    padding: 4px 0;
    border: none;
    background: none;
    color: var(--eqt-text);
    font-size: var(--eqt-fs-md);
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;

    &:hover {
      text-decoration-thickness: 2px;
    }

    &:disabled {
      visibility: hidden;
    }
  }

  &__looks,
  &__row {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr);
    gap: 4px 8px;
    align-items: center;
    line-height: 1.3;
  }

  &__looks {
    margin-bottom: 6px;
    font-size: var(--eqt-fs-md);
  }

  &__shapes {
    grid-column: 2;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    text-align: center;
  }

  &__shadows {
    display: grid;
    grid-auto-rows: 1fr;
    align-items: center;
    align-self: stretch;
  }

  &__shapes,
  &__shadows {
    // --eqt-text-hint 在淺色底上太淡，這幾個名稱是要拿來讀的
    color: color-mix(in srgb, var(--eqt-text) 70%, var(--eqt-bg));
  }

  &__name--on {
    color: var(--eqt-text);
  }

  // 200% 的標籤加上陰影剛好放得下，縮放時格子不變高
  &__grid .eqt-choice__option {
    height: 66px;
  }

  // 選項本身就是一顆標籤：九格跟著縮放，其他的固定大小；浮起與下沉跟著整格的滑鼠
  .eqt-choice .eqt-tag-bar__btn {
    pointer-events: none;
    text-decoration: none;
  }

  &__row .eqt-choice .eqt-tag-bar__btn {
    --eqt-tag-scale: 1;
    --eqt-tag-h: var(--eqt-row-h);
    --eqt-tag-border: var(--eqt-border-width);
  }

  .eqt-choice__option:hover .eqt-tag-bar__btn {
    @include tag-lifted;
  }

  .eqt-choice__option:active .eqt-tag-bar__btn {
    @include tag-sunk;
  }

  &__zoom {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto 3em;
    align-items: center;
    gap: 10px;
    height: 36px;

    > span:first-child {
      font-size: 11px;
    }

    > span {
      font-size: 19px;
      line-height: 1;
    }

    .eqt-settings__range {
      width: 100%;
    }

    > output {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
  }

  // 對齊的小圖：普通行是兩顆標籤，分隔線是一段字與它兩側的線
  &__figure {
    display: flex;
    align-items: center;
    gap: 2px;
    width: 44px;
    height: 7px;

    > * {
      width: 9px;
      height: 6px;
      border-radius: 1.5px;
      background: currentColor;
    }

    &:not(&--line) > :last-child {
      display: none;
    }

    &--center {
      justify-content: center;
    }

    &--right {
      justify-content: flex-end;
    }

    &--line > i {
      flex: 1;
      height: 2px;
    }

    &--line#{&}--left > :first-child,
    &--line#{&}--right > :last-child {
      display: none;
    }
  }

  // 高度照 200% 訂死、標籤置中：縮放往上下兩邊長，底下的滑鼠按鍵不會被推走
  &__preview {
    box-sizing: border-box;
    display: grid;
    align-content: safe center;
    gap: calc(4px * var(--eqt-tag-scale));
    height: 266px;
    padding: 8px 16px;
    border: var(--eqt-settings-line);
    border-radius: 6px;
    overflow: hidden auto;
    user-select: none;
  }
}
</style>
