import {
    decrementActiveDropZoneCount,
    incrementActiveDropZoneCount,
    ITEM_ID_KEY,
    printDebug,
    SHADOW_ELEMENT_ATTRIBUTE_NAME,
    SHADOW_ITEM_MARKER_PROPERTY_NAME,
    SHADOW_PLACEHOLDER_ITEM_ID,
    SOURCES,
    TRIGGERS
} from "./constants";
import {observe, observeOnNextFrame, unobserve} from "./helpers/observer";
import {createMultiScroller} from "./helpers/multiScroller";
import {
    createDraggedElementFrom,
    decorateShadowEl,
    hideElement,
    morphDraggedElementToBeLike,
    moveDraggedElementToWasDroppedState,
    preventShrinking,
    styleActiveDropZones,
    styleDraggable,
    styleInactiveDropZones,
    unDecorateShadowElement
} from "./helpers/styler";
import {
    dispatchConsiderEvent,
    dispatchFinalizeEvent,
    DRAGGED_ENTERED_EVENT_NAME,
    DRAGGED_LEFT_DOCUMENT_EVENT_NAME,
    DRAGGED_LEFT_EVENT_NAME,
    DRAGGED_LEFT_TYPES,
    DRAGGED_OVER_INDEX_EVENT_NAME
} from "./helpers/dispatcher";
import {areArraysShallowEqualSameOrder, areObjectsShallowEqual, clearTimeoutIn, getWindowOf, setTimeoutIn, toString} from "./helpers/util";
import {getBoundingRectNoTransforms, findCenterOfElement} from "./helpers/intersection";

const DEFAULT_DROP_ZONE_TYPE = "--any--";
const MIN_OBSERVATION_INTERVAL_MS = 100;
// EQT: how long the pointer has to stay outside every zone before the shadow goes back to its origin. Crossing the gap
// between two zones takes less; stopping outside on purpose takes more
const RETURN_TO_ORIGIN_DELAY_MS = 1000;
// EQT: set on the zone holding the shadow while the pointer is outside every zone, so the shadow can look like it no longer counts
const POINTER_OUTSIDE_ATTRIBUTE = "data-eqt-dnd-pointer-outside";
const DISABLED_OBSERVATION_INTERVAL_MS = 20;
const MIN_MOVEMENT_BEFORE_DRAG_START_PX = 3;
const DEFAULT_TOUCH_DELAY_MS = 80;
const DEFAULT_DROP_TARGET_STYLE = {
    outline: "rgba(255, 255, 102, 0.7) solid 2px"
};
const ORIGINAL_DRAGGED_ITEM_MARKER_ATTRIBUTE = "data-is-dnd-original-dragged-item";

let originalDragTarget;
let draggedEl;
// EQT: the element the floating copy was last morphed to look like
let morphedFrom;
let draggedElData;
let draggedElType;
let originDropZone;
let originIndex;
let shadowElData;
let shadowElDropZone;
let dragStartMousePosition;
let currentMousePosition;
let isWorkingOnPreviousDrag = false;
let finalizingPreviousDrag = false;
let unlockOriginDzMinDimensions;
let isDraggedOutsideOfAnyDz = false;
let returnToOriginTimer;
let zoneMarkedOutside;
let scheduledForRemovalAfterDrop = [];
let multiScroller;
let touchDragHoldTimer;
let touchHoldElapsed = false;
let useCursorForDetectionActive = false;
let pendingDragOwner;
let watchedDropZones = new Set();
// The window of the drag in progress: the dragged item's own window, which is not the one that
// loaded this module when the zone lives in a same-origin iframe or a popup.
let dragWindow;
// While the drop animation runs: its timeout and the function that finalizes the drop
let dropFinalization;

// a map from type to a set of drop-zones
const typeToDropZones = new Map();
// important - this is needed because otherwise the config that would be used for everyone is the config of the element that created the event listeners
const dzToConfig = new Map();
// this is needed in order to be able to cleanup old listeners and avoid stale closures issues (as the listener is defined within each zone)
const elToMouseDownListener = new WeakMap();

/* drop-zones registration management */
function registerDropZone(dropZoneEl, type) {
    printDebug(() => "registering drop-zone if absent");
    if (!typeToDropZones.has(type)) {
        typeToDropZones.set(type, new Set());
    }
    if (!typeToDropZones.get(type).has(dropZoneEl)) {
        typeToDropZones.get(type).add(dropZoneEl);
        incrementActiveDropZoneCount();
    }
}
function unregisterDropZone(dropZoneEl, type) {
    const dropZones = typeToDropZones.get(type);
    if (!dropZones || !dropZones.delete(dropZoneEl)) return;
    decrementActiveDropZoneCount();
    if (dropZones.size === 0) {
        typeToDropZones.delete(type);
    }
}
// The pointer is only tracked in the drag's window and each window has its own coordinates, so zones in other windows
// are not candidates, and neither are zones whose window is gone
function getDropZonesInDragWindow(type) {
    return Array.from(typeToDropZones.get(type) || []).filter(dz => dz.ownerDocument.defaultView === dragWindow);
}

