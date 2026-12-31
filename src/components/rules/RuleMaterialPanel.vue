<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import DndZone from '@/dnd/DndZone.vue'
import { BrushCleaning, Shapes, UserRound, X } from '@lucide/vue'
import MyTagsOnlyToggle from '@/components/MyTagsOnlyToggle.vue'
import NamespaceFilter from '@/components/NamespaceFilter.vue'
import TagChip from '@/components/TagChip.vue'
import TagWall from '@/components/search/TagWall.vue'
import { categoryChipStyle } from './categoryChip'
import { RANGE_FIELD_ICONS } from './rangeFieldIcons'
import { RULE_CONDITIONS_GROUP } from './ruleDrag'
import { useMyTagsEntries } from '@/composables/useMyTagsEntries'
import { useMyTagsPalette } from '@/composables/useMyTagsPalette'
import { useTagLabel } from '@/composables/useTagLabel'
import { useTagSuggestions } from '@/composables/useTagSuggestions'
import { t } from '@/composables/useI18n'
import { ruleMaterials } from '@/services/appOverlays'
import { CATEGORY_LABELS, GALLERY_CATEGORIES, type GalleryCategory } from '@/services/listing/galleryCategory'
import {
  createCategoryCondition, createGroup, createRangeCondition, createTagCondition, GROUP_MODE_OPERATORS, materialKey,
  type RuleConditionItem, type GroupMode, type RangeField,
} from '@/services/listing/galleryRules'
import { sortByNamespace } from '@/services/listing/tagGroups'
import { groupForWall } from '@/services/search/tagWallLayout'
import { listingMyTagsColorsEnabled } from '@/services/store'
import { DEFAULT_NS_ORDER, getFallbackEntries, type TagEntry } from '@/services/tags/tagDb'

// 素材與找標籤是同一面牆：左欄「全部」依序排出產生器、帶回來的素材與標籤，「素材」只列前兩種，
// 其他 namespace 只列標籤。產生器與標籤拖出去是新的一份，素材拖出去就用掉
type Generator =
  | { id: RangeField; kind: 'range' }
  | { id: GroupMode; kind: 'group' }
  | { id: GalleryCategory; kind: 'category' }
const GENERATORS: { kind: Generator['kind'], items: Generator[] }[] = [
  { kind: 'group', items: [{ id: 'all', kind: 'group' }, { id: 'any', kind: 'group' }] },
  { kind: 'range', items: [{ id: 'rating', kind: 'range' }, { id: 'pages', kind: 'range' }] },
  { kind: 'category', items: GALLERY_CATEGORIES.map(id => ({ id, kind: 'category' }) as const) },
]
const RANGE_ICONS: Record<RangeField, Component> = RANGE_FIELD_ICONS

const query = ref('')
const namespace = ref<string | null>(null)
const materialsOnly = ref(false)
const panel = ref<HTMLElement | null>(null)
const namespaces = computed(() => (namespace.value ? [namespace.value] : undefined))
// 空白查詢時給熱門標籤，清單一打開就有東西可挑
const { suggestions } = useTagSuggestions({
  query: () => query.value,
  namespaces: () => namespaces.value,
  emptyFallback: () => getFallbackEntries({ namespaces: namespaces.value }),
})
const palette = useMyTagsPalette()
const { label } = useTagLabel()
const showMaterials = computed(() => materialsOnly.value || namespace.value === null)

const onlyColored = ref(false)
const coloredEntries = useMyTagsEntries(() => palette.value, () => query.value, () => namespace.value)
const shown = computed(() => {
  if (materialsOnly.value) return []
  return groupForWall(onlyColored.value ? coloredEntries.value : suggestions.value)
})

function colorsOf(entry: Pick<TagEntry, 'fullTag'>) {
  return listingMyTagsColorsEnabled.value || onlyColored.value ? palette.value?.[entry.fullTag] : undefined
}

// 素材從不同圖庫、不同時候帶回來，照帶回來的順序會東一個西一個；照 namespace 排，上傳者在標籤後面
const MATERIAL_NS_ORDER: readonly string[] = [...DEFAULT_NS_ORDER, 'uploader']

const materialRows = computed(() => {
  const rows = ruleMaterials.value.map((material) => {
    if (material.kind === 'uploader') {
      return { material, ns: 'uploader', name: material.uploader, full: `uploader:${material.uploader}`, iconUrl: undefined, colors: undefined }
    }
    // 各類的素材混在同一段，同名的標籤要帶著分類名才分得出來
    const { ns, text, iconUrl } = label.value(material.tag)
    return { material, ns, name: text, full: material.tag, iconUrl, colors: colorsOf({ fullTag: material.tag }) }
  })
  return sortByNamespace(rows, row => row.ns, MATERIAL_NS_ORDER)
})

function generatorLabel(generator: Generator): string {
  if (generator.kind === 'group') return GROUP_MODE_OPERATORS[generator.id]
  if (generator.kind === 'category') return CATEGORY_LABELS[generator.id]
  return t(`rulePage.${generator.id}`)
}

// 只列素材時打字，是要找標籤：換回「全部」，結果才看得到
function onInput() {
  materialsOnly.value = false
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && query.value) {
    // 規則頁在 window 上聽 Escape 關整頁；有字的時候先只清掉查詢
    event.stopPropagation()
    query.value = ''
  }
}

// 產生器與標籤拖出去是新的一份；素材拖出去就用掉
function conditionOfGenerator(generator: Generator): RuleConditionItem {
  if (generator.kind === 'group') return createGroup(generator.id)
  if (generator.kind === 'range') return createRangeCondition(generator.id)
  return createCategoryCondition(generator.id)
}

