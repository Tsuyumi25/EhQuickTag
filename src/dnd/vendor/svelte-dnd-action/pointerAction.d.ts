export interface DndZoneOptions {
  items: readonly object[]
  type?: string
  flipDurationMs?: number
  dragDisabled?: boolean
  morphDisabled?: boolean
  dropFromOthersDisabled?: boolean
  dropTargetStyle?: Record<string, string>
  dropTargetClasses?: string[]
  transformDraggedElement?: (element: HTMLElement, data: object, index: number) => void
  centreDraggedOnCursor?: boolean
  useCursorForDetection?: boolean
  dropAnimationDisabled?: boolean
  delayTouchStart?: boolean | number
  handle?: string
  filter?: string
  draggedElementRoot?: HTMLElement
}

export interface DndZoneAction {
  update(options: DndZoneOptions): void
  destroy(): void
}

export function dndzone(node: HTMLElement, options: DndZoneOptions): DndZoneAction
