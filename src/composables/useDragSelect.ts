// useDragSelect: drag-select 狀態機的 Vue / DOM adapter。
//
// 狀態機本身（含 state ownership）在 services/gallery/dragSelectMachine 的
// createDragSelectStore，這層只負責：
//   - DOM mousedown / mousemove / mouseup 翻譯成 reducer event；實體滑鼠鍵照設定換成 +1 / −1 / OR
//   - 把 store 回傳的 effects 派給 caller 注入的 callback
//   - 透過 @vueuse/core useEventListener 處理 document-level 監聽的 auto cleanup
//
// 兩次 mousemove 之間會補點、每點各 hit-test 一次：瀏覽器的 mousemove 間隔跟著手速放大，
// 只看事件落點的話，甩得快就會整顆跳過窄 chip。過了門檻之後沿游標畫一條軌跡（全域開關）。
//
// caller 注入 chipAt (DOM hit-test) + applySelection / setPanelTag (業務動作)
import { onScopeDispose, shallowRef, type Ref } from 'vue'
import { useEventListener } from '@vueuse/core'
import {
  createDragSelectStore,
  type ChipRef,
  type DragSelectConfig,
  type DragSelectEvent,
} from '@/services/gallery/dragSelectMachine'
import type { Selection } from '@/services/tagPick'
import { interpolate, type Point } from '@/services/gallery/dragPath'
import { endTrail, extendTrail, startTrail } from '@/composables/paintTrailCanvas'
import { dragTrailEnabled, mouseRoles } from '@/services/store'
import type { MouseButtonName } from '@/services/mouseRoles'

/** 至少沉這麼久，跟 tag-press 的 transition 一樣長：刷得快時游標幾毫秒就離開，太短看不出按了 */
const PRESS_MS = 100

const BUTTON_NAMES: Record<number, MouseButtonName> = { 0: 'left', 1: 'middle', 2: 'right' }

export interface UseDragSelectOptions {
  /** viewport 座標底下的 chip ref，不在 chip 上是 null。補出來的點沒有事件，所以只能吃座標 */
  chipAt: (x: number, y: number) => ChipRef | null
  /**
   * 對 chip 套用 selection delta（toggle 邏輯由 caller 那邊的 setSelection 負責）。
   * 回傳 false 代表這顆沒有這個狀態、什麼都沒改，刷過時就不沉
   */
  applySelection: (id: string, mode: Selection) => void | boolean
  /** chip 被選取時觸發 intro panel 顯示 */
  setPanelTag?: (id: string) => void
  /** reducer 設定。預設 dragThresholdPx=3 */
  config?: Partial<DragSelectConfig>
  takeOver?: boolean
  /**
   * 刷選途中只記下要套的 chip、放開才一起套。給「套用後 chip 會離開原位」的清單用（歷史紀錄
   * 加回搜尋就從那一列消失）：邊刷邊套的話後面的 chip 會補位滑到游標底下被順手刷到。
   * 單擊本來就在放開時才套，不受影響
   */
  deferApply?: boolean
  /**
   * 單選：只認左鍵，游標底下換到哪顆就對它 applySelection(id, 'positive') 一次，放開停在最後一顆。
   * 不走 cohort 狀態機也不補點——只有最後一顆有意義，甩太快跳過的本來就不該被選到
   */
  single?: () => boolean
}

