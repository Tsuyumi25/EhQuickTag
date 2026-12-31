<script setup lang="ts">
import { computed, ref } from 'vue'
import { ExternalLink } from '@lucide/vue'
import TagIcon from '@/components/TagIcon.vue'
import { useDragSelect } from '@/composables/useDragSelect'
import { t } from '@/composables/useI18n'
import { PICK_OF_STATE, buildIdentityIndex, getState, nextTagState, setTagState, tokenize } from '@/services/search/tagState'
import { buttonLineTextAlign, followCurrentSite, separatorLineTextAlign } from '@/services/store'
import { DEFAULT_SPACER_WIDTH } from '@/services/tagbar/spacerResize'
import type { Selection } from '@/services/tagPick'
import type { Line, TagButton } from '@/types'
import { resolveButtonUrl } from '@/utils/ehUrl'
import { BUTTON_STATE_CLASS, buttonIconUrl, separatorClass, separatorStyle } from '@/utils/tagLineLook'

const props = defineProps<{ lines: Line[] }>()

// 按了只改這份字串，不碰頁面上真正的搜尋。狀態由字串推出來，跟標籤列一樣：
// 同一個標籤放在兩顆按鈕上，按一顆兩顆都亮
const search = ref('')
const identityIndex = computed(() => buildIdentityIndex(tokenize(search.value)))
const stateOf = (button: TagButton) => getState(button.tags, identityIndex.value)
const urlOf = (raw: string) => resolveButtonUrl(raw, followCurrentSite.value, location.origin)

function press(button: TagButton, key: Selection): boolean {
  const before = search.value
  search.value = setTagState(before, button.tags, nextTagState(button.tags, stateOf(button), key))
  return search.value !== before
}

function tagButton(id: string): TagButton | null {
  const [li, bi] = id.split(':').map(Number)
  const line = props.lines[li]
  const button = line?.kind === 'buttons' ? line.buttons[bi] : undefined
  return button?.kind === 'tag' ? button : null
}

const rootEl = ref<HTMLElement | null>(null)
const { onAreaMouseDown, held } = useDragSelect({
  chipAt: (x, y) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-preview-btn]')
    const button = el && rootEl.value?.contains(el) ? tagButton(el.dataset.previewBtn!) : null
    return button ? { id: el!.dataset.previewBtn!, state: PICK_OF_STATE[stateOf(button)] } : null
  },
  applySelection: (id, mode) => {
    const button = tagButton(id)
    return button !== null && press(button, mode)
  },
})

// 連結照瀏覽器的行為：左鍵開分頁、右鍵有選單
const onLink = (event: MouseEvent) => (event.target as Element).closest('a') !== null
</script>

<template>
  <div ref="rootEl" class="eqt-tag-lines-preview" @mousedown="!onLink($event) && onAreaMouseDown($event)" @contextmenu="!onLink($event) && $event.preventDefault()">
    <template v-for="(line, li) in lines" :key="li">
      <div
        v-if="line.kind === 'separator'"
        class="eqt-tag-bar__line eqt-tag-bar__line--separator"
        :class="separatorClass(line, separatorLineTextAlign)"
        :style="separatorStyle(line)"
      ><span v-if="line.label" class="eqt-tag-bar__separator-label">{{ line.label }}</span></div>

      <div
        v-else
        class="eqt-tag-bar__line"
        :class="`eqt-tag-bar__line--buttons-align-${line.style?.textAlign ?? buttonLineTextAlign}`"
        :style="line.color ? { '--line-color': line.color } : undefined"
      >
        <template v-for="(b, bi) in line.buttons" :key="bi">
          <span
            v-if="b.kind === 'spacer'"
            class="eqt-tag-bar__spacer"
            :class="`eqt-tag-bar__spacer--${b.mode}`"
            :style="b.mode === 'fixed' ? { width: `calc(${b.width ?? DEFAULT_SPACER_WIDTH}px * var(--eqt-tag-scale))` } : undefined"
          />
          <!-- 開新分頁：在目前分頁打開會把設定整個關掉 -->
          <a
            v-else-if="b.kind === 'url'"
            class="eqt-tag-bar__btn eqt-tag-bar__btn--url"
            :href="urlOf(b.url)"
            target="_blank"
            rel="noopener"
            :style="b.color ? { '--line-color': b.color } : undefined"
          ><ExternalLink :size="12" /><span class="eqt-tag-bar__label">{{ b.label || b.url || t('settings.emptyTag') }}</span></a>
          <button
            v-else
            type="button"
            class="eqt-tag-bar__btn"
            :class="[BUTTON_STATE_CLASS[stateOf(b)], { 'eqt-tag-bar__btn--colored': b.color || line.color }]"
            :style="b.color ? { '--line-color': b.color } : undefined"
            :data-preview-btn="`${li}:${bi}`"
            :data-held="held.get(`${li}:${bi}`)"
            @click="$event.detail === 0 && press(b, 'positive')"
          ><TagIcon :url="buttonIconUrl(b.tags)" /><span class="eqt-tag-bar__label">{{ b.label || b.tags.join(', ') || t('settings.emptyTag') }}</span></button>
        </template>
      </div>
    </template>
  </div>
</template>

<style lang="scss">
.eqt-tag-lines-preview {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: calc(4px * var(--eqt-tag-scale));
  padding: 8px 16px;
  border: var(--eqt-settings-line);
  border-radius: var(--eqt-radius-md);
  overflow: hidden auto;
  user-select: none;
}
</style>
