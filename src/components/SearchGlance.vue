<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ExternalLink, Maximize, X } from '@lucide/vue'
import { GLANCE_CLOSE_MESSAGE, GLANCE_FRAME_NAME } from '@/utils/glanceFrame'
import { t } from '@/composables/useI18n'

const props = defineProps<{ src: string }>()
const emit = defineEmits<{ close: [] }>()

const frameEl = ref<HTMLIFrameElement | null>(null)

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
}

function onMessage(event: MessageEvent): void {
  if (event.origin !== location.origin || event.source !== frameEl.value?.contentWindow) return
  if (event.data === GLANCE_CLOSE_MESSAGE) emit('close')
}

// 左鍵與中鍵開完新分頁就收掉預覽；晚一拍，連結先被瀏覽器拿去導航，元素才拆掉。
// 右鍵選單開的分頁抓不到時機，預覽留著
function closeAfterOpen(event: MouseEvent): void {
  if (event.type === 'auxclick' && event.button !== 1) return
  setTimeout(() => emit('close'))
}

// 框裡翻過頁或點進圖庫的話，兩顆開啟按鈕都打開框裡現在那一頁。框還沒載完時是 about:blank、
// 框被導到別的網域時讀不到網址，這兩種都退回一開始的搜尋網址
function frameHref(): string {
  try {
    const current = frameEl.value?.contentWindow?.location.href
    if (current?.startsWith('http')) return current
  } catch { /* 跨網域，沿用一開始的網址 */ }
  return props.src
}

// 只能重新導航，框裡的頁面搬不出來
function openHere(): void {
  location.href = frameHref()
}

// 新分頁那顆是連結（中鍵、右鍵選單都能用）：游標移上去、focus、按下時各重讀一次框裡的網址，
// 瀏覽器拿去開的永遠是當下那一頁
const newTabHref = ref(props.src)
function refreshNewTabHref(): void {
  newTabHref.value = frameHref()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('message', onMessage)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('message', onMessage)
})
</script>

<template>
  <Teleport to="#eqt-app">
    <div class="eqt-glance__backdrop" @click="emit('close')" />
    <section class="eqt-glance">
      <iframe ref="frameEl" :name="GLANCE_FRAME_NAME" :src="src" class="eqt-glance__frame" />
    </section>
    <nav class="eqt-glance__actions">
      <button type="button" class="eqt-glance__action" :title="t('gallery.glanceClose')" @click="emit('close')">
        <X :size="14" />
      </button>
      <button type="button" class="eqt-glance__action" :title="t('gallery.glanceOpenHere')" @click="openHere">
        <Maximize :size="14" />
      </button>
      <a
        class="eqt-glance__action"
        :href="newTabHref"
        target="_blank"
        rel="noopener"
        :title="t('gallery.glanceOpenNewTab')"
        @mouseenter="refreshNewTabHref"
        @focus="refreshNewTabHref"
        @mousedown="refreshNewTabHref"
        @click="closeAfterOpen"
        @auxclick="closeAfterOpen"
      >
        <ExternalLink :size="14" />
      </a>
    </nav>
  </Teleport>
</template>

<style lang="scss">
@use '../styles/buttons' as *;

// 列表 dock 也是 overlay 層、而且 teleport 到 body，排在 #eqt-app 後面；同一層會被它壓住，
// 從 dock 打開的預覽得高一層
.eqt-glance__backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--eqt-z-popover);
  background: var(--eqt-overlay);
}

$glance-width: 90vw;

// 上下貼齊視窗，只剩左右兩側露出遮罩。四角照樣收圓，角落會透出一點遮罩
.eqt-glance {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 50%;
  z-index: var(--eqt-z-popover);
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  width: $glance-width;
  border: var(--eqt-border-width) solid var(--eqt-border);
  border-radius: var(--eqt-radius-lg);
  background: var(--eqt-bg);
  box-shadow: var(--eqt-shadow);
  overflow: hidden;
}

// 關閉與跳出浮在右側那條遮罩的頂端，不佔 iframe 的高度。
// 按鈕約 30px 寬，置中在右側空白裡；視窗窄到空白不夠時至少貼邊留 4px
.eqt-glance__actions {
  position: fixed;
  top: 8px;
  right: max(4px, calc((100vw - #{$glance-width}) / 4 - 15px));
  z-index: var(--eqt-z-popover);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

// 按鈕浮在遮罩上：btn-toned 在淺色主題的 hover 是半透明的，會讓遮罩的暗色透上來，
// 這裡改用不透明的 hover 底色
.eqt-glance__action {
  @include btn-toned;
  padding: 6px;

  &:hover:not(:disabled) {
    background: var(--eqt-bg-btn-hover);
  }
}

.eqt-glance__frame {
  flex: 1;
  width: 100%;
  min-height: 0;
  border: 0;
}
</style>
