<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useScrollLock } from '@vueuse/core'
import { ExternalLink, RotateCw, Settings, X } from '@lucide/vue'
import { t } from '@/composables/useI18n'
import { useTagStats } from '@/composables/useTagStats'
import { tagListUrl } from '@/services/tagStats/fetchTagList'
import { glanceSrc, openSettings } from '@/services/appOverlays'
import StatsReviewView from './tagStats/StatsReviewView.vue'
import StatsHistoryView from './tagStats/StatsHistoryView.vue'
import HistoryViewControls from './tagStats/HistoryViewControls.vue'

const props = defineProps<{ uid: number | null }>()
const emit = defineEmits<{ close: [] }>()

const DAYS = 60
const { all, bad, loading, error, load, redVotes } = useTagStats()

function reload(force = false): void {
  if (props.uid !== null) void load(props.uid, force)
}

type Tab = 'overview' | 'history' | 'red'
const tab = ref<Tab>('overview')
const tabs = computed(() => [
  { key: 'overview' as const, labelKey: 'tagStats.tabOverview', badge: 0 },
  { key: 'history' as const, labelKey: 'tagStats.tabHistory', badge: 0 },
  { key: 'red' as const, labelKey: 'tagStats.redVotes', badge: redVotes.value.length },
])

// 預覽框疊在上面時，Esc 留給它關自己那層；設定視窗這類已經拿 Esc 關掉自己的，也不跟著關
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && !event.defaultPrevented && !glanceSrc.value) emit('close')
}
onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  reload()
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
// 跟其他 popup 一樣鎖住背景頁，modal 外的滾輪不會捲到 EH 頁面
useScrollLock(document.body, true)
</script>

<template>
  <Teleport to="#eqt-app">
    <div class="eqt-tag-stats__backdrop" @click="emit('close')" />
    <section class="eqt-tag-stats" role="dialog" :aria-label="t('gallery.statsTitle')">
      <header class="eqt-tag-stats__header">
        <h2 class="eqt-tag-stats__title">{{ t('gallery.statsTitle') }}</h2>
        <span class="eqt-tag-stats__header-actions">
          <button type="button" class="eqt-tag-stats__icon-btn eqt-tag-stats__icon-btn--labeled" :title="t('settings.title')" @click="openSettings('gallery')">
            <Settings :size="14" />
            <span>{{ t('settings.title') }}</span>
          </button>
          <a v-if="uid !== null" class="eqt-tag-stats__icon-btn" :href="tagListUrl(uid)" target="_blank" rel="noopener" :title="t('tagStats.openOnSite')">
            <ExternalLink :size="14" />
          </a>
          <button type="button" class="eqt-tag-stats__icon-btn" :title="t('tagStats.refresh')" :disabled="loading || uid === null" @click="reload(true)">
            <RotateCw :size="14" />
          </button>
          <button type="button" class="eqt-tag-stats__icon-btn" :title="t('tagStats.close')" @click="emit('close')">
            <X :size="14" />
          </button>
        </span>
      </header>
      <nav class="eqt-tag-stats__tabs">
        <button
          v-for="item in tabs"
          :key="item.key"
          type="button"
          class="eqt-tag-stats__tab"
          :class="{ 'eqt-tag-stats__tab--active': tab === item.key }"
          @click="tab = item.key"
        >
          {{ t(item.labelKey) }}<b v-if="item.badge" class="eqt-tag-stats__tab-badge">{{ item.badge }}</b>
        </button>
        <HistoryViewControls v-if="tab !== 'overview'" />
      </nav>

      <div class="eqt-tag-stats__body">
        <div class="eqt-tag-stats__main">
          <!-- 沒登入時頁面上沒有 apiuid，連要讀誰的 taglist 都不知道，直接講要先登入 -->
          <p v-if="uid === null" class="eqt-tag-stats__status eqt-tag-stats__status--error">{{ t('tagStats.needLogin') }}</p>
          <p v-else-if="loading && !all" class="eqt-tag-stats__status">{{ t('tagStats.loading') }}</p>
          <p v-else-if="error" class="eqt-tag-stats__status eqt-tag-stats__status--error">
            {{ error.kind === 'login' ? t('tagStats.needLogin') : t('tagStats.loadFailed', { reason: error.message }) }}
          </p>

          <StatsReviewView v-if="all && tab === 'overview'" :all="all" :days="DAYS" />
          <StatsHistoryView v-if="all && tab === 'history'" :all="all" :bad="bad" />
          <StatsHistoryView v-if="all && tab === 'red'" :all="all" :bad="bad" red />
        </div>
      </div>
    </section>
  </Teleport>
</template>

<style lang="scss">
@use '../../styles/buttons' as *;