const tagSource = { type: RULE_CONDITIONS_GROUP, convert: (entry: TagEntry) => createTagCondition(entry.fullTag) }

type MaterialRow = (typeof materialRows.value)[number]

function consumeMaterial(row: MaterialRow): void {
  const index = ruleMaterials.value.indexOf(row.material)
  if (index >= 0) ruleMaterials.value.splice(index, 1)
}

// 從條件區拖回來的標籤，放在這塊面板的哪裡都算放回素材。面板蓋著一塊看不見的落點，
// 它的清單永遠是空的：收下的東西直接併進素材
const NO_RETURNS: RuleConditionItem[] = []

function acceptsReturn(item: object, from: HTMLElement | null): boolean {
  const { kind } = item as RuleConditionItem
  return (kind === 'tag' || kind === 'uploader') && !(from && panel.value?.contains(from))
}

function returnToMaterials(condition: RuleConditionItem): void {
  if (condition.kind !== 'tag' && condition.kind !== 'uploader') return
  const key = materialKey(condition)
  if (!ruleMaterials.value.some(material => materialKey(material) === key)) ruleMaterials.value.push(condition)
}
</script>

<template>
  <section ref="panel" class="eqt-rule-page__finder" :aria-label="t('rulePage.materials')">
    <header class="eqt-rule-page__finder-head">
      <h2><Shapes class="eqt-rule-page__icon" />{{ t('rulePage.materials') }}</h2>
      <MyTagsOnlyToggle v-model="onlyColored" :disabled="!palette" />
      <button
        type="button" class="eqt-rule-page__tool eqt-rule-page__tool--icon" :disabled="!ruleMaterials.length"
        :title="t('rulePage.clearMaterials')" :aria-label="t('rulePage.clearMaterials')"
        @click="ruleMaterials.splice(0)"
      ><BrushCleaning class="eqt-rule-page__icon" /></button>
    </header>
    <input
      v-model="query" class="eqt-rule-page__input"
      :placeholder="t('rulePage.findTag')" :aria-label="t('rulePage.findTag')"
      autocomplete="off" spellcheck="false" @input="onInput" @keydown="onKeydown"
    />
    <div class="eqt-rule-page__finder-body">
      <NamespaceFilter
        v-model="namespace" v-model:picked="materialsOnly"
        :picked-label="t('rulePage.materials')"
      />
      <TagWall
        class="eqt-rule-page__wall"
        :suggestions="shown" :selected-idx="-1" :colors-of="colorsOf" look="gallery" :drag-source="tagSource"
      >
        <template v-if="showMaterials" #leading>
          <template v-for="{ kind, items } in GENERATORS" :key="kind">
            <h3 class="eqt-rule-page__shelf-name">{{ t(`rulePage.generator.${kind}`) }}</h3>
            <DndZone
              v-slot="{ view }" class="eqt-rule-page__shelf"
              :list="() => items" :type="RULE_CONDITIONS_GROUP"
              pull="clone" :put="false" :sort="false" :convert="conditionOfGenerator"
            >
              <div
                v-for="{ id, item: generator } in view" :key="id"
                class="eqt-rule-page__generator" :class="{ 'eqt-search-panel__button': generator.kind === 'range' }"
              >
                <span
                  v-if="generator.kind === 'group'" class="eqt-rule-page__segment" :class="`eqt-rule-page__segment--${generator.id}`"
                >{{ generatorLabel(generator) }}</span>
                <span
                  v-else-if="generator.kind === 'category'" class="eqt-rule-page__category-pill" :style="categoryChipStyle(generator.id)"
                >{{ generatorLabel(generator) }}</span>
                <template v-else>
                  <component :is="RANGE_ICONS[generator.id]" class="eqt-rule-page__icon" />{{ generatorLabel(generator) }}
                </template>
              </div>
            </DndZone>
          </template>
          <h3 v-if="materialRows.length" class="eqt-rule-page__shelf-name">{{ t('rulePage.materials') }}</h3>
          <!-- 素材照含有／不含上色，跟還沒用過的標籤分得開 -->
          <DndZone
            v-slot="{ view }" class="eqt-rule-page__shelf"
            :list="() => materialRows" :item-key="(row) => String(row.material.id)" :type="RULE_CONDITIONS_GROUP"
            :put="false" :sort="false" :convert="(row) => row.material" :remove="consumeMaterial"
          >
            <TagChip
              v-for="{ id, item: row, isDndShadowItem } in view" :key="id"
              class="eqt-rule-page__chip eqt-rule-page__material" :class="{ 'eqt-rule-page__item--ghost': isDndShadowItem }"
              :full="row.full" :display="`${row.material.exclude ? '−' : ''}${row.name}`" :icon-url="row.iconUrl" :colors="row.colors"
              :selection="row.material.exclude ? 'negative' : 'positive'" :title="row.full" :show-score="false" :show-marks="false"
            >
              <template v-if="row.material.kind === 'uploader'" #lead><UserRound :aria-label="t('rulePage.uploader')" /></template>
              <template #trail>
                <button
                  type="button" class="eqt-rule-page__chip-remove"
                  :title="t('listingRules.removeCondition')" :aria-label="t('listingRules.removeCondition')"
                  @click="ruleMaterials.splice(ruleMaterials.indexOf(row.material), 1)"
                ><X /></button>
              </template>
            </TagChip>
          </DndZone>
        </template>
      </TagWall>
    </div>
    <DndZone
      v-slot="{ view }"
      :list="() => NO_RETURNS" :type="RULE_CONDITIONS_GROUP" :pull="false"
      :accepts="acceptsReturn" :insert="returnToMaterials" :morph="false"
      class="eqt-rule-page__finder-drop"
    >
      <div v-for="{ id } in view" :key="id" />
    </DndZone>
  </section>
</template>
