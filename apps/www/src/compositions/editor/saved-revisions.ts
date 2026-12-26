/**
 * The tab's record of each draft's last saved revision, and whether a save of it is still
 * unanswered. It lets a page that is handed an older copy of a draft (Next's back/forward cache,
 * or a reload that read the draft before the save sent on hide landed) wait for the newer one
 * instead of showing old text.
 *
 * It holds draft ids, revision numbers and one flag each. Never content. The working copy is in
 * memory and is mirrored to `sessionStorage` under one key, so it outlives a reload of the tab but
 * not the tab. A browser without storage, or one that refuses it, keeps the record in memory only.
 */

export interface SavedRevision {
  /** The highest revision this tab has seen confirmed */
  revision: number
  /** A save was sent and its answer has not been seen */
  unsettled: boolean
}

/** The part of `Storage` the record uses. */
export interface RecordStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface SavedRevisions {
  get(id: string): SavedRevision | undefined
  /**
   * A save of `id` built on `baseRevision` was sent: its outcome is unknown until `settle`. The
   * base is kept as the revision the tab knows (when higher), so a later page waits for a copy
   * newer than it even when the page that sent the save never recorded the draft's load.
   */
  markUnsettled(id: string, baseRevision?: number): void
  /** A save of `id` was answered: at `revision` when it was saved, or refused with none */
  settle(id: string, revision?: number): void
  /** The page loaded `id` at `revision` from the server: that is now what this tab knows */
  reset(id: string, revision: number): void
  subscribe(listener: () => void): () => void
}

export const SAVED_REVISIONS_KEY = 'hux:draft-revisions'
/** The most drafts the record keeps; the least recently written go first */
export const SAVED_REVISIONS_LIMIT = 50

const ID_MAX_LENGTH = 64

type StoredEntry = [id: string, revision: number, unsettled: 0 | 1]

function isStoredEntry(value: unknown): value is StoredEntry {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    typeof value[0] === 'string' &&
    value[0].length > 0 &&
    value[0].length <= ID_MAX_LENGTH &&
    Number.isSafeInteger(value[1]) &&
    (value[1] as number) >= 0 &&
    (value[2] === 0 || value[2] === 1)
  )
}

function readStored(storage: RecordStorage | null): Map<string, SavedRevision> {
  const entries = new Map<string, SavedRevision>()
  if (!storage) return entries

  try {
    const text = storage.getItem(SAVED_REVISIONS_KEY)
    if (!text) return entries
    const parsed: unknown = JSON.parse(text)
    if (!Array.isArray(parsed)) return entries
    for (const value of parsed.slice(-SAVED_REVISIONS_LIMIT)) {
      if (!isStoredEntry(value)) continue
      entries.set(value[0], { revision: value[1], unsettled: value[2] === 1 })
    }
  } catch {
    // Unreadable or refused storage: start from an empty record.
  }

  return entries
}

/** `sessionStorage`, or null when the browser has none or refuses access to it. */
function sessionStorageOrNull(): RecordStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

/**
 * A record backed by `storage`. Pass `null` for memory only. Without an argument it uses the
 * browser's `sessionStorage` when there is one.
 */
export function createSavedRevisions(
  storage: RecordStorage | null = sessionStorageOrNull(),
): SavedRevisions {
  const entries = readStored(storage)
  const listeners = new Set<() => void>()

  function write(id: string, entry: SavedRevision) {
    // Re-inserting moves the id to the end: the map's order is the order of last writes.
    entries.delete(id)
    entries.set(id, entry)
    while (entries.size > SAVED_REVISIONS_LIMIT) {
      const oldest = entries.keys().next()
      if (oldest.done) break
      entries.delete(oldest.value)
    }

    if (storage) {
      const stored: StoredEntry[] = [...entries].map(([key, value]) => [
        key,
        value.revision,
        value.unsettled ? 1 : 0,
      ])
      try {
        storage.setItem(SAVED_REVISIONS_KEY, JSON.stringify(stored))
      } catch {
        // A full or refused storage leaves the record in memory only.
      }
    }

    for (const listener of listeners) listener()
  }

  return {
    get(id) {
      const entry = entries.get(id)
      return entry ? { ...entry } : undefined
    },
    markUnsettled(id, baseRevision = 0) {
      write(id, {
        revision: Math.max(entries.get(id)?.revision ?? 0, baseRevision),
        unsettled: true,
      })
    },
    settle(id, revision) {
      const known = entries.get(id)?.revision ?? 0
      write(id, { revision: Math.max(known, revision ?? 0), unsettled: false })
    },
    reset(id, revision) {
      write(id, { revision, unsettled: false })
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

let tabRecord: SavedRevisions | undefined

/**
 * The record of this tab, made on first use. On the server there is no tab: each call gets a new
 * record in memory, never kept in the module, so no two requests can share one.
 */
export function getSavedRevisions(): SavedRevisions {
  if (typeof window === 'undefined') return createSavedRevisions(null)
  tabRecord ??= createSavedRevisions()
  return tabRecord
}

/**
 * How long a page waits for a newer copy than the one it was handed, as the delays before each
 * read again (three reads, the last sent 2 s in), then `STALE_COPY_ANSWER_WAIT_MS` for the last
 * read's answer. At most 3 s in all, whoever would settle the record: after a reload no queue in
 * the page will ever settle it, and a save that keeps failing after the author left may never.
 */
export const STALE_COPY_READ_DELAYS_MS = [400, 600, 1_000] as const

/**
 * How long a page waits for the answer to its last read again (`router.refresh` gives no promise
 * to wait on). The wait ends early when the answer comes, so a newer copy it brings is loaded.
 */
export const STALE_COPY_ANSWER_WAIT_MS = 1_000

export type CopyDecision =
  /** Load the copy */
  | { kind: 'load' }
  /** Do not load it yet: read the draft again after `delayMs` */
  | { kind: 'read-again'; delayMs: number }
  /** The last read is sent: wait for its answer, at most `delayMs`, with no read after it */
  | { kind: 'await-answer'; delayMs: number }
  /** The bound has passed: load what the server has, and make it what the tab knows */
  | { kind: 'load-and-reset' }

/**
 * Whether a page may load a server copy of a draft at `copyRevision` (0 when the server holds no
 * row), given the tab's record of it, how many times it has read the draft again already, and
 * whether the last read has been answered (or its wait has ended).
 *
 * - No record, or a settled record the copy is not older than: load.
 * - An unsettled record: only a copy newer than the recorded revision can hold the unanswered save.
 * - Otherwise read again, at most `STALE_COPY_READ_DELAYS_MS.length` times, wait for the last
 *   read's answer, then load anyway.
 */
export function decideCopy(
  record: SavedRevision | undefined,
  copyRevision: number,
  readsSoFar: number,
  lastAnswered = false,
): CopyDecision {
  if (!record) return { kind: 'load' }
  if (!record.unsettled && copyRevision >= record.revision) return { kind: 'load' }
  if (record.unsettled && copyRevision > record.revision) return { kind: 'load-and-reset' }

  const delayMs = STALE_COPY_READ_DELAYS_MS[readsSoFar]
  if (delayMs !== undefined) return { kind: 'read-again', delayMs }
  if (!lastAnswered) return { kind: 'await-answer', delayMs: STALE_COPY_ANSWER_WAIT_MS }
  return { kind: 'load-and-reset' }
}
