<script setup lang="ts">
import DndZone from '@/dnd/DndZone.vue'
import RuleCategoryChip from './RuleCategoryChip.vue'
import RuleConditionGroup from './RuleConditionGroup.vue'
import RuleRangeChip from './RuleRangeChip.vue'
import RuleTagChip from './RuleTagChip.vue'
import RuleUploaderChip from './RuleUploaderChip.vue'
import { RULE_CONDITIONS_GROUP, RULE_ITEM_FILTER, RULE_ITEM_HANDLE, fitsGroupDepth } from './ruleDrag'
import type { RuleConditionItem } from '@/services/listing/galleryRules'

// 條件樹直接就地改：跨清單拖曳時來源與目標各自 splice，若改成往上 emit 新陣列，
// 同一個群組內「拖進子群組」會讓後到的那次 emit 拿舊 props 蓋掉先到的那次
const props = defineProps<{ conditions: RuleConditionItem[]; emptyHint: string; depth: number }>()

function remove(item: RuleConditionItem): void {
  // 找不到時 splice(-1, 1) 會刪掉最後一項
  const index = props.conditions.indexOf(item)
  if (index >= 0) props.conditions.splice(index, 1)
}
</script>

<template>
  <DndZone
    v-slot="{ view }"
    :list="() => conditions" :type="RULE_CONDITIONS_GROUP"
    :accepts="(item: object) => fitsGroupDepth(depth, item)"
    :handle="RULE_ITEM_HANDLE" :filter="RULE_ITEM_FILTER"
    class="eqt-rule-page__tray" :data-empty="emptyHint"
  >
    <template v-for="{ id, item, isDndShadowItem } in view" :key="id">
      <RuleConditionGroup
        v-if="item.kind === 'group'" class="eqt-rule-page__item" :class="{ 'eqt-rule-page__item--ghost': isDndShadowItem }"
        :group="item" :depth="depth + 1" @remove="remove(item)"
      />
      <RuleTagChip
        v-else-if="item.kind === 'tag'" class="eqt-rule-page__item" :class="{ 'eqt-rule-page__item--ghost': isDndShadowItem }"
        :condition="item" @remove="remove(item)"
      />
      <RuleCategoryChip
        v-else-if="item.kind === 'category'" class="eqt-rule-page__item" :class="{ 'eqt-rule-page__item--ghost': isDndShadowItem }"
        :condition="item" @remove="remove(item)"
      />
      <RuleUploaderChip
        v-else-if="item.kind === 'uploader'" class="eqt-rule-page__item" :class="{ 'eqt-rule-page__item--ghost': isDndShadowItem }"
        :condition="item" @remove="remove(item)"
      />
      <RuleRangeChip
        v-else class="eqt-rule-page__item" :class="{ 'eqt-rule-page__item--ghost': isDndShadowItem }"
        :condition="item" @remove="remove(item)"
      />
    </template>
  </DndZone>
</template>
