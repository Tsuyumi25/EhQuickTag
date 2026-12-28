// /mytags host：偵測頁面 → 讀標籤列 → 遮蔽原生 UI → inject anchor。
//
// ⚠️ 頁面上只有「當前選中那一組」的標籤，但 EH 計分時是把所有啟用中的標籤集
// 當成合併成一組來算（見 ehwiki My Tags 的 Quirks 一節）。所以面板要拿到正確
// 的分數，必須另外把其他組抓回來。
//
// ⭐ 遮蔽原生 UI 之後，原生輸入框就沒有人會去動了——它們的值等同「已存值」。
// 使用者的編輯住在我們自己的 pending 裡，兩者比對就知道有什麼還沒套用。

import { parseCredentials, postForm, postMassAction, type ApiCredentials } from '@/services/mytags/mytagsApi'
import { createPageContext } from '@/composables/createPageContext'
import { createAnchor } from '@/utils/createAnchor'

/** 一組的容量。Gold Star+ 可開 10 組，每組都是這個數 */
export const TAGSET_CAPACITY = 100

export interface MyTagRow {
  /** EH 的 tagid。setusertag 用它定位，跨標籤集唯一 */
  id: number
  full: string
  weight: number
  hidden: boolean
  watch: boolean
  color: string
  /** 這個標籤住在哪一組（標籤集的 value） */
  tagSet: string
}

export interface TagSetRef {
  value: string
  name: string
  selected: boolean
  /** 已用格數。當前組數得出來，其他組從 #usertag_target 的括號讀 */
  used: number | null
}

/** 標籤集選單共用的寫法：「名稱 (已用/容量)」，還不知道用了幾格就只寫名稱 */
export function tagSetLabel(set: Pick<TagSetRef, 'name' | 'used'>): string {
  return set.used === null ? set.name : `${set.name} (${set.used}/${TAGSET_CAPACITY})`
}

export interface TagSetSnapshot {
  value: string
  name: string
  enabled: boolean
  /** 這一組的預設顏色。組裡沒自己設色的標籤會繼承它 */
  defaultColor: string
  rows: MyTagRow[]
}

export interface EhMyTagsHost {
  anchor: HTMLElement
  /** 當前選中的標籤集 */
  currentSet: string
  /** 下拉選單裡的所有標籤集 */
  tagSets: TagSetRef[]
  /** 當前這組有沒有啟用；沒啟用的組不進計分 */
  enabled: boolean
  /** 當前組的預設顏色 */
  defaultColor: string
  readRows(): MyTagRow[]
  /** 蓋住原生 UI。DOM 留在文件裡（display:none），寫入路徑還要靠它 */
  coverNative(on: boolean): void
  /** 將 EH 原生 #nb / #lb 節點借給 E站頂部欄，保留 identity 與 handler。 */
  mountEhTopbar(target: HTMLElement): void
  /** 將 #nb / #lb 放回各自在 EH 文件裡的原位置。 */
  restoreEhTopbar(): void
  /** 會讓整頁刷新——呼叫前 pending 必須先落地 */
  switchSet(value: string): void
  /**
   * 新增到 `tagSet`，不刷新。回傳那一組的最新標籤列，null 代表沒送成功；
   * 送成功不代表 EH 收下了，呼叫端要自己從回傳的列確認。
   */
  createTag(tagSet: string, input: NewTagInput): Promise<MyTagRow[] | null>
  /**
   * 刪除 / 搬移。`tagSet` 是這批 tagid 所屬的組，不是當前組——表單認的是 URL 上的
   * `?tagset=`，所以任何一組都動得了，也不刷新。
   *
   * 回傳來源組的完整標籤列，null 代表回應無效。仍在列內的 id 尚未完成操作，
   * 呼叫端須保留這些標籤的草稿。
   */
  deleteTags(ids: number[], tagSet: string): Promise<MyTagRow[] | null>
  moveTags(ids: number[], targetSet: string, tagSet: string): Promise<MyTagRow[] | null>
  /** 綁在容器上的事件委派，回傳解除函式 */
  onChange(fn: () => void): () => void
}

export interface NewTagInput {
  full: string
  weight: number
  hidden: boolean
  watch: boolean
  color: string
}

/** 標籤集選單的選項文字長成「名稱 (34)」：#usertag_target 跟 #tagset_outer 都是 */
const SET_USED = /\((\d+)\)\s*$/

function el<T extends HTMLElement>(root: Document, id: string): T | null {
  return root.getElementById(id) as T | null
}

