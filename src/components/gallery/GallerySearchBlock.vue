<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Eye, Search } from '@lucide/vue'
import { t } from '@/composables/useI18n'
import { searchBlockShape, type Box } from '@/services/gallery/searchBlockShape'

const props = defineProps<{
  href: string | null
  positive: number
  or: number
  negative: number
  glance: boolean
}>()

const emit = defineEmits<{
  open: [event: MouseEvent]
  glance: []
}>()

const root = ref<HTMLElement | null>(null)
const size = ref({ width: 0, height: 0, radius: 0 })
let observer: ResizeObserver | null = null

onMounted(() => {
  const el = root.value!
  const radius = parseFloat(getComputedStyle(el).getPropertyValue('--eqt-radius-sm')) || 0
  const measure = (width: number, height: number) => { size.value = { width, height, radius } }
  const rect = el.getBoundingClientRect()
  measure(rect.width, rect.height)
  observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width, entry.contentRect.height))
  observer.observe(el)
})
onBeforeUnmount(() => observer?.disconnect())

const shape = computed(() => searchBlockShape({ ...size.value, glance: props.glance }))

const counts = computed(() => [
  { kind: 'positive', text: `+${props.positive}`, n: props.positive },
  { kind: 'or', text: `~${props.or}`, n: props.or },
  { kind: 'negative', text: `-${props.negative}`, n: props.negative },
].filter(c => c.n > 0))

const boxStyle = (b: Box) => ({ left: `${b.x}px`, top: `${b.y}px`, width: `${b.width}px`, height: `${b.height}px` })
const clip = (d: string) => ({ clipPath: `path('${d}')` })
</script>

<template>
  <div ref="root" class="eqt-gallery-actions__search">
    <template v-if="shape">
      <component
        :is="href ? 'a' : 'button'"
        class="eqt-gallery-actions__shape eqt-gallery-actions__shape--search"
        :style="clip(shape.search)"
        v-bind="href ? { href, target: '_blank', rel: 'noopener' } : { type: 'button', disabled: true }"
        @click="emit('open', $event)"
        @auxclick="emit('open', $event)"
      >
        <svg class="eqt-gallery-actions__shape-bg" aria-hidden="true"><path :d="shape.search" /></svg>
        <span class="eqt-gallery-actions__shape-content eqt-gallery-actions__search-label" :style="boxStyle(shape.label)">
          <Search :size="24" />
          <span>{{ t('tagbar.search') }}</span>
        </span>
        <span class="eqt-gallery-actions__shape-content eqt-gallery-actions__search-counts" :style="boxStyle(shape.counts)">
          <span
            v-for="c in counts"
            :key="c.kind"
            class="eqt-gallery-actions__badge"
            :class="`eqt-gallery-actions__badge--${c.kind}`"
          >{{ c.text }}</span>
        </span>
      </component>
      <button
        v-if="shape.glance && shape.glanceContent"
        type="button"
        class="eqt-gallery-actions__shape eqt-gallery-actions__shape--glance"
        :style="clip(shape.glance)"
        :title="t('gallery.glanceHint')"
        :disabled="!href"
        @click="emit('glance')"
      >
        <svg class="eqt-gallery-actions__shape-bg" aria-hidden="true"><path :d="shape.glance" /></svg>
        <span class="eqt-gallery-actions__shape-content" :style="boxStyle(shape.glanceContent)">
          <Eye :size="14" />
          <span>{{ t('gallery.glance') }}</span>
        </span>
      </button>
    </template>
  </div>
</template>
