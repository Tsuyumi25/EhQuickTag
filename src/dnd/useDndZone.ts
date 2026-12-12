import { computed, onBeforeUnmount, shallowRef, toRaw, watch, watchEffect, type ComputedRef, type Ref } from 'vue'
import { dndzone, type DndZoneAction } from './vendor/svelte-dnd-action/pointerAction.js'
import { SHADOW_ITEM_MARKER_PROPERTY_NAME, TRIGGERS, type Trigger } from './vendor/svelte-dnd-action/constants.js'
import { svelteNodeClone } from './vendor/svelte-dnd-action/helpers/svelteNodeClone.js'

const FLIP_MS = 150

export interface DndEntry<T> {
  readonly id: string
  readonly item: T
  readonly [SHADOW_ITEM_MARKER_PROPERTY_NAME]?: boolean
}

export interface DndZoneOptions<T extends object> {
  /** The reactive array the zone renders; it is spliced in place on drop unless `move` / `remove` / `insert` take over */
  list: () => T[]
  /** Zones exchange items only with zones of the same type */
  type: string
  /** 'clone' leaves the item where it was; false makes the zone a drop target only */
  pull?: 'move' | 'clone' | false
  /** false refuses items from other zones */
  put?: boolean
  /** false keeps the order of this zone fixed; items can still leave it */
  sort?: boolean
  /** Asked once per drag, before the item can enter this zone from another one; `from` is the zone element it left */
  accepts?: (item: object, from: HTMLElement | null) => boolean
  /** What the item becomes when it lands in another zone */
  convert?: (item: T) => object
  move?: (from: number, to: number) => void
  remove?: (item: T, index: number) => void
  insert?: (item: T, index: number) => void
  disabled?: () => boolean
  handle?: string
  filter?: string
  /** false keeps the floating copy in its own shape over this zone, for drop areas whose shadow is not meant to be seen */
  morph?: boolean
  /** Keys items by content instead of by object, for lists that hand out fresh objects on every render */
  key?: (item: T) => string
}

interface Zone {
  readonly pull: 'move' | 'clone' | false
  readonly el: Ref<HTMLElement | null>
  list(): object[]
  convert?(item: object): object
  remove?(item: object, index: number): void
}

interface DragSession {
  readonly item: object
  /** What lands in another zone; target zones render it as the shadow, so the preview already has the target's shape */
  readonly landed: object
  readonly entryId: string
  readonly from: Zone
  readonly fromIndex: number
}

interface DndEventDetail<T> {
  items: DndEntry<T>[]
  info: { trigger: Trigger, id: string }
}

let nextId = 0
const ids = new WeakMap<object, string>()

// Key 跟著物件本身走，內容一樣的兩顆按鈕也是兩個 key。拖曳中 shadow 是 {...entry} 的新物件，
// 但它帶著 entry 的字串 id，所以放手換回原物件時 key 不變，Vue 不會在落位那一格重建元素
function idOf(item: object): string {
  const raw = toRaw(item)
  let id = ids.get(raw)
  if (!id) {
    id = `dnd-${++nextId}`
    ids.set(raw, id)
  }
  return id
}

const session = shallowRef<DragSession | null>(null)

/** True from the moment a drag starts until its drop is committed */
export const dndActive: ComputedRef<boolean> = computed(() => session.value !== null)

// 核心變形只抄外框的尺寸與顏色，裡面還是拿起來時那份內容；跟落點長得不一樣的東西（素材列拖進條件區）
// 文字會撐破變小的外框。內容與 class 也換成落點那一格的，子元素的樣式才對得上。
// 殘影所在的 zone 每次更新都會叫這裡，殘影還是同一個元素時內容不會變，不必重抄
const becameLike = new WeakMap<HTMLElement, Element>()
function becomeLike(dragged: HTMLElement, shadow: Element): void {
  if (becameLike.get(dragged) === shadow) return
  becameLike.set(dragged, shadow)
  const copy = svelteNodeClone(shadow)
  dragged.className = shadow.className
  dragged.replaceChildren(...copy.childNodes)
}

// 每個項目正在跑的讓位動畫；新的讓位從它當下的位置接著滑
const slides = new WeakMap<Element, Animation>()