/* functions to manage observing the dragged element and trigger custom drag-events */
function watchDraggedElement() {
    printDebug(() => "watching dragged element");
    // EQT: zones that refuse this drag are transparent to it. Upstream observes them too, and the deepest zone under the
    // pointer wins even when it will not take the item, so a refusing list nested in an accepting area hides that area
    const dropZones = getDropZonesInDragWindow(draggedElType).filter(
        dz => dz === originDropZone || !dzToConfig.get(dz).dropFromOthersDisabled
    );
    if (dropZones.length === 0) return;
    if (watchedDropZones.size > 0) unWatchDraggedElement();
    watchedDropZones = new Set(dropZones);

    for (const dz of watchedDropZones) {
        dz.addEventListener(DRAGGED_ENTERED_EVENT_NAME, handleDraggedEntered);
        dz.addEventListener(DRAGGED_LEFT_EVENT_NAME, handleDraggedLeft);
        dz.addEventListener(DRAGGED_OVER_INDEX_EVENT_NAME, handleDraggedIsOverIndex);
    }
    dragWindow.addEventListener(DRAGGED_LEFT_DOCUMENT_EVENT_NAME, handleDrop);

    // it is important that we don't have an interval that is faster than the flip duration because it can cause elements to jump bach and forth
    const setIntervalMs = Math.max(...Array.from(watchedDropZones).map(dz => dzToConfig.get(dz).dropAnimationDurationMs));
    const observationIntervalMs = setIntervalMs === 0 ? DISABLED_OBSERVATION_INTERVAL_MS : Math.max(setIntervalMs, MIN_OBSERVATION_INTERVAL_MS); // if setIntervalMs is 0 it goes to 20, otherwise it is max between it and min observation.
    multiScroller = createMultiScroller(watchedDropZones, () => currentMousePosition);
    // Returns reference point in document coordinates - either cursor position or element center
    const getReferencePoint = useCursorForDetectionActive
        ? () => ({
              x: currentMousePosition.x + dragWindow.scrollX,
              y: currentMousePosition.y + dragWindow.scrollY
          })
        : () => findCenterOfElement(draggedEl);
    observe(draggedEl, watchedDropZones, observationIntervalMs * 1.07, multiScroller, getReferencePoint);
}
function unWatchDraggedElement() {
    printDebug(() => "unwatching dragged element");
    for (const dz of watchedDropZones) {
        dz.removeEventListener(DRAGGED_ENTERED_EVENT_NAME, handleDraggedEntered);
        dz.removeEventListener(DRAGGED_LEFT_EVENT_NAME, handleDraggedLeft);
        dz.removeEventListener(DRAGGED_OVER_INDEX_EVENT_NAME, handleDraggedIsOverIndex);
    }
    watchedDropZones = new Set();
    dragWindow.removeEventListener(DRAGGED_LEFT_DOCUMENT_EVENT_NAME, handleDrop);
    // ensuring multiScroller is not already destroyed before destroying
    if (multiScroller) {
        multiScroller.destroy();
        multiScroller = undefined;
    }
    unobserve();
}

function findShadowElementIdx(items) {
    return items.findIndex(item => !!item[SHADOW_ITEM_MARKER_PROPERTY_NAME]);
}
function createShadowElData(draggedElData) {
    return {...draggedElData, [SHADOW_ITEM_MARKER_PROPERTY_NAME]: true, [ITEM_ID_KEY]: SHADOW_PLACEHOLDER_ITEM_ID};
}

/* custom drag-events handlers */
function handleDraggedEntered(e) {
    printDebug(() => ["dragged entered", e.currentTarget, e.detail]);
    let {items, dropFromOthersDisabled} = dzToConfig.get(e.currentTarget);
    if (dropFromOthersDisabled && e.currentTarget !== originDropZone) {
        printDebug(() => "ignoring dragged entered because drop is currently disabled");
        return;
    }
    isDraggedOutsideOfAnyDz = false;
    cancelReturnToOrigin();
    // this deals with another race condition. on some occasions (super rapid operations) the list hasn't updated yet
    items = items.filter(item => item[ITEM_ID_KEY] !== shadowElData[ITEM_ID_KEY] && item[ITEM_ID_KEY] !== SHADOW_PLACEHOLDER_ITEM_ID);
    printDebug(() => `dragged entered items ${toString(items)}`);

    if (originDropZone !== e.currentTarget) {
        const originZoneItems = dzToConfig.get(originDropZone).items;
        const newOriginZoneItems = originZoneItems.filter(item => !item[SHADOW_ITEM_MARKER_PROPERTY_NAME]);
        dispatchConsiderEvent(originDropZone, newOriginZoneItems, {
            trigger: TRIGGERS.DRAGGED_ENTERED_ANOTHER,
            id: draggedElData[ITEM_ID_KEY],
            source: SOURCES.POINTER
        });
        // the handler can end the drag, for example by removing its window
        if (!isWorkingOnPreviousDrag) return;
    }
    // EQT: the shadow stays in the last zone while the pointer is outside every zone, so the zone being entered may not be
    // the one holding it; take it out of that one first
    const staleConfig = shadowElDropZone && shadowElDropZone !== e.currentTarget && shadowElDropZone !== originDropZone
        ? dzToConfig.get(shadowElDropZone)
        : undefined;
    if (staleConfig) {
        dispatchConsiderEvent(shadowElDropZone, staleConfig.items.filter(item => !item[SHADOW_ITEM_MARKER_PROPERTY_NAME]), {
            trigger: TRIGGERS.DRAGGED_LEFT,
            id: draggedElData[ITEM_ID_KEY],
            source: SOURCES.POINTER
        });
        if (!isWorkingOnPreviousDrag) return;
    }
    const {index: shadowElIdx} = e.detail.indexObj;
    shadowElDropZone = e.currentTarget;
    items.splice(shadowElIdx, 0, shadowElData);
    dispatchConsiderEvent(e.currentTarget, items, {trigger: TRIGGERS.DRAGGED_ENTERED, id: draggedElData[ITEM_ID_KEY], source: SOURCES.POINTER});
}

