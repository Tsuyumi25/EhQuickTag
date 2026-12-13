<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import { useEventListener } from '@vueuse/core'
import { CircleCheck, CircleX, Info, TriangleAlert } from '@lucide/vue'
import { TOAST_ROOT_ID } from '@/composables/useEqtToast'
import { dismissToast, toasts, type ToastKind } from '@/services/toast'

const ICONS: Record<ToastKind, Component> = {
  success: CircleCheck,
  error: CircleX,
  warning: TriangleAlert,
  info: Info,
}

const windowBlurred = ref(!document.hasFocus())
useEventListener(window, 'blur', () => { windowBlurred.value = true })
useEventListener(window, 'focus', () => { windowBlurred.value = false })

const newestFirst = computed(() => [...toasts.value].reverse())
</script>

<template>
  <Teleport :to="`#${TOAST_ROOT_ID}`">
    <div class="eqt-toaster" :class="{ 'eqt-toaster--paused': windowBlurred }" role="status" aria-live="polite">
      <!-- mousedown 取消預設：點通知不把焦點從彈窗的輸入框搶走 -->
      <div
        v-for="toast in newestFirst"
        :key="toast.id"
        class="eqt-toaster__item"
        :class="`eqt-toaster__item--${toast.kind}`"
        @mousedown.prevent
        @click="dismissToast(toast.id)"
      >
        <div class="eqt-toaster__title">EhQuickTag</div>
        <div class="eqt-toaster__body">
          <component :is="ICONS[toast.kind]" :size="16" class="eqt-toaster__icon" />
          <span class="eqt-toaster__message">{{ toast.message }}</span>
        </div>
        <div class="eqt-toaster__timer" @animationend="dismissToast(toast.id)" />
      </div>
    </div>
  </Teleport>
</template>
