export declare const TRIGGERS: {
  readonly DRAG_STARTED: 'dragStarted'
  readonly DRAGGED_ENTERED: 'draggedEntered'
  readonly DRAGGED_ENTERED_ANOTHER: 'dragEnteredAnother'
  readonly DRAGGED_OVER_INDEX: 'draggedOverIndex'
  readonly DRAGGED_LEFT: 'draggedLeft'
  readonly DRAGGED_LEFT_ALL: 'draggedLeftAll'
  readonly DROPPED_INTO_ZONE: 'droppedIntoZone'
  readonly DROPPED_INTO_ANOTHER: 'droppedIntoAnother'
  readonly DROPPED_OUTSIDE_OF_ANY: 'droppedOutsideOfAny'
  readonly DRAG_STOPPED: 'dragStopped'
}

export type Trigger = (typeof TRIGGERS)[keyof typeof TRIGGERS]

export declare const SHADOW_ITEM_MARKER_PROPERTY_NAME: 'isDndShadowItem'
export declare const SHADOW_PLACEHOLDER_ITEM_ID: string
export declare const DRAGGED_ELEMENT_ID: 'dnd-action-dragged-el'
