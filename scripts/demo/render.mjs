// 把 pnpm demo:record 錄下的 frame 組回影片，裁切後輸出 MP4、GIF 與一秒一格的拼圖（檢查用）。
// 用法：pnpm demo:render <劇本名稱>
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { OUT_DIR } from './config.mjs'

// GIF 的寬度是裁切範圍 CSS px 的幾倍。README 與 Sleazy Fork 都不給 <video> autoplay／loop，
// 會自己循環的只有 GIF；1 倍在高 DPI 螢幕上看得出糊，跟 1.6 倍並排比過後選 1.6 倍
const GIF_SCALE = 1.6
const GIF_FPS = 15
const GIF_QUALITY = 80

const name = process.argv[2]
if (!name) throw new Error('usage: pnpm demo:render <scenario>')
const dir = join(OUT_DIR, name)
const run = (cmd, args) => execFileSync(cmd, args, { cwd: dir, stdio: 'inherit' })
const ffmpeg = (args) => run('ffmpeg', ['-v', 'error', '-y', ...args])

const frameWidth = Number(execFileSync('ffprobe', [
  '-v', 'error', '-show_entries', 'stream=width', '-of', 'csv=p=0', join(dir, 'frames/00000.jpg'),
]).toString())
const crop = JSON.parse(readFileSync(join(dir, 'crop.json'), 'utf8'))
const scale = frameWidth / crop.viewportWidth
// libx264 的 yuv420p 要偶數尺寸
const even = (v) => Math.round(v / 2) * 2
const area = `crop=${even(crop.width * scale)}:${even(crop.height * scale)}:${even(crop.x * scale)}:${even(crop.y * scale)}`
const concat = ['-f', 'concat', '-safe', '0', '-i', 'frames.txt']

ffmpeg([...concat, '-vf', `fps=30,${area},format=yuv420p`,
  '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', 'demo.mp4'])

// gifski 每張各自算調色盤，同尺寸比 ffmpeg 的 palettegen 小約兩成；它只吃 PNG 序列，從原始 frame 直接縮
const gifFrames = join(dir, 'gif-frames')
rmSync(gifFrames, { recursive: true, force: true })
mkdirSync(gifFrames)
const gifWidth = even(crop.width * (crop.gifScale ?? GIF_SCALE))
ffmpeg([...concat, '-vf', `fps=${GIF_FPS},${area},scale=${gifWidth}:-1:flags=lanczos`, 'gif-frames/%05d.png'])
const pngs = readdirSync(gifFrames).sort().map((file) => join('gif-frames', file))
// gifski 沒給 --width 時會把大約超過 800×600 的動畫縮小
run('gifski', ['--quiet', '--fps', String(GIF_FPS), '--quality', String(GIF_QUALITY), '--width', String(gifWidth), '-o', 'demo.gif', ...pngs])
rmSync(gifFrames, { recursive: true })

ffmpeg(['-i', 'demo.mp4', '-vf', 'fps=1,scale=600:-1,tile=3x5', '-frames:v', '1', 'contact.png'])
console.log(`${join(dir, 'demo.mp4')}\n${join(dir, 'demo.gif')}\n${join(dir, 'contact.png')}`)