function handleDraggedLeft(e) {
    // dealing with a rare race condition on extremely rapid clicking and dropping
    if (!isWorkingOnPreviousDrag) return;
    printDebug(() => ["dragged left", e.currentTarget, e.detail]);
    const {items: originalItems, dropFromOthersDisabled} = dzToConfig.get(e.currentTarget);
    if (dropFromOthersDisabled && e.currentTarget !== originDropZone && e.currentTarget !== shadowElDropZone) {
        printDebug(() => "drop is currently disabled");
        return;
    }
    // EQT: leaving every zone keeps the shadow where it is for a moment, the way SortableJS leaves the item at its last place.
    // Upstream puts it back in its origin at once, so crossing a gap between two zones opens the origin for a moment and
    // closes it again. Staying outside sends it back, so the shadow always shows where a drop would leave the item
    if (e.detail.type === DRAGGED_LEFT_TYPES.OUTSIDE_OF_ANY) {
        isDraggedOutsideOfAnyDz = true;
        markZoneOutside(shadowElDropZone);
        clearTimeoutIn(returnToOriginTimer);
        returnToOriginTimer = setTimeoutIn(dragWindow, returnShadowToOrigin, RETURN_TO_ORIGIN_DELAY_MS);
        return;
    }
    const items = [...originalItems];
    const shadowElIdx = findShadowElementIdx(items);
    if (shadowElIdx !== -1) {
        items.splice(shadowElIdx, 1);
    }
    const origShadowDz = shadowElDropZone;
    shadowElDropZone = undefined;
    const {type, theOtherDz} = e.detail;
    if (
        type === DRAGGED_LEFT_TYPES.OUTSIDE_OF_ANY ||
        (type === DRAGGED_LEFT_TYPES.LEFT_FOR_ANOTHER && theOtherDz !== originDropZone && dzToConfig.get(theOtherDz).dropFromOthersDisabled)
    ) {
        printDebug(() => "dragged left all, putting shadow element back in the origin dz");
        isDraggedOutsideOfAnyDz = true;
        shadowElDropZone = originDropZone;
        // if the last zone it left is the origin dz, we will put it back into items (which we just removed it from)
        const originZoneItems = origShadowDz === originDropZone ? items : [...dzToConfig.get(originDropZone).items];
        originZoneItems.splice(originIndex, 0, shadowElData);
        dispatchConsiderEvent(originDropZone, originZoneItems, {
            trigger: TRIGGERS.DRAGGED_LEFT_ALL,
            id: draggedElData[ITEM_ID_KEY],
            source: SOURCES.POINTER
        });
        // the handler can end the drag, for example by removing its window
        if (!isWorkingOnPreviousDrag) return;
    }
    // for the origin dz, when the dragged is outside of any, this will be fired in addition to the previous. this is for simplicity
    dispatchConsiderEvent(e.currentTarget, items, {
        trigger: TRIGGERS.DRAGGED_LEFT,
        id: draggedElData[ITEM_ID_KEY],
        source: SOURCES.POINTER
    });
}
function handleDraggedIsOverIndex(e) {
    printDebug(() => ["dragged is over index", e.currentTarget, e.detail]);
    const {items: originalItems, dropFromOthersDisabled} = dzToConfig.get(e.currentTarget);
    if (dropFromOthersDisabled && e.currentTarget !== originDropZone) {
        printDebug(() => "drop is currently disabled");
        return;
    }
    const items = [...originalItems];
    isDraggedOutsideOfAnyDz = false;
    const {index} = e.detail.indexObj;
    const shadowElIdx = findShadowElementIdx(items);
    if (shadowElIdx !== -1) {
        items.splice(shadowElIdx, 1);
    }
    items.splice(index, 0, shadowElData);
    dispatchConsiderEvent(e.currentTarget, items, {trigger: TRIGGERS.DRAGGED_OVER_INDEX, id: draggedElData[ITEM_ID_KEY], source: SOURCES.POINTER});
}