/** 從一份 /mytags 文件（當前頁或 fetch 回來的）解析出標籤列 */
export function parseTagRows(doc: Document | HTMLElement, tagSet: string): MyTagRow[] {
  const rows: MyTagRow[] = []
  const outer = doc.querySelector('#usertags_outer')
  if (!outer) return rows
  const root = (doc instanceof Document ? doc : doc.ownerDocument)!

  for (const preview of outer.querySelectorAll<HTMLElement>('[id^="tagpreview_"]')) {
    const raw = preview.id.slice('tagpreview_'.length)
    // usertag_0 是「新增標籤」那一列的空白輸入框，不是真的標籤
    if (raw === '0') continue
    const full = preview.title
    if (!full) continue

    const weightEl = el<HTMLInputElement>(root, `tagweight_${raw}`)
    if (!weightEl) continue
    // EH 的 handler 同樣用 parseInt；跟著它解析，畫面與原生預覽會採用同一個整數。
    const weight = parseInt(weightEl.value, 10)
    if (Number.isNaN(weight)) continue
    rows.push({
      id: Number(raw),
      full,
      weight,
      hidden: el<HTMLInputElement>(root, `taghide_${raw}`)?.checked ?? false,
      watch: el<HTMLInputElement>(root, `tagwatch_${raw}`)?.checked ?? false,
      color: el<HTMLInputElement>(root, `tagcolor_${raw}`)?.value ?? '',
      tagSet,
    })
  }
  return rows
}

export interface Thresholds {
  /** Tag Filtering Threshold：加總低於它就被軟過濾掉。範圍 -9999 ~ 0 */
  filter: number | null
}

/** ⚠️ 路徑帶 `.php`。不帶的 `/uconfig` 是 404，而 404 只會讓門檻靜默變成 null */
const UCONFIG = '/uconfig.php'

/** EH 一直不回應時當成讀不到，不能讓畫面永遠停在讀取中 */
const READ_TIMEOUT_MS = 20_000

