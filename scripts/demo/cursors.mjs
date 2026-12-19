// 把系統的 xcursor 主題轉成錄影 overlay 用的 PNG data URL。
// 用法：pnpm demo:cursors [主題目錄]；預設是 config.mjs 的 CURSOR_THEME
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { CURSOR_THEME, CURSORS_FILE } from './config.mjs'

// CSS cursor 值 → xcursor 檔名
const SHAPES = {
  default: 'left_ptr',
  pointer: 'pointer',
  grabbing: 'grabbing',
  grab: 'grab',
  text: 'xterm',
  move: 'move',
  'not-allowed': 'not-allowed',
}
// 錄影時是 2 倍 DPR、游標以 24 CSS px 顯示，取 48px 那一層才是一比一
const NOMINAL_SIZE = 48

function readXcursor(buf, want) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  if (buf.toString('latin1', 0, 4) !== 'Xcur') throw new Error('not an xcursor file')
  const images = []
  for (let i = 0; i < view.getUint32(12, true); i++) {
    const at = 16 + i * 12
    if (view.getUint32(at, true) !== 0xfffd0002) continue
    const pos = view.getUint32(at + 8, true)
    images.push({
      size: view.getUint32(at + 4, true),
      width: view.getUint32(pos + 16, true),
      height: view.getUint32(pos + 20, true),
      xhot: view.getUint32(pos + 24, true),
      yhot: view.getUint32(pos + 28, true),
      pixels: pos + 36,
    })
  }
  const sizes = [...new Set(images.map((image) => image.size))].sort((a, b) => a - b)
  const size = sizes.find((s) => s >= want) ?? sizes.at(-1)
  const image = images.find((i) => i.size === size)
  // xcursor 存的是 premultiplied ARGB，PNG 要的是一般的 RGBA
  const rgba = Buffer.alloc(image.width * image.height * 4)
  for (let p = 0; p < image.width * image.height; p++) {
    const argb = view.getUint32(image.pixels + p * 4, true)
    const alpha = argb >>> 24
    const unmultiply = (v) => (alpha ? Math.min(255, Math.round((v * 255) / alpha)) : 0)
    rgba[p * 4] = unmultiply((argb >>> 16) & 255)
    rgba[p * 4 + 1] = unmultiply((argb >>> 8) & 255)
    rgba[p * 4 + 2] = unmultiply(argb & 255)
    rgba[p * 4 + 3] = alpha
  }
  return { ...image, rgba }
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(bytes) {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function encodePng(width, height, rgba) {
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 'latin1')
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const theme = process.argv[2] ?? CURSOR_THEME
const cursors = {}
for (const [css, file] of Object.entries(SHAPES)) {
  const image = readXcursor(readFileSync(join(theme, 'cursors', file)), NOMINAL_SIZE)
  cursors[css] = {
    url: `data:image/png;base64,${encodePng(image.width, image.height, image.rgba).toString('base64')}`,
    width: image.width,
    height: image.height,
    xhot: image.xhot,
    yhot: image.yhot,
  }
}
mkdirSync(dirname(CURSORS_FILE), { recursive: true })
writeFileSync(CURSORS_FILE, JSON.stringify(cursors))
console.log(`${Object.keys(cursors).length} cursors from ${theme} → ${CURSORS_FILE}`)
