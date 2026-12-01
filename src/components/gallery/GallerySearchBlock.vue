<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Eye, Search } from '@lucide/vue'
import { t } from '@/composables/useI18n'
import { searchBlockShape, type Box } from '@/services/gallery/searchBlockShape'
import type { SelectionCounts } from '@/services/tagPick'
import { siteLinkTarget } from '@/utils/glanceFrame'

const props = defineProps<{
  href: string | null
  counts: SelectionCounts
  showGlance: boolean
}>()

const emit = defineEmits<{
  open: [event: MouseEvent]
  openGlance: []
}>()

const root = ref<HTMLElement | null>(null)
const metrics = ref({ width: 0, height: 0, radius: 0, gap: 0, labelWidth: 0 })
let observer: ResizeObserver | null = null

// 縫寬與左欄寬由 .eqt-gallery-actions 的 custom property 決定，grid 也吃同一組值
onMounted(() => {
  const el = root.value!
  const style = getComputedStyle(el)
  const px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0
  const fixed = { radius: px('--eqt-radius-sm'), gap: px('--eqt-gallery-actions-gap'), labelWidth: px('--eqt-gallery-actions-block') }
  const measure = (width: number, height: number) => { metrics.value = { width, height, ...fixed } }
  const rect = el.getBoundingClientRect()
  measure(rect.width, rect.height)
  observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width, entry.contentRect.height))
  observer.observe(el)
})
onBeforeUnmount(() => observer?.disconnect())

const shape = computed(() => searchBlockShape({ ...metrics.value, withGlance: props.showGlance }))

const badges = computed(() => [
  { kind: 'positive', text: `+${props.counts.positive}`, n: props.counts.positive },
  { kind: 'or', text: `~${props.counts.or}`, n: props.counts.or },
  { kind: 'negative', text: `-${props.counts.negative}`, n: props.counts.negative },
].filter(b => b.n > 0))

const boxStyle = (b: Box) => ({ left: `${b.x}px`, top: `${b.y}px`, width: `${b.width}px`, height: `${b.height}px` })
const clip = (d: string) => ({ clipPath: `path('${d}')` })
</script>

<template>
  <div ref="root" class="eqt-gallery-actions__search">
    <template v-if="shape">
      <component
        :is="href ? 'a' : 'button'"
        class="eqt-gallery-actions__shape eqt-gallery-actions__shape--search"
        :style="clip(shape.searchPath)"
        v-bind="href ? { href, target: siteLinkTarget, rel: 'noopener' } : { type: 'button', disabled: true }"
        @click="emit('open', $event)"
        @auxclick="emit('open', $event)"
      >
        <svg class="eqt-gallery-actions__shape-bg" aria-hidden="true"><path :d="shape.searchPath" /></svg>
        <span class="eqt-gallery-actions__shape-content eqt-gallery-actions__search-label" :style="boxStyle(shape.label)">
          <Search :size="24" />
          <span>{{ t('tagbar.search') }}</span>
        </span>
        <span class="eqt-gallery-actions__shape-content eqt-gallery-actions__search-counts" :style="boxStyle(shape.counts)">
          <span
            v-for="b in badges"
            :key="b.kind"
            class="eqt-gallery-actions__badge"
            :class="`eqt-gallery-actions__badge--${b.kind}`"
          >{{ b.text }}</span>
        </span>
      </component>
      <button
        v-if="shape.glancePath && shape.glanceContent"
        type="button"
        class="eqt-gallery-actions__shape eqt-gallery-actions__shape--glance"
        :style="clip(shape.glancePath)"
        :title="t('gallery.glanceHint')"
        :disabled="!href"
        @click="emit('openGlance')"
      >
        <svg class="eqt-gallery-actions__shape-bg" aria-hidden="true"><path :d="shape.glancePath" /></svg>
        <span class="eqt-gallery-actions__shape-content" :style="boxStyle(shape.glanceContent)">
          <Eye :size="14" />
          <span>{{ t('gallery.glance') }}</span>
        </span>
      </button>
    </template>
  </div>
</template>
