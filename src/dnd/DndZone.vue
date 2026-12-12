<script setup lang="ts" generic="T extends object">
import { ref } from 'vue'
import { useDndZone, type DndEntry, type DndZoneOptions } from './useDndZone'

// 只有 zone 元素本身的子元素算項目：slot 裡每個 entry 必須剛好 render 一個元素，
// 輔助線、提示文字這類東西要放在 zone 外面
const props = withDefaults(defineProps<{
  list: () => T[]
  type: string
  pull?: 'move' | 'clone' | false
  put?: boolean
  sort?: boolean
  accepts?: (item: object, from: HTMLElement | null) => boolean
  convert?: (item: T) => object
  move?: (from: number, to: number) => void
  remove?: (item: T, index: number) => void
  insert?: (item: T, index: number) => void
  disabled?: boolean
  handle?: string
  filter?: string
  morph?: boolean
  itemKey?: (item: T) => string
  tag?: string
}>(), {
  pull: 'move',
  put: true,
  sort: true,
  disabled: false,
  morph: true,
  tag: 'div',
})

defineSlots<{
  default(props: { view: DndEntry<T>[] }): unknown
}>()

const el = ref<HTMLElement | null>(null)
const options: DndZoneOptions<T> = {
  list: () => props.list(),
  type: props.type,
  pull: props.pull,
  put: props.put,
  sort: props.sort,
  accepts: props.accepts && ((item, from) => props.accepts!(item, from)),
  convert: props.convert && (item => props.convert!(item)),
  move: props.move && ((from, to) => props.move!(from, to)),
  remove: props.remove && ((item, index) => props.remove!(item, index)),
  insert: props.insert && ((item, index) => props.insert!(item, index)),
  disabled: () => props.disabled,
  handle: props.handle,
  filter: props.filter,
  morph: props.morph,
  key: props.itemKey && (item => props.itemKey!(item)),
}
const { view } = useDndZone(el, options)
</script>

<template>
  <component :is="tag" ref="el">
    <slot :view="view" />
  </component>
</template>