/** `ft` 這個 id 找不到時，退回從欄位周圍的文字撈 */
function findThreshold(doc: Document, id: string, label: RegExp): number | null {
  const byId = doc.querySelector<HTMLInputElement>(`#${id}`)
  const guess = byId ?? [...doc.querySelectorAll<HTMLInputElement>('input[type="text"], input[type="number"]')]
    .find((el) => label.test(el.closest('div, tr, p')?.textContent ?? ''))
  const raw = guess?.value.trim()
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

/**
 * 門檻住在設定頁而不是 /mytags，只能另外抓。抓不到回傳 null——那時候寧可讓使用者
 * 自己填，也不要拿預設值算出一份看起來很篤定的錯誤試算
 */
export async function fetchThresholds(): Promise<Thresholds> {
  try {
    const res = await fetch(UCONFIG, { credentials: 'same-origin', signal: AbortSignal.timeout(READ_TIMEOUT_MS) })
    if (!res.ok) return { filter: null }
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
    return { filter: findThreshold(doc, 'ft', /filter/i) }
  } catch { return { filter: null } }
}

/** 未登入時 EH 以 302 把 /mytags 導去登入頁，fetch 跟完轉址後拿到的是登入表單 */
const SIGNED_OUT_PATH = '/bounce_login.php'

async function fetchMyTagsDoc(url: string): Promise<Document | 'signed-out' | null> {
  try {
    const res = await fetch(url, { credentials: 'same-origin', signal: AbortSignal.timeout(READ_TIMEOUT_MS) })
    if (!res.ok) return null
    if (new URL(res.url, location.href).pathname === SIGNED_OUT_PATH) return 'signed-out'
    return new DOMParser().parseFromString(await res.text(), 'text/html')
  } catch { return null }
}

export function parseTagSetSnapshot(doc: Document, value: string): TagSetSnapshot | null {
  if (!doc.querySelector('#usertag_form') || !doc.querySelector('#usertags_outer')) return null
  const sel = doc.querySelector<HTMLOptionElement>('#tagset_outer option[selected]')
  return {
    value,
    name: sel?.textContent?.replace(SET_USED, '').trim() ?? value,
    enabled: doc.querySelector<HTMLInputElement>('#tagset_enable')?.checked ?? true,
    defaultColor: doc.querySelector<HTMLInputElement>('#tagcolor')?.value ?? '',
    rows: parseTagRows(doc, value),
  }
}

/** 抓另一組標籤集的頁面。回傳 null 代表抓失敗 */
export async function fetchTagSet(value: string): Promise<TagSetSnapshot | null> {
  const doc = await fetchMyTagsDoc(`/mytags?tagset=${encodeURIComponent(value)}`)
  return doc instanceof Document ? parseTagSetSnapshot(doc, value) : null
}

export interface TagSetIndex {
  /** 標籤集在下拉選單裡的順序 */
  order: string[]
  current: TagSetSnapshot
  /** 這份文件的新增表單；送去哪一組由 URL 決定，見 submitNewTag */
  form: HTMLFormElement
  /** 這份文件 inline script 裡的 API 憑證；沒有全域變數可讀的頁面（列表頁）靠它寫回 */
  credentials: ApiCredentials | null
}

/** `'signed-out'` 代表沒有登入、根本沒有 My Tags；null 代表抓失敗 */
export async function fetchTagSetIndex(): Promise<TagSetIndex | 'signed-out' | null> {
  const doc = await fetchMyTagsDoc('/mytags')
  if (doc === null || doc === 'signed-out') return doc
  const options = [...doc.querySelectorAll<HTMLOptionElement>('#tagset_outer select option')]
  const current = doc.querySelector<HTMLOptionElement>('#tagset_outer option[selected]')?.value
    ?? options[0]?.value ?? '1'
  const set = parseTagSetSnapshot(doc, current)
  const form = doc.querySelector<HTMLFormElement>('#usertag_form')
  if (!set || !form) return null
  return {
    order: options.length ? options.map((o) => o.value) : [current],
    current: set,
    form,
    credentials: parseCredentials(
      [...doc.querySelectorAll('script:not([src])')].map((s) => s.textContent ?? '').join('\n'),
    ),
  }
}

/**
 * 照原生表單新增一個標籤到 `tagSet`，不刷新。`form` 可以是當前頁的，也可以是 fetch
 * 回來那份文件裡的——目標組看 URL 上的 `?tagset=`，表單裡其他組的列不影響這次新增。
 * 回傳那一組的最新標籤列，null 代表沒送成功；送成功不代表 EH 收下了，要從回傳的列確認。
 */
export async function submitNewTag(
  form: HTMLFormElement,
  tagSet: string,
  input: NewTagInput,
): Promise<MyTagRow[] | null> {
  // 新增列的欄位照 name 找：真實 /mytags 上它們叫 tagname_new / tagweight_new / tagcolor_new /
  // taghide_new / tagwatch_new，既有標籤那幾列的同類欄位沒有 name，FormData 不會把它們帶上
  const field = (name: string) => form.querySelector<HTMLInputElement>(`[name="${name}"]`)
  const name = field('tagname_new')
  const action = field('usertag_action')
  if (!name || !action) return null
  name.value = input.full
  const w = field('tagweight_new')
  if (w) w.value = String(input.weight)
  const c = field('tagcolor_new')
  if (c) c.value = input.color
  const h = field('taghide_new')
  if (h) h.checked = input.hidden
  const t = field('tagwatch_new')
  if (t) t.checked = input.watch
  action.value = 'add'
  // 其餘欄位照原生表單序列化，送出的內容就跟 form.submit() 一樣，差別只在由我們讀回應、
  // 而不是讓瀏覽器換頁
  const fields = [...new FormData(form)].flatMap(([k, v]): [string, string][] =>
    typeof v === 'string' ? [[k, v]] : [])
  const res = await postForm(tagSet, fields)
  return res ? parseTagSetSnapshot(res, tagSet)?.rows ?? null : null
}

/**
 * 刪除（`target` 是 `0`）或搬移到 `target`。`tagSet` 是這批 tagid 所屬的組。
 * 回傳來源組的完整標籤列，null 代表回應無效；仍在列內的 id 就是沒處理到的。
 */
export async function submitMassAction(
  ids: number[],
  target: string,
  tagSet: string,
): Promise<MyTagRow[] | null> {
  if (!ids.length) return null
  const doc = await postMassAction(tagSet, ids, target)
  if (!doc) return null
  // 缺少標籤集結構的回應不能當成空集合，否則呼叫端會誤認所有來源標籤都已移除。
  const snapshot = parseTagSetSnapshot(doc, tagSet)
  if (!snapshot) return null
  const shown = doc.querySelector<HTMLOptionElement>('#tagset_outer option[selected]')?.value
  if (shown !== undefined && shown !== tagSet) return null
  return snapshot.rows
}

/** `change_tagset` 的規則：第一組不帶參數 */
export function tagSetUrl(value: string): string {
  const url = new URL('/mytags', location.origin)
  if (Number(value) > 1) url.searchParams.set('tagset', value)
  url.hash = location.hash
  return url.href
}

function setupEhMyTagsHost(): EhMyTagsHost | null {
  if (location.pathname !== '/mytags') return null
  const form = document.querySelector<HTMLFormElement>('#usertag_form')
  const outer = document.querySelector<HTMLElement>('#usertags_outer')
  if (!form || !outer) return null

  // EH 的標籤集管理共用 #tagset_form，並以 #tagset_action 的
  // update / rename / create / delete 值分派；MyTags 目前只提供 EhQuickTag 全局設定入口。
  const options = [...document.querySelectorAll<HTMLOptionElement>('#tagset_outer select option')]
  const currentSet = options.find((o) => o.selected)?.value ?? '1'

  // ⚠️ #usertag_target 只列「其他組」，當前組不在裡面——所以當前組的已用格數只能
  // 自己數列
  const used = new Map<string, number>()
  for (const o of document.querySelectorAll<HTMLOptionElement>('#usertag_target option')) {
    if (o.value === '0') continue          // 「Delete Selected」不是標籤集
    const n = SET_USED.exec(o.textContent ?? '')
    if (n) used.set(o.value, Number(n[1]))
  }
  used.set(currentSet, outer.querySelectorAll('[id^="usertag_"]').length - 1)

  const tagSets: TagSetRef[] = options.map((o) => ({
    value: o.value,
    name: (o.textContent ?? o.value).replace(SET_USED, '').trim(),
    selected: o.value === currentSet,
    used: used.get(o.value) ?? null,
  }))

  // #nb / #lb 共同構成 E站頂部欄，兩者含 EH 自己的連結與 inline handler；移動原節點
  // 才能保留黑箱行為與現場狀態。comment marker 記住兩者各自的精確原位。
  const topbarHomes = ['nb', 'lb'].flatMap((id) => {
    const node = document.getElementById(id)
    if (!node) return []
    const marker = document.createComment(`eqt-${id}-home`)
    node.before(marker)
    return [{ node, marker }]
  })

  const anchor = createAnchor('eqt-mytags-anchor')
  // ⚠️ #outer 是整頁的外框，跟上面那個 #usertags_outer（標籤列容器）是不同的東西
  const pageBox = document.querySelector('#outer')
  if (pageBox) pageBox.after(anchor)
  else form.after(anchor)

  return {
    anchor,
    currentSet,
    tagSets,
    enabled: document.querySelector<HTMLInputElement>('#tagset_enable')?.checked ?? true,
    defaultColor: document.querySelector<HTMLInputElement>('#tagcolor')?.value ?? '',
    readRows: () => parseTagRows(document, currentSet),

    coverNative(on) {
      // ⚠️ 藏的是 #outer 整個，不是裡面那兩張表單——#outer 本身就是 .stuffbox，
      // 只藏表單的話那個帶邊框的空殼會留在畫面上。
      // display:none 而不是搬走：新增還要從這張表單序列化欄位，
      // FormData 和 getElementById 對隱藏的節點照樣有效
      const box = pageBox ?? form
      if (box instanceof HTMLElement) box.style.display = on ? 'none' : ''
    },

    mountEhTopbar(target) {
      for (const { node } of topbarHomes) target.appendChild(node)
    },

    restoreEhTopbar() {
      for (const { node, marker } of topbarHomes) {
        marker.parentNode?.insertBefore(node, marker.nextSibling)
      }
    },

    switchSet(value) { location.href = tagSetUrl(value) },

    createTag(tagSet, input) { return submitNewTag(form, tagSet, input) },
    deleteTags(ids, tagSet) { return submitMassAction(ids, '0', tagSet) },   // 0 = Delete Selected
    moveTags(ids, targetSet, tagSet) { return submitMassAction(ids, targetSet, tagSet) },


    onChange(fn) {
      // 事件委派掛在 outer 上：EH 自己的 oninput handler 也在同一批 element 上，
      // 各自獨立不互相干擾
      const handler = (): void => fn()
      outer.addEventListener('input', handler)
      outer.addEventListener('change', handler)
      return () => {
        outer.removeEventListener('input', handler)
        outer.removeEventListener('change', handler)
      }
    },
  }
}

export const useEhMyTagsHost = createPageContext(setupEhMyTagsHost)