// Global mouse/touch-events handlers
function handleMouseMove(e) {
    e.preventDefault();
    const c = e.touches ? e.touches[0] : e;
    currentMousePosition = {x: c.clientX, y: c.clientY};
    // EQT: decide where the item goes as the pointer moves, the way SortableJS reacts to every move. The floating copy
    // moves on the same frame, after the decision: writing its transform first would make every read in the decision
    // wait for the browser to recompute style
    if (!observeOnNextFrame(dragWindow, moveDraggedElement)) moveDraggedElement();
}

function moveDraggedElement() {
    if (!draggedEl) return;
    draggedEl.style.transform = `translate3d(${currentMousePosition.x - dragStartMousePosition.x}px, ${
        currentMousePosition.y - dragStartMousePosition.y
    }px, 0)`;
}

/* EQT: the shadow going back to its origin after the pointer stayed outside every zone */
function returnShadowToOrigin() {
    returnToOriginTimer = undefined;
    if (!isWorkingOnPreviousDrag || finalizingPreviousDrag || !isDraggedOutsideOfAnyDz) return;
    markZoneOutside(undefined);
    const holder = shadowElDropZone;
    const holderConfig = holder && holder !== originDropZone ? dzToConfig.get(holder) : undefined;
    if (holderConfig) {
        dispatchConsiderEvent(holder, holderConfig.items.filter(item => !item[SHADOW_ITEM_MARKER_PROPERTY_NAME]), {
            trigger: TRIGGERS.DRAGGED_LEFT,
            id: draggedElData[ITEM_ID_KEY],
            source: SOURCES.POINTER
        });
        if (!isWorkingOnPreviousDrag) return;
    }
    const originConfig = dzToConfig.get(originDropZone);
    if (!originConfig) return;
    shadowElDropZone = originDropZone;
    const originItems = originConfig.items.filter(item => !item[SHADOW_ITEM_MARKER_PROPERTY_NAME]);
    originItems.splice(originIndex, 0, shadowElData);
    dispatchConsiderEvent(originDropZone, originItems, {
        trigger: TRIGGERS.DRAGGED_LEFT_ALL,
        id: draggedElData[ITEM_ID_KEY],
        source: SOURCES.POINTER
    });
}

function cancelReturnToOrigin() {
    clearTimeoutIn(returnToOriginTimer);
    returnToOriginTimer = undefined;
    markZoneOutside(undefined);
}

function markZoneOutside(zone) {
    zoneMarkedOutside?.removeAttribute(POINTER_OUTSIDE_ATTRIBUTE);
    zoneMarkedOutside = zone;
    zone?.setAttribute(POINTER_OUTSIDE_ATTRIBUTE, "");
}

function handleDrop() {
    printDebug(() => "dropped");
    finalizingPreviousDrag = true;
    // cleanup
    dragWindow.removeEventListener("mousemove", handleMouseMove);
    dragWindow.removeEventListener("touchmove", handleMouseMove);
    dragWindow.removeEventListener("mouseup", handleDrop);
    dragWindow.removeEventListener("touchend", handleDrop);
    unWatchDraggedElement();
    moveDraggedElementToWasDroppedState(draggedEl);
    cancelReturnToOrigin();

    if (!shadowElDropZone) {
        printDebug(() => "element was dropped right after it left origin but before entering somewhere else");
        shadowElDropZone = originDropZone;
    }
    printDebug(() => ["dropped in dz", shadowElDropZone]);
    let {items, type} = dzToConfig.get(shadowElDropZone);
    styleInactiveDropZones(
        getDropZonesInDragWindow(type),
        dz => dzToConfig.get(dz).dropTargetStyle,
        dz => dzToConfig.get(dz).dropTargetClasses
    );
    let shadowElIdx = findShadowElementIdx(items);
    // the handler might remove the shadow element, ex: dragula like copy on drag
    if (shadowElIdx === -1) {
        if (shadowElDropZone === originDropZone) {
            shadowElIdx = originIndex;
        }
    }

    items = items.map(item => (item[SHADOW_ITEM_MARKER_PROPERTY_NAME] ? draggedElData : item));
    function finalizeWithinZone() {
        // The original-element rAF loop may have re-armed observation during the settle animation.
        // Cancel again before dispatching events that can update or destroy drop zones.
        unWatchDraggedElement();
        unlockOriginDzMinDimensions();
        dispatchFinalizeEvent(shadowElDropZone, items, {
            trigger: isDraggedOutsideOfAnyDz ? TRIGGERS.DROPPED_OUTSIDE_OF_ANY : TRIGGERS.DROPPED_INTO_ZONE,
            id: draggedElData[ITEM_ID_KEY],
            source: SOURCES.POINTER
        });
        if (shadowElDropZone !== originDropZone) {
            // letting the origin drop zone know the element was permanently taken away
            dispatchFinalizeEvent(originDropZone, dzToConfig.get(originDropZone).items, {
                trigger: TRIGGERS.DROPPED_INTO_ANOTHER,
                id: draggedElData[ITEM_ID_KEY],
                source: SOURCES.POINTER
            });
        }
        // In edge cases the dom might have not been updated yet so we can't rely on data list index
        const domShadowEl = Array.from(shadowElDropZone.children).find(c => c.getAttribute(SHADOW_ELEMENT_ATTRIBUTE_NAME));
        if (domShadowEl) unDecorateShadowElement(domShadowEl);
        cleanupPostDrop();
    }
    if (dzToConfig.get(shadowElDropZone).dropAnimationDisabled) {
        finalizeWithinZone();
    } else {
        animateDraggedToFinalPosition(shadowElIdx, finalizeWithinZone);
    }
}