// 用 panel 那層（比設定視窗的 overlay 低一階）：從標題列打開的設定視窗、預覽框才蓋得上來
.eqt-tag-stats__backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--eqt-z-panel);
  background: var(--eqt-overlay);
}

.eqt-tag-stats {
  position: fixed;
  z-index: var(--eqt-z-panel);
  display: flex;
  flex-direction: column;
  border: var(--eqt-border-width) solid var(--eqt-border);
  background: var(--eqt-bg);
  color: var(--eqt-text);
  box-shadow: var(--eqt-shadow);
  font-size: var(--eqt-fs-md);
  overflow: hidden;
  // EH 頁面把整頁置中，掛在 #eqt-app 底下也會繼承到
  text-align: left;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  // 寬度跟設定視窗同一組：紀錄頁的縮圖格一列能多放幾張，概覽的長條也拉得開
  width: clamp(44rem, 94vw, 88rem);
  // 跟設定視窗一樣固定高度：切分頁時框不會跟著內容伸縮跳動，內容超出就在 body 裡捲
  height: 86vh;
  border-radius: var(--eqt-radius-lg);
}

// 標題和右邊的按鈕組對中線：對基線的話，按鈕組會比標題文字低半截
.eqt-tag-stats__header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: var(--eqt-border-width-thin) solid var(--eqt-divider);
}

.eqt-tag-stats__title {
  margin: 0;
  font-size: var(--eqt-fs-lg);
}

.eqt-tag-stats__header-actions {
  display: flex;
  gap: 4px;
  margin-left: auto;
}

.eqt-tag-stats__icon-btn {
  @include btn-toned;
  padding: 4px;

  // 帶字的那顆：字的行高壓到 1，按鈕高度才跟只有圖示的幾顆一樣，由圖示撐開
  &--labeled {
    padding: 4px 8px 4px 6px;

    span {
      line-height: 1;
    }
  }
}

// 捲動跟 padding 分在兩個元素上，同設定視窗的 __panel / __panel-inner：
// 兩者擠在同一個 flex 捲動容器上時，捲到底 padding-bottom 會被內容蓋掉，內容貼著框邊
.eqt-tag-stats__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.eqt-tag-stats__main {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  padding: 12px;
}

.eqt-tag-stats__status {
  margin: 0;
  color: var(--eqt-text-hint);

  &--error {
    color: var(--eqt-danger-text);
  }
}

.eqt-tag-stats__tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 0;
  background: none;
  color: var(--eqt-text-hint);
  font: inherit;
  cursor: pointer;

  &:hover {
    color: var(--eqt-text);
  }

  &--active {
    color: var(--eqt-text);
    font-weight: bold;
  }
}

.eqt-tag-stats__tab-badge {
  padding: 0 6px;
  border-radius: 999px;
  background: var(--eqt-danger);
  color: var(--eqt-text-on-color);
  font-size: var(--eqt-fs-xs);
}

.eqt-tag-stats__tabs {
  display: flex;
  gap: 4px;
  padding: 0 12px;
  border-bottom: var(--eqt-border-width-thin) solid var(--eqt-divider);

  .eqt-tag-stats__tab {
    margin-bottom: calc(-1 * var(--eqt-border-width-thin));
    padding: 8px 10px;
    border-bottom: 2px solid transparent;
  }

  .eqt-tag-stats__tab--active {
    border-bottom-color: var(--eqt-text);
  }

  .eqt-history-controls {
    align-self: center;
    margin-left: auto;
  }
}

// dev 模式的「數據」入口：新增模組左邊多一欄跨兩列，跟新增｜導入、My Tags 接成同一組。
// 多掛一層 .eqt-gallery-actions：這份樣式跟 gallery-taglist.scss 的注入順序不固定，同權重會被原版蓋掉
.eqt-gallery-actions {
  &.eqt-gallery-actions--proto-stats {
    grid-template-columns:
      minmax(0, 0.8fr) max-content max-content minmax(0, 1fr) var(--eqt-gallery-actions-block);
    grid-template-areas:
      "search clear stats add vote"
      "search tools stats mytags vote";

    .eqt-proto-stats {
      grid-area: stats;
      // 吃掉跟新增模組之間的欄距、拿掉右框，接在新增｜導入、My Tags 的左框上
      margin-right: calc(-1 * var(--eqt-gallery-actions-gap));
      border-right: 0;
      border-radius: var(--eqt-radius-lg) 0 0 var(--eqt-radius-lg);
      flex-direction: column;
      gap: 2px;
      padding: 6px 10px;
    }

    .eqt-gallery-actions__split--add { border-top-left-radius: 0; }
    .eqt-gallery-actions__split--mytags { border-bottom-left-radius: 0; }
  }
}
</style>
