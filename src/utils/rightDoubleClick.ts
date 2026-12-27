const INTERVAL_MS = 500
const SLOP_PX = 4

/** 瀏覽器沒有右鍵的 dblclick，自己認。兩下要按在同一個地方：從空隙起筆連刷兩排也會連來兩次 contextmenu */
export function createRightDoubleClick(): (event: MouseEvent) => boolean {
  let last: { time: number, x: number, y: number } | null = null
  return ({ clientX: x, clientY: y }) => {
    const time = Date.now()
    const hit = last !== null && time - last.time < INTERVAL_MS && Math.hypot(x - last.x, y - last.y) <= SLOP_PX
    last = hit ? null : { time, x, y }
    return hit
  }
}
