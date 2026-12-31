/** 圖載入後才知道實際多寬，換行與排版先照最寬的留。跟 tag-icon.scss 的 max-width、margin 一致 */
export const tagIconWidth = (fontSize: number): number => fontSize * 3 + 2