// helper function for handleDrop
function animateDraggedToFinalPosition(shadowElIdx, callback) {
    const shadowElRect =
        shadowElIdx > -1
            ? getBoundingRectNoTransforms(shadowElDropZone.children[shadowElIdx], false)
            : getBoundingRectNoTransforms(shadowElDropZone, false);
    const newTransform = {
        x: shadowElRect.left - parseFloat(draggedEl.style.left),
        y: shadowElRect.top - parseFloat(draggedEl.style.top)
    };
    const {dropAnimationDurationMs} = dzToConfig.get(shadowElDropZone);
    const transition = `transform ${dropAnimationDurationMs}ms ease`;
    draggedEl.style.transition = draggedEl.style.transition ? draggedEl.style.transition + "," + transition : transition;
    draggedEl.style.transform = `translate3d(${newTransform.x}px, ${newTransform.y}px, 0)`;
    dropFinalization = {timeout: setTimeoutIn(dragWindow, finishDropAnimation, dropAnimationDurationMs), finalize: callback};
}
function finishDropAnimation() {
    const {finalize} = dropFinalization;
    // cleared first, because a finalize handler can remove the drag's window
    dropFinalization = undefined;
    finalize();
}

// The drag's window is going away: it was closed or navigated, or its iframe was removed. Its events, timers and animation
// frames stop, so finish the drag now, without the drop animation, and let the other windows start new drags.
function handleDragWindowHidden() {
    printDebug(() => "the drag's window is going away");
    if (!finalizingPreviousDrag) {
        handleDrop();
    }
    if (dropFinalization) {
        clearTimeoutIn(dropFinalization.timeout);
        finishDropAnimation();
    }
}

function scheduleDZForRemovalAfterDrop(dz, destroy) {
    const scheduledRemoval = {dz, destroy};
    scheduledForRemovalAfterDrop.push(scheduledRemoval);
    getWindowOf(dz).requestAnimationFrame(() => {
        if (!scheduledForRemovalAfterDrop.includes(scheduledRemoval)) return;
        hideElement(dz);
        dz.ownerDocument.body.appendChild(dz);
    });
}
/* cleanup */
function cleanupPostDrop() {
    // Remove the temporary elements that were kept in the DOM during the drag
    if (draggedEl && draggedEl.remove) {
        draggedEl.remove();
    }
    if (originalDragTarget && originalDragTarget.remove) {
        originalDragTarget.remove();
    }

    draggedEl = undefined;
    originalDragTarget = undefined;
    draggedElData = undefined;
    draggedElType = undefined;
    originDropZone = undefined;
    originIndex = undefined;
    shadowElData = undefined;
    shadowElDropZone = undefined;
    dragStartMousePosition = undefined;
    currentMousePosition = undefined;
    isWorkingOnPreviousDrag = false;
    finalizingPreviousDrag = false;
    unlockOriginDzMinDimensions = undefined;
    isDraggedOutsideOfAnyDz = false;
    cancelReturnToOrigin();
    dragWindow.removeEventListener("pagehide", handleDragWindowHidden);
    dragWindow = undefined;
    clearTimeoutIn(touchDragHoldTimer);
    touchDragHoldTimer = undefined;
    touchHoldElapsed = false;
    useCursorForDetectionActive = false;
    pendingDragOwner = undefined;
    if (scheduledForRemovalAfterDrop.length) {
        printDebug(() => ["will destroy zones that were removed during drag", scheduledForRemovalAfterDrop]);
        scheduledForRemovalAfterDrop.forEach(({dz, destroy}) => {
            destroy();
            dz.remove();
        });
        scheduledForRemovalAfterDrop = [];
    }
}

