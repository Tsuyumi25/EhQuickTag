import { showToast } from '@/services/toast'

export const TOAST_ROOT_ID = 'eqt-toast'

export function useEqtToast() {
  return {
    success: (msg: string) => showToast('success', msg),
    error:   (msg: string) => showToast('error', msg),
    warning: (msg: string) => showToast('warning', msg),
    info:    (msg: string) => showToast('info', msg),
  }
}
