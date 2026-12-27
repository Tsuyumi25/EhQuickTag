import { computed, shallowRef, watch } from 'vue'
import { DEFAULT_SETTINGS, settingRefs, type SettingKey } from '@/services/store'

/** 一組設定重置為預設。按錯了，在改動這組之前都可以再按一次拿回剛才的值 */
export function useSettingsReset(...keys: SettingKey[]) {
  const before = shallowRef<unknown[] | null>(null)
  const isDefault = computed(() => keys.every(key =>
    JSON.stringify(settingRefs[key].value) === JSON.stringify(DEFAULT_SETTINGS[key]),
  ))

  watch(isDefault, (on) => { if (!on) before.value = null })

  function apply(values: unknown[]): void {
    keys.forEach((key, i) => { settingRefs[key].value = values[i] as never })
  }

  function toggle(): void {
    if (isDefault.value && before.value) {
      apply(before.value)
    } else {
      before.value = keys.map(key => settingRefs[key].value)
      apply(keys.map(key => DEFAULT_SETTINGS[key]))
    }
  }

  return {
    toggle,
    canUndo: computed(() => isDefault.value && before.value !== null),
    disabled: computed(() => isDefault.value && before.value === null),
  }
}
