import {findWouldBeIndex, resetIndexesCache} from "./listUtil";
import {isElementOffDocument} from "./intersection";
import {
    dispatchDraggedElementEnteredContainer,
    dispatchDraggedElementLeftContainerForAnother,
    dispatchDraggedElementLeftContainerForNone,
    dispatchDraggedLeftDocument,
    dispatchDraggedElementIsOverIndex
} from "./dispatcher";
import {clearTimeoutIn, getDepth, getWindowOf, setTimeoutIn} from "./util";
import {printDebug} from "../constants";

const INTERVAL_MS = 200;
// EQT: upstream waits for 10px of movement between decisions to stop items flickering after the shadow takes the place
// of the item under the pointer. listUtil's cached shadow rects already keep an item from swapping straight back, so the
// 10px only shows up as lag
const TOLERANCE_PX = 1;
let next;
// The observation in progress. A consider handler can end the drag in the middle of an observation tick, for example by
// removing the drag's window, and the tick must not carry on with a drag that has ended.
let currentObservation;
// EQT: pointer moves ask for a decision on the next frame instead of waiting for the interval; the interval still ticks
// for auto-scrolling while the pointer rests
let observeImmediately;
let pendingFrame;
let pendingAfterObservation;

/**
 * EQT: a zone hidden under a floating layer must not take the drop. Layers that can lie over zones mark themselves with
 * `data-eqt-dnd-cover`; the zones inside the layer still count
 */
function isUnderCover(win, referencePoint, dz) {
    return win.document
        .elementsFromPoint(referencePoint.x - win.scrollX, referencePoint.y - win.scrollY)
        .some(el => el.hasAttribute("data-eqt-dnd-cover") && !el.contains(dz));
}

/**
 * Tracks the dragged elements and performs the side effects when it is dragged over a drop zone (basically dispatching custom-events scrolling)
 * @param {Set<HTMLElement>} dropZones
 * @param {HTMLElement} draggedEl
 * @param {number} [intervalMs = INTERVAL_MS]
 * @param {MultiScroller} multiScroller
 * @param {function(): {x: number, y: number}} getReferencePoint - Function that returns the reference point for detection (cursor or element center)
 */
export function observe(draggedEl, dropZones, intervalMs = INTERVAL_MS, multiScroller, getReferencePoint) {
    // initialization
    let lastDropZoneFound;
    let lastIndexFound;
    let lastIsDraggedInADropZone = false;
    let lastCentrePositionOfDragged;
    const win = getWindowOf(draggedEl);
    const observation = {};
    currentObservation = observation;
    // We are sorting to make sure that in case of nested zones of the same type the one "on top" is considered first
    const dropZonesFromDeepToShallow = Array.from(dropZones).sort((dz1, dz2) => getDepth(dz2) - getDepth(dz1));

    /**
     * The main function in this module. Tracks where everything is/ should be a take the actions
     */
    function andNow() {
        const referencePoint = getReferencePoint();
        const scrolled = multiScroller.multiScrollIfNeeded();
        // we only want to make a new decision after the element was moved a bit to prevent flickering
        if (
            !scrolled &&
            lastCentrePositionOfDragged &&
            Math.abs(lastCentrePositionOfDragged.x - referencePoint.x) < TOLERANCE_PX &&
            Math.abs(lastCentrePositionOfDragged.y - referencePoint.y) < TOLERANCE_PX
        ) {
            next = setTimeoutIn(win, andNow, intervalMs);
            return;
        }
        if (isElementOffDocument(draggedEl)) {
            printDebug(() => "off document");
            dispatchDraggedLeftDocument(draggedEl);
            return;
        }

        lastCentrePositionOfDragged = referencePoint;
        // this is a simple algorithm, potential improvement: first look at lastDropZoneFound
        let isDraggedInADropZone = false;
        for (const dz of dropZonesFromDeepToShallow) {
            if (scrolled) resetIndexesCache();
            const indexObj = findWouldBeIndex(referencePoint, dz);
            // EQT: isUnderCover
            if (indexObj === null || isUnderCover(win, referencePoint, dz)) {
                // it is not inside
                continue;
            }
            const {index} = indexObj;
            isDraggedInADropZone = true;
            // the element is over a container
            if (dz !== lastDropZoneFound) {
                lastDropZoneFound && dispatchDraggedElementLeftContainerForAnother(lastDropZoneFound, draggedEl, dz);
                if (currentObservation !== observation) return;
                dispatchDraggedElementEnteredContainer(dz, indexObj, draggedEl);
                lastDropZoneFound = dz;
            } else if (index !== lastIndexFound) {
                dispatchDraggedElementIsOverIndex(dz, indexObj, draggedEl);
                lastIndexFound = index;
            }
            // we handle looping with the 'continue' statement above
            break;
        }
        // the first time the dragged element is not in any dropzone we need to notify the last dropzone it was in
        if (!isDraggedInADropZone && lastIsDraggedInADropZone && lastDropZoneFound) {
            dispatchDraggedElementLeftContainerForNone(lastDropZoneFound, draggedEl);
            lastDropZoneFound = undefined;
            lastIndexFound = undefined;
            lastIsDraggedInADropZone = false;
        } else {
            lastIsDraggedInADropZone = true;
        }
        if (currentObservation !== observation) return;
        next = setTimeoutIn(win, andNow, intervalMs);
    }
    observeImmediately = () => {
        clearTimeoutIn(next);
        andNow();
    };
    andNow();
}

// assumption - we can only observe one dragged element at a time, this could be changed in the future
export function unobserve() {
    printDebug(() => "unobserving");
    currentObservation = undefined;
    clearTimeoutIn(next);
    next = undefined;
    if (pendingFrame) pendingFrame.win.cancelAnimationFrame(pendingFrame.id);
    pendingFrame = undefined;
    observeImmediately = undefined;
    pendingAfterObservation = undefined;
    resetIndexesCache();
}

/**
 * EQT: runs the next observation on the coming animation frame, at most once per frame, then calls `afterObservation`.
 * Positions are read before anything is written in that frame, so the browser does not have to recompute style first
 * @param {Window} win - the drag's window
 * @param {function(): void} afterObservation
 * @return {boolean} false when there is no observation running, so nothing was scheduled
 */
export function observeOnNextFrame(win, afterObservation) {
    if (!observeImmediately) return false;
    pendingAfterObservation = afterObservation;
    if (pendingFrame) return true;
    pendingFrame = {
        win,
        id: win.requestAnimationFrame(() => {
            pendingFrame = undefined;
            observeImmediately?.();
            pendingAfterObservation?.();
            pendingAfterObservation = undefined;
        })
    };
    return true;
}