export function useDndZone<T extends object>(
  el: Ref<HTMLElement | null>,
  options: DndZoneOptions<T>,
): { view: ComputedRef<DndEntry<T>[]> } {
  const pull = options.pull ?? 'move'
  const zone: Zone = {
    pull,
    el,
    list: options.list,
    convert: options.convert && (item => options.convert!(item as T)),
    remove: options.remove && ((item, index) => options.remove!(item as T, index)),
  }
  // 複製來源被拖走的那一格要換 key，按內容發 key 的清單換不了物件上的號碼，改記在這裡
  const renamed = new Map<string, string>()
  function entryId(item: T): string {
    if (!options.key) return idOf(item)
    const key = options.key(item)
    return renamed.get(key) ?? key
  }
  const dragView = shallowRef<DndEntry<T>[] | null>(null)
  const view = computed<DndEntry<T>[]>(() =>
    dragView.value ?? options.list().map(item => ({ id: entryId(item), item })))
  // 複製來源拖出去之後自己的清單維持原樣，之後回到自己身上的 consider 都不採用
  let keepOwnView = false

  // 拖曳經過的 zone 也改畫成拖曳中的樣子，但核心的 finalize 只送給落點與來源；
  // 拖曳一結束就每個 zone 都改回照資料畫，不然經過的清單會停在快照上，之後資料怎麼改畫面都不動
  watch(session, current => {
    if (current) return
    dragView.value = null
    keepOwnView = false
  })

  function acceptsCurrentDrag(): boolean {
    const current = session.value
    if (!current) return options.put !== false
    if (current.from === zone) return true
    if (options.put === false) return false
    return options.accepts?.(current.landed, current.from.el.value) ?? true
  }

  function onConsider(event: Event): void {
    const { items, info } = (event as CustomEvent<DndEventDetail<T>>).detail
    if (info.trigger === TRIGGERS.DRAG_STARTED) {
      const index = items.findIndex(entry => entry[SHADOW_ITEM_MARKER_PROPERTY_NAME])
      const entry = view.value[index]
      const landed = zone.convert ? zone.convert(entry.item) : entry.item
      // 轉換後的物件沿用被拖那一格的 key，放手時落點那個元素直接留用，不會重建
      if (landed !== entry.item) ids.set(toRaw(landed), entry.id)
      session.value = { item: entry.item, landed, entryId: entry.id, from: zone, fromIndex: index }
      if (pull === 'clone') {
        // 換掉原本的 key，Vue 才會把被拖的那個元素拿掉；核心要等它離開 DOM 才開始判定
        if (options.key) renamed.set(options.key(entry.item), `dnd-${++nextId}`)
        else ids.set(toRaw(entry.item), `dnd-${++nextId}`)
        dragView.value = view.value.map((other, i) => i === index ? { id: entryId(other.item), item: other.item } : other)
        keepOwnView = true
        return
      }
    }
    if (keepOwnView) return
    const current = session.value
    if (current && current.from !== zone) {
      dragView.value = items.map(entry =>
        entry[SHADOW_ITEM_MARKER_PROPERTY_NAME] ? { ...entry, item: current.landed as T } : entry)
      return
    }
    if (options.sort === false && current && info.trigger !== TRIGGERS.DRAGGED_LEFT && info.trigger !== TRIGGERS.DRAGGED_ENTERED_ANOTHER) {
      const shadow = items.find(entry => entry[SHADOW_ITEM_MARKER_PROPERTY_NAME])
      const rest = items.filter(entry => !entry[SHADOW_ITEM_MARKER_PROPERTY_NAME])
      if (shadow) rest.splice(current.fromIndex, 0, shadow)
      dragView.value = rest
      return
    }
    dragView.value = items
  }

  function onFinalize(event: Event): void {
    const { items, info } = (event as CustomEvent<DndEventDetail<T>>).detail
    const current = session.value
    // 放在沒有落點的地方就是取消：殘影雖然還停在最後經過的位置，清單照拖曳前的樣子放回去
    const committing = info.trigger !== TRIGGERS.DROPPED_INTO_ANOTHER && info.trigger !== TRIGGERS.DROPPED_OUTSIDE_OF_ANY
    if (current && committing) {
      const toIndex = items.findIndex(entry => entry.id === current.entryId)
      if (toIndex !== -1) commit(current, toIndex)
    }
    // 跨 zone 時目標先收到 finalize、來源最後收到，所以由來源收尾
    if (current?.from === zone) session.value = null
  }

  function commit(current: DragSession, toIndex: number): void {
    const from = current.from
    if (current.from === zone) {
      if (pull === 'clone' || options.sort === false || toIndex === current.fromIndex) return
      if (options.move) {
        options.move(current.fromIndex, toIndex)
        return
      }
      const list = options.list()
      const [moved] = list.splice(current.fromIndex, 1)
      list.splice(toIndex, 0, moved)
      return
    }
    const landed = current.landed as T
    if (from.pull !== 'clone') {
      if (from.remove) from.remove(current.item, current.fromIndex)
      else from.list().splice(current.fromIndex, 1)
    }
    if (options.insert) options.insert(landed, toIndex)
    else options.list().splice(toIndex, 0, landed)
  }

  let action: DndZoneAction | null = null
  let actionNode: HTMLElement | null = null

  function detach(): void {
    action?.destroy()
    actionNode?.removeEventListener('consider', onConsider)
    actionNode?.removeEventListener('finalize', onFinalize)
    action = null
    actionNode = null
  }

  watchEffect(() => {
    const node = el.value
    const zoneOptions = {
      items: view.value,
      type: options.type,
      flipDurationMs: FLIP_MS,
      dropAnimationDisabled: true,
      useCursorForDetection: true,
      dropTargetStyle: {},
      dragDisabled: pull === false || (options.disabled?.() ?? false),
      dropFromOthersDisabled: !acceptsCurrentDrag(),
      handle: options.handle,
      filter: options.filter,
      morphDisabled: options.morph === false,
      transformDraggedElement: options.morph === false
        ? undefined
        : (dragged: HTMLElement, _data: object, index: number) => {
            const shadow = node?.children[index]
            if (shadow) becomeLike(dragged, shadow)
          },
      // 複本的樣式靠祖先 class 決定（標籤列的按鈕外觀掛在 .eqt-tag-bar 上），
      // 掛到外面就會變回素面；標了 data-eqt-dnd-root 的區塊自己收留複本
      draggedElementRoot: node?.closest<HTMLElement>('[data-eqt-dnd-root]')
        ?? document.getElementById('eqt-app') ?? undefined,
    }
    if (node !== actionNode) {
      detach()
      if (!node) return
      node.addEventListener('consider', onConsider)
      node.addEventListener('finalize', onFinalize)
      action = dndzone(node, zoneOptions)
      actionNode = node
      return
    }
    action?.update(zoneOptions)
  }, { flush: 'post' })

  // FLIP：只在拖曳中補讓位動畫。開始前量的是畫面上的位置（含進行中的動畫），
  // 取消舊動畫後再量版面位置，所以讓位被打斷時是從當下的位置接著滑，不會跳。
  // 取消、量位置、起動畫各自整批做：交錯著做的話每個項目都會逼瀏覽器重排一次。
  // 要取消的動畫自己記著：getAnimations() 每叫一次都會逼瀏覽器先把樣式算到最新
  let before: Map<Element, DOMRect> | null = null
  watch(view, () => {
    const node = el.value
    before = node && session.value ? new Map([...node.children].map(child => [child, child.getBoundingClientRect()])) : null
  }, { flush: 'pre' })
  watch(view, () => {
    const node = el.value
    const previous = before
    before = null
    if (!node || !previous) return
    const moved = [...node.children].filter(child => previous.has(child))
    for (const child of moved) slides.get(child)?.cancel()
    const shifts = moved.map(child => {
      const old = previous.get(child)!
      const now = child.getBoundingClientRect()
      return { child, dx: old.left - now.left, dy: old.top - now.top }
    })
    for (const { child, dx, dy } of shifts) {
      if (!dx && !dy) continue
      slides.set(child, child.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: FLIP_MS, easing: 'ease' }))
    }
  }, { flush: 'post' })

  onBeforeUnmount(() => {
    detach()
    // 拖曳中來源被拆掉（例如按 Esc 關掉規則頁），核心放開時送來的 finalize 已經沒人收，在這裡收尾
    if (session.value?.from === zone) session.value = null
  })

  return { view }
}
