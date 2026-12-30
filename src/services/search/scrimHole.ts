export interface HoleBox { left: number, top: number, right: number, bottom: number }
/** 左上、右上、右下、左下 */
export type CornerRadii = [number, number, number, number]

/** 壓暗遮罩上留亮的一個洞，SVG path 格式 */
export function scrimHole(box: HoleBox, [tl, tr, br, bl]: CornerRadii, pixelRatio: number): string {
  // 瀏覽器把元素的邊緣對齊到實體像素，洞也要，不然會漏一條細邊
  const snap = (side: number) => Math.round(side * pixelRatio) / pixelRatio
  const [l, t, r, b] = [snap(box.left), snap(box.top), snap(box.right), snap(box.bottom)]
  return `M${l + tl} ${t}H${r - tr}A${tr} ${tr} 0 0 1 ${r} ${t + tr}V${b - br}A${br} ${br} 0 0 1 ${r - br} ${b}`
    + `H${l + bl}A${bl} ${bl} 0 0 1 ${l} ${b - bl}V${t + tl}A${tl} ${tl} 0 0 1 ${l + tl} ${t}Z`
}
