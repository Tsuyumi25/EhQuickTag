import { homedir } from 'node:os'
import { join } from 'node:path'

// 錄影專用的 Chrome profile：跟日常用的 Chrome 分開，裡面只裝 Tampermonkey、EVR、EQT 並登入 E-Hentai
export const PROFILE_DIR = process.env.EQT_DEMO_PROFILE ?? join(homedir(), '.local/share/eqt-demo-chrome')
export const CDP_PORT = Number(process.env.EQT_DEMO_CDP_PORT ?? 9222)
export const CDP_URL = `http://127.0.0.1:${CDP_PORT}`
export const CURSOR_THEME = process.env.EQT_DEMO_CURSOR_THEME
  ?? join('/etc/profiles/per-user', process.env.USER ?? '', 'share/icons/Bibata-Modern-Ice')
export const OUT_DIR = new URL('./out/', import.meta.url).pathname
export const CURSORS_FILE = new URL('./assets/cursors.json', import.meta.url).pathname