export function useDragSelect(opts: UseDragSelectOptions): {
  onAreaMouseDown: (e: MouseEvent) => void
  /** deferApply 時這趟刷到、還沒套的 chip 跟按下的動作，給 caller 畫預覽；沒開 deferApply 恆為空 */
  pending: Readonly<Ref<ReadonlyMap<string, Selection>>>
  /**
   * 接到 `data-held`，給用 tag-press 的 chip 畫按壓。true：正按著或剛刷到；false：滑鼠鍵還按著，
   * 但游標已經離開。瀏覽器的 :active 從按下到放開都黏在第一顆，刷過的其他顆不會有
   */
  held: Readonly<Ref<ReadonlyMap<string, boolean>>>
} {
  const dragThresholdPx = opts.config?.dragThresholdPx ?? 3
  const store = createDragSelectStore(() => ({ dragThresholdPx }))
  let lastPoint: Point | null = null
  const pending = shallowRef<ReadonlyMap<string, Selection>>(new Map())
  let scrub: { from: Point; trailing: boolean; last: string | null } | null = null

  const held = shallowRef<ReadonlyMap<string, boolean>>(new Map())
  const releaseTimers = new Map<string, ReturnType<typeof setTimeout>>()
  let heldId: string | null = null
  let heldSince = 0

  function hold(id: string | null): void {
    if (id === heldId) return
    if (heldId !== null) {
      const left = heldId
      releaseTimers.set(left, setTimeout(() => {
        releaseTimers.delete(left)
        const next = new Map(held.value)
        if (store.isIdle()) next.delete(left)
        else next.set(left, false)
        held.value = next
      }, Math.max(0, heldSince + PRESS_MS - performance.now())))
    }
    heldId = id
    if (id === null) return
    clearTimeout(releaseTimers.get(id))
    releaseTimers.delete(id)
    heldSince = performance.now()
    held.value = new Map(held.value).set(id, true)
  }

  function scrubTo(x: number, y: number): void {
    const chip = opts.chipAt(x, y)
    if (!scrub || !chip || chip.id === scrub.last) return
    scrub.last = chip.id
    opts.applySelection(chip.id, 'positive')
  }

  function dispatch(event: DragSelectEvent): void {
    const effects = store.dispatch(event)
    const dragging = store.state().kind === 'dragging'
    const deferring = opts.deferApply && dragging
    for (const eff of effects) {
      if (eff.kind === 'apply') {
        if (deferring) pending.value = new Map(pending.value).set(eff.id, eff.mode)
        // 只有真的被這一趟改到的才沉；同一趟再經過不會再改，也就不再沉
        if ((deferring || opts.applySelection(eff.id, eff.mode) !== false) && dragging) hold(eff.id)
      } else if (eff.kind === 'panelTag') opts.setPanelTag?.(eff.id)
    }
    if (dragging && event.kind === 'mousemove' && event.chip?.id !== heldId) hold(null)
  }

  function flushPending(): void {
    const batch = pending.value
    if (!batch.size) return
    pending.value = new Map()
    for (const [id, mode] of batch) opts.applySelection(id, mode)
  }

  function onAreaMouseDown(e: MouseEvent): void {
    const button = BUTTON_NAMES[e.button]
    if (!button) return
    // 中鍵在 tag 區裡一律接手，跟左右鍵一樣能從空隙開始拖；按下時先擋掉瀏覽器的自動捲動與貼上
    if (opts.takeOver || e.button === 1) e.preventDefault()
    if (opts.takeOver) e.stopImmediatePropagation()
    if (opts.single?.()) {
      if (e.button !== 0) return
      scrub = { from: { x: e.clientX, y: e.clientY }, trailing: false, last: null }
      scrubTo(e.clientX, e.clientY)
      return
    }
    lastPoint = { x: e.clientX, y: e.clientY }
    const chip = opts.chipAt(e.clientX, e.clientY)
    // 刷到一半又按另一顆鍵，這一趟照原本那顆鍵繼續
    if (store.isIdle()) hold(chip?.id ?? null)
    dispatch({ kind: 'mousedown', mode: mouseRoles.value[button], x: e.clientX, y: e.clientY, chip })
  }

  useEventListener(document, 'mousemove', (e: MouseEvent) => {
    // 刷到一半單選模式就收掉了（Esc / ×）：這一趟作廢，不然接下來的移動會照一般多選套上去
    if (scrub && !opts.single?.()) {
      if (scrub.trailing) endTrail()
      scrub = null
    }
    if (store.isIdle() && !scrub) return
    if (opts.takeOver) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const to = { x: e.clientX, y: e.clientY }
    if (scrub) {
      // 軌跡照多選的規矩：過了同一個門檻才起筆，單擊不冒筆跡
      if (!scrub.trailing && dragTrailEnabled.value
        && Math.hypot(to.x - scrub.from.x, to.y - scrub.from.y) >= dragThresholdPx) {
        scrub.trailing = true
        startTrail('positive', to)
      }
      if (scrub.trailing) extendTrail(to)
      scrubTo(to.x, to.y)
      return
    }
    for (const p of interpolate(lastPoint ?? to, to)) {
      const wasDragging = store.state().kind === 'dragging'
      dispatch({ kind: 'mousemove', x: p.x, y: p.y, chip: opts.chipAt(p.x, p.y) })
      const state = store.state()
      // 軌跡從過了門檻才開始畫：沒過門檻的放開是單擊，單擊不該冒出筆跡
      if (state.kind === 'dragging' && !wasDragging && dragTrailEnabled.value) startTrail(state.mode, p)
    }
    lastPoint = to
    if (store.state().kind === 'dragging') extendTrail(to)
  }, { capture: opts.takeOver })

  useEventListener(document, 'mouseup', (e: MouseEvent) => {
    if (store.isIdle() && !scrub) return
    if (opts.takeOver) {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    if (scrub) {
      if (scrub.trailing) endTrail()
      scrub = null
      return
    }
    lastPoint = null
    endTrail()
    dispatch({ kind: 'mouseup' })
    flushPending()
    hold(null)
    held.value = new Map([...held.value].filter(([, down]) => down))
  }, { capture: opts.takeOver })

  // 刷到一半按 Esc 收掉浮層或視窗，mouseup 的監聽跟著拆掉，軌跡沒人收尾會一直留在畫面上重畫
  onScopeDispose(() => {
    if (!store.isIdle() || scrub) endTrail()
    releaseTimers.forEach(clearTimeout)
  })

  // 按在既有的文字選取上（容器之間的換行也算，畫面上看不出來），瀏覽器不發 selectstart，
  // 直接把那段選取當成拖曳來源，之後的 mousemove / mouseup 全被原生拖放吃掉。
  // 擋這兩個事件，mousedown 的焦點移動照舊
  useEventListener(document, ['selectstart', 'dragstart'], (e: Event) => {
    if (!store.isIdle() || scrub) e.preventDefault()
  }, { capture: true })

  return { onAreaMouseDown, pending, held }
}