export function dndzone(node, options) {
    let initialized = false;
    let destroyed = false;
    const config = {
        items: undefined,
        type: undefined,
        flipDurationMs: 0,
        dragDisabled: false,
        morphDisabled: false,
        dropFromOthersDisabled: false,
        dropTargetStyle: DEFAULT_DROP_TARGET_STYLE,
        dropTargetClasses: [],
        transformDraggedElement: () => {},
        centreDraggedOnCursor: false,
        useCursorForDetection: false,
        dropAnimationDisabled: false,
        delayTouchStartMs: 0,
        // EQT: handle / filter / draggedElementRoot are local additions, see ../README.md
        handle: undefined,
        filter: undefined,
        draggedElementRoot: undefined
    };
    printDebug(() => [`dndzone good to go options: ${toString(options)}, config: ${toString(config)}`, {node}]);
    let elToIdx = new Map();

    function addMaybeListeners() {
        dragWindow.addEventListener("mousemove", handleMouseMoveMaybeDragStart, {passive: false});
        dragWindow.addEventListener("touchmove", handleMouseMoveMaybeDragStart, {passive: false, capture: false});
        dragWindow.addEventListener("mouseup", handleFalseAlarm, {passive: false});
        dragWindow.addEventListener("touchend", handleFalseAlarm, {passive: false});
        dragWindow.addEventListener("pagehide", cancelPendingDrag);
    }
    function removeMaybeListeners() {
        dragWindow.removeEventListener("mousemove", handleMouseMoveMaybeDragStart);
        dragWindow.removeEventListener("touchmove", handleMouseMoveMaybeDragStart);
        dragWindow.removeEventListener("mouseup", handleFalseAlarm);
        dragWindow.removeEventListener("touchend", handleFalseAlarm);
        dragWindow.removeEventListener("pagehide", cancelPendingDrag);
        if (touchDragHoldTimer) {
            clearTimeoutIn(touchDragHoldTimer);
            touchDragHoldTimer = undefined;
            touchHoldElapsed = false;
        }
    }
    function cancelPendingDrag() {
        if (pendingDragOwner !== node) return;
        removeMaybeListeners();
        dragWindow = undefined;
        pendingDragOwner = undefined;
        originalDragTarget = undefined;
        dragStartMousePosition = undefined;
        currentMousePosition = undefined;
    }
    function handleFalseAlarm(e) {
        if (pendingDragOwner !== node) return;
        cancelPendingDrag();

        // dragging initiated by touch events prevents onclick from initially firing
        if (e.type === "touchend") {
            const clickEvent = new (getWindowOf(e.target).Event)("click", {
                bubbles: true,
                cancelable: true
            });
            // doing it this way instead of calling .click() because that doesn't work for SVG elements
            e.target.dispatchEvent(clickEvent);
        }
    }

    function handleMouseMoveMaybeDragStart(e) {
        if (destroyed || pendingDragOwner !== node) return;
        const isTouch = !!e.touches;
        const c = isTouch ? e.touches[0] : e;
        // If touch drag delay is configured and not elapsed yet, allow scrolling until either
        // the delay elapses (timer will call handleDragStart) or the user moves significantly,
        // in which case we cancel the potential drag and let the interaction be a scroll.
        if (isTouch && config.delayTouchStartMs > 0 && !touchHoldElapsed) {
            currentMousePosition = {x: c.clientX, y: c.clientY};
            if (
                Math.abs(currentMousePosition.x - dragStartMousePosition.x) >= MIN_MOVEMENT_BEFORE_DRAG_START_PX ||
                Math.abs(currentMousePosition.y - dragStartMousePosition.y) >= MIN_MOVEMENT_BEFORE_DRAG_START_PX
            ) {
                // User started scrolling, cancel drag attempt.
                clearTimeoutIn(touchDragHoldTimer);
                touchDragHoldTimer = undefined;
                handleFalseAlarm(e);
            }
            return; // Do not preventDefault so scrolling works.
        }

        // legacy / post-delay path – block scrolling and maybe start drag
        e.preventDefault();

        currentMousePosition = {x: c.clientX, y: c.clientY};
        if (
            Math.abs(currentMousePosition.x - dragStartMousePosition.x) >= MIN_MOVEMENT_BEFORE_DRAG_START_PX ||
            Math.abs(currentMousePosition.y - dragStartMousePosition.y) >= MIN_MOVEMENT_BEFORE_DRAG_START_PX
        ) {
            handleDragStart();
        }
    }
    function handleMouseDown(e) {
        // EQT: a zone with a handle only starts from inside it, and filtered descendants never start a drag. Returning before
        // stopPropagation lets the press bubble on to an enclosing zone, so a row handle and the chips inside the row coexist
        if (config.handle && !e.target.closest?.(config.handle)) return;
        if (config.filter && e.target.closest?.(config.filter)) return;
        // on safari clicking on a select element doesn't fire mouseup at the end of the click and in general this makes more sense
        // EQT: a handle may itself be made of buttons (a chip's body); what must stay clickable is listed in filter instead
        if (!config.handle && e.target !== e.currentTarget && (e.target.value !== undefined || e.target.isContentEditable)) {
            printDebug(() => "won't initiate drag on a nested input element");
            return;
        }
        // prevents responding to any button but left click which equals 0 (which is falsy)
        if (e.button) {
            printDebug(() => `ignoring none left click button: ${e.button}`);
            return;
        }
        if (destroyed || isWorkingOnPreviousDrag || pendingDragOwner) {
            printDebug(() => "cannot start a new drag before finalizing the current drag or pending gesture");
            return;
        }
        const isTouchStart = !!e.touches;
        const useDelay = isTouchStart && config.delayTouchStartMs > 0;

        if (!useDelay) {
            e.preventDefault();
        }
        e.stopPropagation();
        pendingDragOwner = node;

        const c = isTouchStart ? e.touches[0] : e;
        dragStartMousePosition = {x: c.clientX, y: c.clientY};
        currentMousePosition = {...dragStartMousePosition};
        originalDragTarget = e.currentTarget;
        dragWindow = getWindowOf(originalDragTarget);

        if (useDelay) {
            const pendingTarget = originalDragTarget;
            touchHoldElapsed = false;
            touchDragHoldTimer = setTimeoutIn(
                dragWindow,
                () => {
                    // If this action still owns the same pending gesture, transition it to a drag.
                    if (destroyed || pendingDragOwner !== node || originalDragTarget !== pendingTarget) return;
                    touchHoldElapsed = true;
                    handleDragStart();
                },
                config.delayTouchStartMs
            );
        }

        addMaybeListeners();
    }

    function handleDragStart() {
        if (destroyed || pendingDragOwner !== node || isWorkingOnPreviousDrag || !originalDragTarget?.parentElement) {
            cancelPendingDrag();
            return;
        }
        removeMaybeListeners();
        pendingDragOwner = undefined;
        printDebug(() => [`drag start config: ${toString(config)}`, originalDragTarget]);
        isWorkingOnPreviousDrag = true;

        // initialising globals
        const currentIdx = elToIdx.get(originalDragTarget);
        originIndex = currentIdx;
        originDropZone = originalDragTarget.parentElement;
        /** @type {ShadowRoot | HTMLDocument | Element } */
        const rootNode =
            config.draggedElementRoot || originDropZone.closest("dialog") || originDropZone.closest("[popover]") || originDropZone.getRootNode();
        const originDropZoneRoot = rootNode.body || rootNode;
        const {items: originalItems, type, centreDraggedOnCursor, useCursorForDetection} = config;
        const items = [...originalItems];
        draggedElData = items[currentIdx];
        draggedElType = type;
        shadowElData = createShadowElData(draggedElData);
        useCursorForDetectionActive = useCursorForDetection;

        // creating the draggable element
        draggedEl = createDraggedElementFrom(originalDragTarget, centreDraggedOnCursor && currentMousePosition);
        morphedFrom = undefined;
        originDropZoneRoot.appendChild(draggedEl);
        // We will keep the original dom node in the dom because touch events keep firing on it, we want to re-add it after the framework removes it
        function keepOriginalElementInDom() {
            // Once the drop starts finalizing, handleDrop has stopped observation and this loop
            // must not re-arm it during the settle animation. After cleanup, draggedEl is cleared
            // as an additional guard against the original element leaving the DOM much later.
            if (!draggedEl || finalizingPreviousDrag) return;
            if (!originalDragTarget.parentElement) {
                originalDragTarget.setAttribute(ORIGINAL_DRAGGED_ITEM_MARKER_ATTRIBUTE, true);
                originDropZoneRoot.appendChild(originalDragTarget);
                // have to watch before we hide, otherwise Svelte 5 $state gets confused
                watchDraggedElement();
                // a consider handler during the first observation can end the drag, for example by removing its window
                if (!draggedEl) return;
                hideElement(originalDragTarget);
                // after the removal of the original element we can give the shadow element the original item id so that the host zone can find it and render it correctly if it does lookups by id
                shadowElData[ITEM_ID_KEY] = draggedElData[ITEM_ID_KEY];
                // to prevent the outline from disappearing
                draggedEl.focus();
            } else {
                dragWindow.requestAnimationFrame(keepOriginalElementInDom);
            }
        }
        dragWindow.requestAnimationFrame(keepOriginalElementInDom);

        styleActiveDropZones(
            getDropZonesInDragWindow(config.type).filter(dz => dz === originDropZone || !dzToConfig.get(dz).dropFromOthersDisabled),
            dz => dzToConfig.get(dz).dropTargetStyle,
            dz => dzToConfig.get(dz).dropTargetClasses
        );

        // removing the original element by removing its data entry
        items.splice(currentIdx, 1, shadowElData);
        unlockOriginDzMinDimensions = preventShrinking(originDropZone);

        // handing over to global handlers - starting to watch the element. This happens before the consider event because
        // its handler can remove the drag's window, which ends the drag.
        dragWindow.addEventListener("mousemove", handleMouseMove, {passive: false});
        dragWindow.addEventListener("touchmove", handleMouseMove, {passive: false, capture: false});
        dragWindow.addEventListener("mouseup", handleDrop, {passive: false});
        dragWindow.addEventListener("touchend", handleDrop, {passive: false});
        dragWindow.addEventListener("pagehide", handleDragWindowHidden);

        dispatchConsiderEvent(originDropZone, items, {trigger: TRIGGERS.DRAG_STARTED, id: draggedElData[ITEM_ID_KEY], source: SOURCES.POINTER});
    }

    function configure({
        items = undefined,
        flipDurationMs: dropAnimationDurationMs = 0,
        type: newType = DEFAULT_DROP_ZONE_TYPE,
        dragDisabled = false,
        morphDisabled = false,
        dropFromOthersDisabled = false,
        dropTargetStyle = DEFAULT_DROP_TARGET_STYLE,
        dropTargetClasses = [],
        transformDraggedElement = () => {},
        centreDraggedOnCursor = false,
        useCursorForDetection = false,
        dropAnimationDisabled = false,
        delayTouchStart: delayTouchStartOpt = false,
        handle = undefined,
        filter = undefined,
        draggedElementRoot = undefined
    }) {
        const isInDragWindow = isWorkingOnPreviousDrag && node.ownerDocument.defaultView === dragWindow;
        const wasDropTarget = node === originDropZone || (config.type === draggedElType && !config.dropFromOthersDisabled);
        const isDropTarget = node === originDropZone || (newType === draggedElType && !dropFromOthersDisabled);
        config.dropAnimationDurationMs = dropAnimationDurationMs;

        let effectiveDelayMs = 0;
        if (delayTouchStartOpt === true) {
            effectiveDelayMs = DEFAULT_TOUCH_DELAY_MS;
        } else if (typeof delayTouchStartOpt === "number" && isFinite(delayTouchStartOpt) && delayTouchStartOpt >= 0) {
            effectiveDelayMs = delayTouchStartOpt;
        }
        config.delayTouchStartMs = effectiveDelayMs;

        if (config.type && newType !== config.type) {
            unregisterDropZone(node, config.type);
        }
        config.type = newType;
        config.items = [...items];
        config.dragDisabled = dragDisabled;
        config.morphDisabled = morphDisabled;
        config.transformDraggedElement = transformDraggedElement;
        config.centreDraggedOnCursor = centreDraggedOnCursor;
        config.useCursorForDetection = useCursorForDetection;
        config.dropAnimationDisabled = dropAnimationDisabled;
        config.handle = handle;
        config.filter = filter;
        config.draggedElementRoot = draggedElementRoot;

        // Realtime styling follows the same eligibility as drag start. Remove the previously applied styles and
        // classes before storing the new options, including when disabling incoming drops and changing styles together.
        if (
            initialized &&
            isInDragWindow &&
            !finalizingPreviousDrag &&
            (wasDropTarget !== isDropTarget ||
                !areObjectsShallowEqual(dropTargetStyle, config.dropTargetStyle) ||
                !areArraysShallowEqualSameOrder(dropTargetClasses, config.dropTargetClasses))
        ) {
            if (wasDropTarget) {
                styleInactiveDropZones(
                    [node],
                    () => config.dropTargetStyle,
                    () => config.dropTargetClasses
                );
            }
            if (isDropTarget) {
                styleActiveDropZones(
                    [node],
                    () => dropTargetStyle,
                    () => dropTargetClasses
                );
            }
        }
        config.dropTargetStyle = dropTargetStyle;
        config.dropTargetClasses = [...dropTargetClasses];
        config.dropFromOthersDisabled = dropFromOthersDisabled;

        dzToConfig.set(node, config);
        registerDropZone(node, newType);
        const shadowElIdx = isWorkingOnPreviousDrag ? findShadowElementIdx(config.items) : -1;
        for (let idx = 0; idx < node.children.length; idx++) {
            const draggableEl = node.children[idx];
            // EQT: with a handle the item itself is not a grab target; the handle's own CSS carries the cursor
            styleDraggable(draggableEl, dragDisabled || !!handle);
            if (idx === shadowElIdx) {
                // EQT: the shadow zone is configured again on every move of the shadow inside it, but the shadow is still the
                // same element and the copy already looks like it; copying a hundred-odd styles again only costs time
                if (!morphDisabled && morphedFrom !== draggableEl) {
                    morphedFrom = draggableEl;
                    morphDraggedElementToBeLike(draggedEl, draggableEl, currentMousePosition.x, currentMousePosition.y);
                }
                config.transformDraggedElement(draggedEl, draggedElData, idx);
                decorateShadowEl(draggableEl);
                continue;
            }
            draggableEl.removeEventListener("mousedown", elToMouseDownListener.get(draggableEl));
            draggableEl.removeEventListener("touchstart", elToMouseDownListener.get(draggableEl));
            if (!dragDisabled) {
                draggableEl.addEventListener("mousedown", handleMouseDown);
                draggableEl.addEventListener("touchstart", handleMouseDown);
                elToMouseDownListener.set(draggableEl, handleMouseDown);
            }
            // updating the idx
            elToIdx.set(draggableEl, idx);
        }
        // Empty zones are initialized too: they can receive active-target styling before they have any children.
        initialized = true;
    }
    configure(options);

    return {
        update: newOptions => {
            printDebug(() => `pointer dndzone will update newOptions: ${toString(newOptions)}`);
            configure(newOptions);
        },
        destroy: () => {
            if (destroyed) return;
            destroyed = true;
            cancelPendingDrag();
            for (const draggableEl of node.children) {
                draggableEl.removeEventListener("mousedown", elToMouseDownListener.get(draggableEl));
                draggableEl.removeEventListener("touchstart", elToMouseDownListener.get(draggableEl));
            }
            function destroyDz() {
                printDebug(() => "pointer dndzone will destroy");
                const registeredConfig = dzToConfig.get(node);
                if (!registeredConfig) return;
                unregisterDropZone(node, registeredConfig.type);
                dzToConfig.delete(node);
            }
            if (isWorkingOnPreviousDrag && !node.closest(`[${ORIGINAL_DRAGGED_ITEM_MARKER_ATTRIBUTE}]`)) {
                printDebug(() => "pointer dndzone will be scheduled for destruction");
                scheduleDZForRemovalAfterDrop(node, destroyDz);
            } else {
                destroyDz();
            }
        }
    };
}
