// 開錄影專用的 Chrome。Chrome 136 起 --remote-debugging-port 對預設 profile 無效，所以一定要指定 --user-data-dir
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { CDP_PORT, PROFILE_DIR } from './config.mjs'

mkdirSync(PROFILE_DIR, { recursive: true })
const chrome = spawn(process.env.EQT_DEMO_CHROME ?? 'google-chrome-stable', [
  `--user-data-dir=${PROFILE_DIR}`,
  `--remote-debugging-port=${CDP_PORT}`,
  '--no-first-run',
  '--no-default-browser-check',
  // EQT 的 dev loader 從 e-hentai.org 載 127.0.0.1:5173 的模組，會被 Local Network Access 擋下。
  // Chrome 157 把權限拆成 loopback-network 之後，這個 profile 查到的狀態是 denied 且不會跳詢問，
  // Browser.setPermission 回成功也沒生效；這個 profile 只拿來錄影，直接關掉檢查
  '--disable-features=LocalNetworkAccessChecks',
  ...process.argv.slice(2),
], { stdio: 'inherit' })
chrome.on('exit', (code) => process.exit(code ?? 0))
