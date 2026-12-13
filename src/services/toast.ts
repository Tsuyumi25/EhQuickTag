import { shallowRef } from 'vue'

export type ToastKind = 'success' | 'error' | 'warning' | 'info'

export interface Toast {
  id: number
  kind: ToastKind
  message: string
}

export const toasts = shallowRef<readonly Toast[]>([])
let nextId = 0

export function showToast(kind: ToastKind, message: string): void {
  toasts.value = [...toasts.value, { id: ++nextId, kind, message }]
}

export function dismissToast(id: number): void {
  toasts.value = toasts.value.filter((toast) => toast.id !== id)
}
