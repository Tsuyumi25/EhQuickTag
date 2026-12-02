// TODO: 標籤數據 modal 還在打樣，入口只在 dev 出現；定案後連同這個檔案一起拿掉
import { ref } from 'vue'

export const prototypeEnabled = import.meta.env.DEV
export const statsOpen = ref(false)
