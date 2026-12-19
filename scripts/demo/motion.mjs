// 游標的路徑與時間。全部是純函式，只有 followPath 會照時鐘把點送出去。
//
// 時間用 Fitts 定律（距離越遠、目標越小越久），速度用 minimum-jerk（起步、落點慢，中段快），
// 路徑是固定往一側微彎的曲線、不加隨機：重錄出來要一樣，而且 GIF 只有 15 fps，抖動只會變成雜訊。
// 不用 Playwright 的 mouse.move steps：它每一步都等一次 CDP 來回，移動多久取決於延遲；
// Chrome 又會把同一幀裡的 mousemove 合併，送得比 60 Hz 密也沒用

const TICK = 1000 / 60
const SAMPLE = 2

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const minJerk = (u) => u * u * u * (10 - 15 * u + 6 * u * u)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 移動要花的毫秒數；常數比 MacKenzie 量到的滑鼠操作慢，留時間給觀眾看 */
export function moveDuration(distance, targetWidth) {
  if (distance < 2) return 0
  return clamp(200 + 150 * Math.log2(distance / Math.max(8, targetWidth) + 1), 400, 1000)
}

// 把參數曲線取樣成折線，記下累積長度，at(s) 用走過的距離查位置
function sampled(curve, segments, knotsAt) {
  const pts = []
  const lens = []
  let total = 0
  for (let i = 0; i <= segments; i++) {
    const p = curve(i / segments)
    if (pts.length) total += Math.hypot(p.x - pts.at(-1).x, p.y - pts.at(-1).y)
    pts.push(p)
    lens.push(total)
  }
  const at = (s) => {
    if (s <= 0) return pts[0]
    if (s >= total) return pts.at(-1)
    let lo = 0
    let hi = lens.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (lens[mid] < s) lo = mid
      else hi = mid
    }
    const f = (s - lens[lo]) / (lens[hi] - lens[lo] || 1)
    return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * f, y: pts[lo].y + (pts[hi].y - pts[lo].y) * f }
  }
  return { length: total, at, knots: knotsAt.map((u) => lens[Math.round(u * segments)]) }
}

/** 兩點之間的三次 Bezier，往 bow 那一側彎；最大偏移是距離的 6%，上限 30 px */
export function bowed([from, to], { bow = 1 } = {}) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const distance = Math.hypot(dx, dy)
  // 三次 Bezier 的最大偏移是控制點偏移的 3/4
  const offset = distance < 40 ? 0 : (bow * Math.min(0.06 * distance, 30) * 4) / 3
  const nx = distance ? (-dy / distance) * offset : 0
  const ny = distance ? (dx / distance) * offset : 0
  const c1 = { x: from.x + dx / 3 + nx, y: from.y + dy / 3 + ny }
  const c2 = { x: from.x + (2 * dx) / 3 + nx, y: from.y + (2 * dy) / 3 + ny }
  const curve = (t) => {
    const u = 1 - t
    return {
      x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * to.x,
      y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y,
    }
  }
  return sampled(curve, Math.max(8, Math.ceil(distance / SAMPLE)), [0, 1])
}

/** 穿過每一個點的 cardinal spline；tension 1 是折線，0 是 Catmull-Rom */
export function through(points, tension) {
  const n = points.length - 1
  const k = 1 - tension
  const tangent = (i) => {
    const a = points[Math.max(0, i - 1)]
    const b = points[Math.min(n, i + 1)]
    const f = i === 0 || i === n ? k : k / 2
    return { x: (b.x - a.x) * f, y: (b.y - a.y) * f }
  }
  const tangents = points.map((_, i) => tangent(i))
  let rough = 0
  for (let i = 0; i < n; i++) rough += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y)
  const perSegment = Math.max(8, Math.ceil(rough / n / SAMPLE))
  const curve = (u) => {
    const i = Math.min(n - 1, Math.floor(u * n))
    const t = u * n - i
    const t2 = t * t
    const t3 = t2 * t
    const [h00, h10, h01, h11] = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, -2 * t3 + 3 * t2, t3 - t2]
    const p0 = points[i]
    const p1 = points[i + 1]
    const m0 = tangents[i]
    const m1 = tangents[i + 1]
    return {
      x: h00 * p0.x + h10 * m0.x + h01 * p1.x + h11 * m1.x,
      y: h00 * p0.y + h10 * m0.y + h01 * p1.y + h11 * m1.y,
    }
  }
  return sampled(curve, perSegment * n, points.map((_, i) => i / n))
}

// 拖曳：中段等速，起步與停下各用 ramp 毫秒的 smoothstep 加減速。回傳 [總時間, 時間 → 距離]
function cruise(length, { speed, ramp }) {
  const cruiseMs = (length / speed) * 1000
  const total = cruiseMs + ramp
  // smoothstep 的積分，I(1) = 1/2
  const I = (x) => x * x * x - (x * x * x * x) / 2
  const warp = (t) => {
    if (t < ramp) return ramp * I(t / ramp)
    if (t > total - ramp) return cruiseMs - ramp * I((total - t) / ramp)
    return t - ramp / 2
  }
  return [total, (t) => (speed * warp(t)) / 1000]
}

/**
 * 照時鐘沿路徑送點：每 1/60 秒算一次「現在該在哪」再送出，落後就跳過，不會一口氣補送。
 * timing 給毫秒就用 minimum-jerk，給 { speed, ramp } 就用拖曳的等速巡航。
 * 走過 path.knots 的時候補送一次剛好落在轉折點上的位置，拖曳選取才保證經過每個目標的中心
 */
export async function followPath(send, path, timing) {
  const [total, distanceAt] = typeof timing === 'number'
    ? [timing, (t) => path.length * minJerk(t / timing)]
    : cruise(path.length, timing)
  const knots = path.knots.slice(1)
  if (total <= 0) {
    await send(path.at(path.length))
    return
  }
  const start = performance.now()
  for (let tick = 1; ; ) {
    await sleep(start + tick * TICK - performance.now())
    const t = Math.min(total, performance.now() - start)
    const s = distanceAt(t)
    while (knots.length && knots[0] < s) await send(path.at(knots.shift()))
    await send(path.at(s))
    if (t >= total) return
    tick = Math.max(tick + 1, Math.ceil((performance.now() - start) / TICK))
  }
}
