// 動作列左側的搜尋塊：一個跨兩排的長方形，右上角切出預覽，搜尋是剩下的 L 形（像 ISO 的 Enter 鍵）。
// 兩片之間留跟 grid 一樣寬的縫，L 的內角是一段大圓弧。
// 外框沒辦法用 CSS border 畫出 L 形，所以這裡算出 SVG path，元件拿同一條 path 畫底色與外框，
// 也拿它當 clip-path，讓點擊範圍跟畫出來的形狀一致。

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface SearchBlockShape {
  search: string
  glance: string | null
  /** 放大鏡疊「搜尋」，放在 L 形左邊全高的那段 */
  label: Box
  /** 選取數 badge，放在 L 形下面那條、預覽的正下方 */
  counts: Box
  glanceContent: Box | null
}

export interface SearchBlockInput {
  width: number
  height: number
  radius: number
  glance: boolean
}

/** 跟 .eqt-gallery-actions 的 grid gap 同寬，切開的兩片看起來就是兩顆鍵 */
export const SEARCH_BLOCK_GAP = 5
/** 跟 clear、vote 方塊同寬：L 形左邊那段讀起來就是原本那顆方形搜尋，整塊變窄時只有預覽跟著縮 */
const LABEL_WIDTH = 64
const ARC_RATIO = 0.6

interface Vertex {
  x: number
  y: number
  /** 這個頂點到下一個頂點的邊是圓弧 */
  arc?: { r: number, sweep: 0 | 1 }
}

const fmt = (p: { x: number, y: number }): string => `${+p.x.toFixed(2)} ${+p.y.toFixed(2)}`

// 兩側都是直線的頂點補上小圓角；接著圓弧的頂點本來就跟圓弧相切，不用補
function roundedPath(verts: readonly Vertex[], r: number): string {
  const n = verts.length
  const corners = verts.map((v, i) => {
    const prev = verts[(i - 1 + n) % n]
    const next = verts[(i + 1) % n]
    if (prev.arc || v.arc) return { into: v, out: v, v, round: false }
    const d1 = Math.hypot(prev.x - v.x, prev.y - v.y)
    const d2 = Math.hypot(next.x - v.x, next.y - v.y)
    const k = Math.min(r, d1 / 2, d2 / 2)
    return {
      into: { x: v.x + (prev.x - v.x) / d1 * k, y: v.y + (prev.y - v.y) / d1 * k },
      out: { x: v.x + (next.x - v.x) / d2 * k, y: v.y + (next.y - v.y) / d2 * k },
      v,
      round: true,
    }
  })
  let d = `M${fmt(corners[0].out)}`
  for (let i = 0; i < n; i++) {
    const { arc } = verts[i]
    const next = corners[(i + 1) % n]
    d += arc ? ` A${+arc.r.toFixed(2)} ${+arc.r.toFixed(2)} 0 0 ${arc.sweep} ${fmt(next.into)}` : ` L${fmt(next.into)}`
    if (next.round) d += ` Q${fmt(next.v)} ${fmt(next.out)}`
  }
  return `${d} Z`
}

export function searchBlockShape({ width: w, height: h, radius, glance }: SearchBlockInput): SearchBlockShape | null {
  if (w <= 0 || h <= 0) return null
  const half = SEARCH_BLOCK_GAP / 2
  // 長方形跨兩排，中線就是兩排之間那條縫的中心，預覽的下緣因此跟右邊上排的按鈕對齊
  const cy = h / 2
  const cx = Math.min(LABEL_WIDTH + half, w / 2)
  const left = cx - half
  const label = { x: 0, y: 0, width: left, height: h }

  if (!glance) {
    return {
      search: roundedPath([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }], radius),
      glance: null,
      label,
      counts: { x: left, y: 0, width: w - left, height: h },
      glanceContent: null,
    }
  }

  // 圓弧圓心落在 (cx + arcR, cy - arcR)；兩片各自往外退半條縫，半徑跟著加減
  const arcR = Math.min(w - cx, cy) * ARC_RATIO
  const search: Vertex[] = [
    { x: 0, y: 0 },
    { x: cx - half, y: 0 },
    { x: cx - half, y: cy - arcR, arc: { r: arcR + half, sweep: 0 } },
    { x: cx + arcR, y: cy + half },
    { x: w, y: cy + half },
    { x: w, y: h },
    { x: 0, y: h },
  ]
  const glancePiece: Vertex[] = [
    { x: cx + half, y: 0 },
    { x: w, y: 0 },
    { x: w, y: cy - half },
    { x: cx + arcR, y: cy - half, arc: { r: arcR - half, sweep: 1 } },
    { x: cx + half, y: cy - arcR },
  ]
  // 內容避開左下那段圓弧，往右讓出圓弧寬度的一部分
  const glanceLeft = cx + half + arcR * 0.4
  return {
    search: roundedPath(search, radius),
    glance: roundedPath(glancePiece, radius),
    label,
    counts: { x: left, y: cy + half, width: w - left, height: h - cy - half },
    glanceContent: { x: glanceLeft, y: 0, width: w - glanceLeft, height: cy - half },
  }
}
