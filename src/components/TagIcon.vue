<script lang="ts">
import { reactive } from 'vue'

// 載不到的網址全頁共用一份：標籤牆捲動時標籤一直重建，各記各的會對同一個壞網址一再發請求
const broken = reactive(new Set<string>())
</script>

<script setup lang="ts">
// 圖散在二十幾個外站，一律不帶 referrer：有的會擋外連，也不必讓它們知道是從哪個站來的
defineProps<{ url?: string | null }>()
</script>

<template>
  <img v-if="url && !broken.has(url)" referrerpolicy="no-referrer" :src="url" class="eqt-tag-icon" alt="" @error="broken.add(url)" />
</template>
