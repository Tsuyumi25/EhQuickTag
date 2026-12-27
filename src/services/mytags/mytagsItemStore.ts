// 遷移只寫不可變的 base，後續編輯與刪除墓碑寫 live，避免較慢的遷移覆蓋新資料。

import { cacheDelete, cacheGet, cacheKeys, cacheSet } from '@/services/gmStorage'

const ITEM_SCHEMA = 2

export function itemNamespace(prefix: string): { live: string; base: string } {
  return { live: `${prefix}:`, base: `${prefix}_base:` }
}

export function encodeItem(value: unknown): string {
  return JSON.stringify({ schema: ITEM_SCHEMA, value })
}

/** 刪掉的、壞的、不合格的都是 null */
export function decodeItem<T>(raw: string | null, parse: (value: unknown) => T | null): T | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as ItemRecord
    if (parsed.schema !== ITEM_SCHEMA || parsed.deleted === true) return null
    return parse(parsed.value)
  } catch {
    return null
  }
}

/** 舊版整份表。schema 對不上的不一定是垃圾，也可能是更新版寫的：回 null，看不懂就別動它 */
export function decodeTable<T>(
  raw: string,
  schema: number,
  field: string,
  parse: (value: unknown) => T | null,
): [string, T][] | null {
  let parsed: { schema?: number } & Record<string, unknown>
  try {
    parsed = JSON.parse(raw) as { schema?: number } & Record<string, unknown>
  } catch {
    return null
  }
  if (parsed?.schema !== schema) return null
  const table = parsed[field]
  if (!table || typeof table !== 'object' || Array.isArray(table)) return []
  const out: [string, T][] = []
  for (const [id, value] of Object.entries(table as Record<string, unknown>)) {
    const item = parse(value)
    if (item !== null) out.push([id, item])
  }
  return out
}

export interface ItemStoreSpec<T> {
  prefix: string
  /** 舊版整份表的 key */
  legacyKey: string
  /** 舊版整份表裡裝資料的欄位名 */
  legacyField: string
  legacySchema: number
  /** 驗證單筆；不合格的回 null，該筆被丟掉但不影響其他筆 */
  parse: (value: unknown) => T | null
}

/** 存檔來源的 key 可能是 number（tagid）或 string（gid） */
export type ItemMap<T> = Record<string, T> | Record<number, T>

export interface ItemStore<T> {
  load: () => Promise<Record<string, T>>
  /** 只寫這個 instance 上次成功存檔之後改動的那幾筆 */
  save: (next: ItemMap<T>) => Promise<void>
}

interface ItemRecord {
  schema?: number
  value?: unknown
  deleted?: boolean
}

export function createItemStore<T>(spec: ItemStoreSpec<T>): ItemStore<T> {
  const { live, base } = itemNamespace(spec.prefix)
  const tombstone = JSON.stringify({ schema: ITEM_SCHEMA, deleted: true })
  let tail: Promise<unknown> = Promise.resolve()
  /** 上次確定寫進 storage 的內容。寫失敗就不更新，下次存檔自然會再送一次 */
  let saved = new Map<string, string>()
  /** 有 `_base:` 影子、刪除時得寫墓碑的 id */
  let shadowed = new Set<string>()

  async function migrate(): Promise<void> {
    const raw = await cacheGet(spec.legacyKey)
    if (!raw) return
    const entries = decodeTable(raw, spec.legacySchema, spec.legacyField, spec.parse)
    if (entries === null) return
    await Promise.all(entries.map(([id, value]) => cacheSet(`${base}${id}`, encodeItem(value))))
    await cacheDelete(spec.legacyKey)
  }

  async function read(): Promise<Record<string, T>> {
    const [baseKeys, liveKeys] = await Promise.all([cacheKeys(base), cacheKeys(live)])
    const out: Record<string, T> = {}
    shadowed = new Set(baseKeys.map((key) => key.slice(base.length)))

    const migrated = await Promise.all(baseKeys.map(async (key) => [
      key.slice(base.length),
      decodeItem(await cacheGet(key), spec.parse),
    ] as const))
    for (const [id, value] of migrated) if (value !== null) out[id] = value

    const current = await Promise.all(liveKeys.map(async (key) => [
      key.slice(live.length),
      decodeItem(await cacheGet(key), spec.parse),
    ] as const))
    // live 讀不出來就當這筆沒了，不退回 `_base:` 的舊值：刪掉的東西不該復活
    for (const [id, value] of current) {
      if (value === null) delete out[id]
      else out[id] = value
    }

    saved = new Map(Object.entries(out).map(([id, value]) => [id, encodeItem(value)]))
    return out
  }

  async function write(wanted: Map<string, string>): Promise<void> {
    const tasks: (() => Promise<void>)[] = []
    for (const [id, next] of wanted) {
      if (saved.get(id) === next) continue
      tasks.push(async () => {
        await cacheSet(`${live}${id}`, next)
        saved.set(id, next)
      })
    }
    for (const id of saved.keys()) {
      if (wanted.has(id)) continue
      tasks.push(async () => {
        if (shadowed.has(id)) await cacheSet(`${live}${id}`, tombstone)
        else await cacheDelete(`${live}${id}`)
        saved.delete(id)
      })
    }
    const results = await Promise.allSettled(tasks.map((task) => task()))
    const failed = results.filter((result) => result.status === 'rejected')
    if (failed.length) {
      throw new AggregateError(
        failed.map((result) => result.reason),
        `${spec.prefix}: ${failed.length} item(s) failed to save`,
      )
    }
  }

  function queue<R>(task: () => Promise<R>): Promise<R> {
    const next = tail.then(task, task)
    tail = next.catch(() => {})
    return next
  }

  return {
    load: () => queue(async () => {
      await migrate()
      return read()
    }),
    save(next: ItemMap<T>): Promise<void> {
      // 呼叫端手上那份還會繼續被改，排隊前先定格
      const entries = Object.entries(next as Record<string, T>)
      const wanted = new Map(entries.map(([id, value]) => [id, encodeItem(value)]))
      return queue(() => write(wanted))
    },
  }
}
