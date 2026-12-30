<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import TagBar from '@/components/tagbar/TagBar.vue'
import GalleryTagList from '@/components/gallery/GalleryTagList.vue'
import MyTagsPanel from '@/components/mytags/MyTagsPanel.vue'
import ListingRules from '@/components/listing/ListingRules.vue'
import RulePage from '@/components/rules/RulePage.vue'
import { useGalleryRuleStore } from '@/composables/useGalleryRuleStore'
import SettingsPopup from '@/components/settings/SettingsPopup.vue'
import SearchPopup from '@/components/search/SearchPopup.vue'
import SearchBoxSuggest from '@/components/search/SearchBoxSuggest.vue'
import SearchScrim from '@/components/search/SearchScrim.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import MpvGalleryOverlay from '@/components/reader/MpvGalleryOverlay.vue'
import { useEhFormHost, useEhTagBarHost } from '@/composables/useEhFormHost'
import { useEhGalleryHost } from '@/composables/useEhGalleryHost'
import { useEhMyTagsHost } from '@/composables/useEhMyTagsHost'
import { usePageSearch } from '@/composables/usePageSearch'
import { showSettings, initialSettingsTab, showSearchPopup, showRules, glanceSrc } from '@/services/appOverlays'
import SearchGlance from '@/components/SearchGlance.vue'
import { taggingEnhancerEnabled, myTagsEnhancerEnabled, tagBarDisplay, searchPanelDisplay, searchBoxSuggest } from '@/services/store'
import { refreshMyTagsPalette } from '@/services/mytags/mytagsPalette'
import { useEqtToast } from '@/composables/useEqtToast'
import { t } from '@/composables/useI18n'
import { evrInstalled } from '@/utils/evr'
import { inGlanceFrame, forwardGlanceEscape, keepResultsInView } from '@/utils/glanceFrame'
import { mpvGalleryUrl } from '@/services/reader/mpvGallery'
import EqtToaster from '@/components/EqtToaster.vue'

useGalleryRuleStore()
// 標籤列與搜尋面板各自選怎麼顯示，共用同一個接管點；兩個都不顯示才讓原生搜尋列原封不動
const showsSearchArea = computed(() => tagBarDisplay.value !== 'off' || searchPanelDisplay.value !== 'off')
const tagBarHost = showsSearchArea.value ? useEhTagBarHost() : null
if (inGlanceFrame && tagBarHost) keepResultsInView(tagBarHost.anchor)
const galleryHost = taggingEnhancerEnabled.value ? useEhGalleryHost() : null
const myTagsHost = myTagsEnhancerEnabled.value ? useEhMyTagsHost() : null
const pageSearch = usePageSearch()
const toast = useEqtToast()
const formHost = useEhFormHost()
if (formHost) {
  // 瀏覽器會列出以前送出過的字，畫在網頁之上，我們的浮層蓋不過它
  const { input } = formHost
  const native = input.autocomplete
  watch(
    () => searchBoxSuggest.value || tagBarDisplay.value === 'onSearch' || searchPanelDisplay.value === 'onSearch',
    (on) => { input.autocomplete = on ? 'off' : native },
    { immediate: true },
  )
}
const mpvGallery = mpvGalleryUrl(location)

onMounted(() => {
  // 等標籤列掛好才登記：它的浮層要先拿到 Esc，收掉自己之後預覽框才不會一起關
  if (inGlanceFrame) forwardGlanceEscape()
  if (location.pathname !== '/mytags' || myTagsHost) return
  void refreshMyTagsPalette().catch(() => toast.error(t('gallery.myTagsColorsFailed')))
})
</script>

<template>
  <ListingRules v-if="evrInstalled" />
  <RulePage v-if="showRules" @close="showRules = false" />

  <Teleport v-if="tagBarHost && showsSearchArea" :to="tagBarHost.anchor">
    <TagBar />
  </Teleport>

  <Teleport v-if="galleryHost" :to="galleryHost.anchor">
    <GalleryTagList />
  </Teleport>

  <Teleport v-if="myTagsHost" :to="myTagsHost.anchor">
    <MyTagsPanel />
  </Teleport>

  <SettingsPopup
    v-if="showSettings"
    :initial-tab="initialSettingsTab"
    @close="showSettings = false"
  />

  <SearchPopup
    v-if="showSearchPopup"
    @search="pageSearch.search"
    @close="showSearchPopup = false"
  />

  <SearchGlance v-if="glanceSrc" :src="glanceSrc" @close="glanceSrc = null" />

  <SearchBoxSuggest v-if="formHost && searchBoxSuggest" :search-area="tagBarHost?.searchArea" />
  <SearchScrim v-if="formHost" />
  <ConfirmDialog />
  <MpvGalleryOverlay v-if="mpvGallery" :gallery-url="mpvGallery" />
  <EqtToaster />
</template>
