/**
 * The recovery copy of a draft (#73): what the browser holds of a draft the server may not, in
 * IndexedDB, one copy per account and draft. No React here. The database is opened with an
 * injected `IDBFactory` (the browser's, or a test's `fake-indexeddb`); with none, or one that
 * refuses, every call answers as if there were no copy and nothing is written.
 *
 * A copy is untrusted input: an older page may have written it, it may be cut short or edited. Every
 * read checks it (`parseCopy`) before anything uses it; one that fails is removed. A copy written by
 * a newer version of the page is left alone: not used, not removed, not replaced.
 *
 * See "Recovery copy" in `docs/internal/drafts.md`.
 */
import {
  MEDIA_LIMIT,
  SUBTITLE_MAX_LENGTH,
  TAG_LIMIT,
  TITLE_MAX_LENGTH,
  isOpenableBody,
} from '@hux/content'

import z from 'zod'

import type { SaveRequest } from './draft-save-queue'
import { DRAFT_SAVE_BODY_LIMITS, type SavedBody, jsonEqual, toSavedBody } from './saved-body'
import type {
  SaveChanges,
  SavedFieldName,
  SavedFields,
  SavedFieldsWithoutBody,
} from './saved-fields'

/** The version of the copy's shape this page writes and reads. */
export const COPY_VERSION = 1
/** The most copies one account keeps in this browser; the oldest written goes first. */
export const COPY_LIMIT = 25
/** A copy older than this is removed, whichever account wrote it. */
export const COPY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000

const DATABASE = 'hux-drafts'
const DATABASE_VERSION = 1
const STORE = 'copies'
/** `[userId, writtenAt]`: one account's copies, oldest first */
const BY_ACCOUNT = 'byAccount'
/** `writtenAt`: every account's copies, oldest first */
const BY_AGE = 'byAge'

/** The largest revision the server's column holds. */
const REVISION_MAX = 2_147_483_647
/** The longest raw tag the server reads (`packages/trpc`'s draft input). */
const RAW_TAG_MAX_LENGTH = 200

/** What the module needs of IndexedDB. */
export interface CopyBackend {
  factory: IDBFactory
  keyRange: typeof IDBKeyRange
}

/** The browser's IndexedDB, or `null` where there is none or it may not be used. */
export function browserCopyBackend(): CopyBackend | null {
  try {
    if (typeof indexedDB === 'undefined' || typeof IDBKeyRange === 'undefined') return null
    return { factory: indexedDB, keyRange: IDBKeyRange }
  } catch {
    // Reading `indexedDB` throws where storage is blocked for the page.
    return null
  }
}

type FieldName = Exclude<SavedFieldName, 'body'>

const Ulid = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/)

/**
 * One line per saved field other than the body. A field added to `SAVED_FIELDS` does not compile
 * until it has its line here. The bounds are the server's raw input bounds: the copy is checked so
 * that the page keeps working, and the server checks every save again.
 */
const FIELD_SCHEMAS: { [K in FieldName]: z.ZodType<SavedFields[K]> } = {
  type: z.enum(['post', 'article']),
  title: z.string().max(TITLE_MAX_LENGTH * 4),
  subtitle: z.string().max(SUBTITLE_MAX_LENGTH * 4),
  spaceId: Ulid.nullable(),
  tags: z.array(z.string().max(RAW_TAG_MAX_LENGTH)).max(TAG_LIMIT),
  visibility: z.enum(['everyone', 'space']),
  rewardsEnabled: z.boolean(),
  // Asset ids only, of ready images (`saved-images.ts`): a copy never holds an upload id.
  coverAssetId: Ulid.nullable(),
  media: z.array(Ulid).max(MEDIA_LIMIT),
}

const FIELD_NAMES = Object.keys(FIELD_SCHEMAS) as FieldName[]

/** The fields a copy holds; one it does not hold is the server's (see `restoredDraft`). */
const CopyFields = z.object(FIELD_SCHEMAS).partial()

const StoredCopy = z.object({
  v: z.literal(COPY_VERSION),
  userId: z.string().min(1).max(256),
  draftId: Ulid,
  baseRevision: z.int().min(0).max(REVISION_MAX),
  writtenAt: z.number().int().min(0),
  writer: z.string().min(1).max(64),
  fields: CopyFields,
  bodyJson: z.string(),
  pendingJson: z.string().nullable(),
})

const PendingRequest = z.object({
  id: Ulid,
  baseRevision: z.int().min(0).max(REVISION_MAX),
  saveId: Ulid,
  changes: CopyFields.extend({ body: z.unknown().optional() }),
})

/** A copy as this page uses it, checked. */
export interface RecoveryCopy {
  draftId: string
  /** The revision the server had confirmed when the text was written; 0 for a draft never saved */
  baseRevision: number
  writtenAt: number
  /** The writer that wrote it (see `DraftCopyWriter`) */
  writer: string
  /** The saved fields it holds; a field it does not hold is the server's */
  fields: Partial<SavedFieldsWithoutBody>
  /** The body as the save projects it */
  body: SavedBody
  bodyJson: string
  /** The request that was in flight or waiting to be retried, frozen: sent again first */
  pending: SaveRequest | null
}

/** What a copy holds, for comparing with what the server holds. */
export interface CopyContent {
  fields: SavedFieldsWithoutBody
  /** `toSavedBody(...).json` */
  bodyJson: string
}

/** What a writer hands the module to store. */
export interface CopyWrite extends CopyContent {
  draftId: string
  baseRevision: number
  writer: string
  pending: SaveRequest | null
}

export type CopyRead =
  | { kind: 'copy'; copy: RecoveryCopy }
  /** No copy, or one that failed its check or was too old (it is removed) */
  | { kind: 'none' }
  /** A copy a newer version of the page wrote: not used, not removed, not replaced */
  | { kind: 'unknown-version' }

export type CopyWriteOutcome =
  /** Stored, stamped `writtenAt` */
  | { kind: 'written'; writtenAt: number }
  /** A copy on a newer revision, or of a version this page cannot read, is kept */
  | { kind: 'kept' }
  /** No store, a refused write (the quota), or a failed transaction */
  | { kind: 'failed' }

type ParsedCopy =
  | { kind: 'copy'; copy: RecoveryCopy }
  | { kind: 'unknown-version' }
  | { kind: 'invalid' }
  | { kind: 'expired' }

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false }
  }
}

/** The body as a save would send it, or `null` when it is not one the editor can open. */
function checkedBody(value: unknown): SavedBody | null {
  if (!isOpenableBody(value)) return null
  const saved = toSavedBody(value, DRAFT_SAVE_BODY_LIMITS)
  return saved.kind === 'body' ? saved.value : null
}

function parsePending(text: string | null, draftId: string): SaveRequest | null | 'invalid' {
  if (text === null) return null
  const json = parseJson(text)
  if (!json.ok) return 'invalid'
  const parsed = PendingRequest.safeParse(json.value)
  if (!parsed.success || parsed.data.id !== draftId) return 'invalid'
  const { body, ...fields } = parsed.data.changes
  const changes: SaveChanges = { ...fields }
  if (body !== undefined) {
    const checked = checkedBody(body)
    if (checked === null) return 'invalid'
    changes.body = checked
  }
  return Object.freeze({
    id: parsed.data.id,
    baseRevision: parsed.data.baseRevision,
    saveId: parsed.data.saveId,
    changes: Object.freeze(changes),
  })
}

/** Checks a stored value: the account and the draft it is filed under, its shape, its age. */
export function parseCopy(
  value: unknown,
  expected: { userId: string; draftId: string },
  now: number,
): ParsedCopy {
  if (typeof value !== 'object' || value === null) return { kind: 'invalid' }
  if ('v' in value && typeof value.v === 'number' && value.v > COPY_VERSION) {
    return { kind: 'unknown-version' }
  }
  const parsed = StoredCopy.safeParse(value)
  if (!parsed.success) return { kind: 'invalid' }
  const stored = parsed.data
  if (stored.userId !== expected.userId || stored.draftId !== expected.draftId) {
    return { kind: 'invalid' }
  }
  if (now - stored.writtenAt > COPY_MAX_AGE_MS) return { kind: 'expired' }

  const json = parseJson(stored.bodyJson)
  if (!json.ok) return { kind: 'invalid' }
  const body = checkedBody(json.value)
  if (body === null) return { kind: 'invalid' }
  const pending = parsePending(stored.pendingJson, stored.draftId)
  if (pending === 'invalid') return { kind: 'invalid' }

  return {
    kind: 'copy',
    copy: {
      draftId: stored.draftId,
      baseRevision: stored.baseRevision,
      writtenAt: stored.writtenAt,
      writer: stored.writer,
      fields: stored.fields,
      body,
      bodyJson: stored.bodyJson,
      pending,
    },
  }
}

/** Whether a copy holds `content`: every field and the body. */
export function copyHolds(
  copy: Pick<RecoveryCopy, 'fields' | 'bodyJson'>,
  content: CopyContent,
): boolean {
  if (copy.bodyJson !== content.bodyJson) return false
  return FIELD_NAMES.every(
    (name) => copy.fields[name] === undefined || jsonEqual(copy.fields[name], content.fields[name]),
  )
}

/** The raw stored value's fields and body, for comparing without a full check. */
function rawContent(value: unknown): Pick<RecoveryCopy, 'fields' | 'bodyJson'> | null {
  if (typeof value !== 'object' || value === null) return null
  if (!('bodyJson' in value) || typeof value.bodyJson !== 'string') return null
  if (!('fields' in value)) return null
  const fields = CopyFields.safeParse(value.fields)
  return fields.success ? { fields: fields.data, bodyJson: value.bodyJson } : null
}

function isUnknownVersion(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'v' in value &&
    typeof value.v === 'number' &&
    value.v > COPY_VERSION
  )
}

function storedBase(value: unknown): number | null {
  if (typeof value !== 'object' || value === null || !('baseRevision' in value)) return null
  return typeof value.baseRevision === 'number' ? value.baseRevision : null
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result)
    }
    request.onerror = () => {
      reject(request.error ?? new Error('The request failed'))
    }
  })
}

function completion(transaction: IDBTransaction): Promise<void> {
  const done = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve()
    }
    transaction.onerror = () => {
      reject(transaction.error ?? new Error('The transaction failed'))
    }
    transaction.onabort = () => {
      reject(transaction.error ?? new Error('The transaction was aborted'))
    }
  })
  // Awaited later; a failure before then must not be reported as unhandled.
  done.catch(() => undefined)
  return done
}

/** Commits now where the browser can, so a closing page does not wait for the transaction's end. */
function commit(transaction: IDBTransaction) {
  if (typeof transaction.commit === 'function') transaction.commit()
}

/** Deletes every primary key `range` covers in `index`, oldest first, at most `limit`. */
function deleteKeys(
  store: IDBObjectStore,
  index: IDBIndex,
  range: IDBKeyRange,
  limit = Number.POSITIVE_INFINITY,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let left = limit
    const cursor = index.openKeyCursor(range)
    cursor.onsuccess = () => {
      const current = cursor.result
      if (!current || left <= 0) {
        resolve()
        return
      }
      store.delete(current.primaryKey)
      left -= 1
      current.continue()
    }
    cursor.onerror = () => {
      reject(cursor.error ?? new Error('The cursor failed'))
    }
  })
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    let settled = false
    const settle = (db: IDBDatabase | null) => {
      if (settled) {
        db?.close()
        return
      }
      settled = true
      resolve(db)
    }
    let request: IDBOpenDBRequest
    try {
      request = factory.open(DATABASE, DATABASE_VERSION)
    } catch {
      settle(null)
      return
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (db.objectStoreNames.contains(STORE)) return
      const store = db.createObjectStore(STORE, { keyPath: ['userId', 'draftId'] })
      store.createIndex(BY_ACCOUNT, ['userId', 'writtenAt'])
      store.createIndex(BY_AGE, 'writtenAt')
    }
    request.onsuccess = () => {
      const db = request.result
      // A newer page wants to upgrade: let it.
      db.onversionchange = () => {
        db.close()
      }
      settle(db)
    }
    request.onerror = () => {
      settle(null)
    }
    request.onblocked = () => {
      settle(null)
    }
  })
}

/** One account's copies in this browser. */
export interface DraftCopies {
  readonly userId: string
  /** The copy of `draftId`, checked. A copy that fails the check, or is too old, is removed. */
  read(draftId: string): Promise<CopyRead>
  /**
   * Stores `copy` unless the stored one is on a newer revision or of a newer version. Each write
   * then removes the account's oldest beyond `COPY_LIMIT`.
   *
   * `blind` (the page is being hidden): the put is issued at once, with no read before it and no
   * trim, and the transaction committed, so it can finish before the page goes. What it gives up
   * is a copy another page wrote since this page's last write (or its read): a newer base or
   * version is replaced. The writer does not write blind after a `kept`. The account may hold one
   * over `COPY_LIMIT` until its next ordinary write trims it.
   */
  write(copy: CopyWrite, options?: { blind?: boolean }): Promise<CopyWriteOutcome>
  /** Removes the copy of `draftId` if it holds `content` (the server now holds the same). */
  removeIfHolds(draftId: string, content: CopyContent): Promise<void>
  /** Removes the copy of `draftId`, whatever it holds. */
  remove(draftId: string): Promise<void>
  /** Removes every account's copies older than `COPY_MAX_AGE_MS`. */
  prune(): Promise<void>
  /** Removes every copy of this account. */
  clear(): Promise<void>
}

const NO_COPIES = (userId: string): DraftCopies => ({
  userId,
  read: () => Promise.resolve({ kind: 'none' }),
  write: () => Promise.resolve({ kind: 'failed' }),
  removeIfHolds: () => Promise.resolve(),
  remove: () => Promise.resolve(),
  prune: () => Promise.resolve(),
  clear: () => Promise.resolve(),
})

/**
 * The copies of `userId`. With no backend, a handle that holds nothing. The database is opened on
 * the first call, once.
 */
export function createDraftCopies(options: {
  backend: CopyBackend | null
  userId: string
  now?: () => number
}): DraftCopies {
  const { backend, userId } = options
  if (!backend) return NO_COPIES(userId)
  const now = options.now ?? Date.now
  let opening: Promise<IDBDatabase | null> | null = null
  const database = () => (opening ??= openDatabase(backend.factory))

  /** Runs `body` in one readwrite transaction on the copies; `fallback` on any failure. */
  async function inTransaction<T>(
    body: (store: IDBObjectStore) => Promise<T>,
    fallback: T,
  ): Promise<T> {
    const db = await database()
    if (!db) return fallback
    try {
      const transaction = db.transaction(STORE, 'readwrite')
      const done = completion(transaction)
      const value = await body(transaction.objectStore(STORE))
      commit(transaction)
      await done
      return value
    } catch {
      return fallback
    }
  }

  const accountRange = () => backend.keyRange.bound([userId, -Infinity], [userId, Infinity])

  return {
    userId,
    read: (draftId) =>
      inTransaction<CopyRead>(
        async (store) => {
          const key = [userId, draftId]
          const stored: unknown = await result(store.get(key))
          if (stored === undefined) return { kind: 'none' }
          const parsed = parseCopy(stored, { userId, draftId }, now())
          if (parsed.kind === 'copy' || parsed.kind === 'unknown-version') return parsed
          store.delete(key)
          return { kind: 'none' }
        },
        { kind: 'none' },
      ),

    write: (copy, options = {}) =>
      inTransaction<CopyWriteOutcome>(
        async (store) => {
          const stamped = () => {
            const writtenAt = now()
            store.put({
              v: COPY_VERSION,
              userId,
              draftId: copy.draftId,
              baseRevision: copy.baseRevision,
              writtenAt,
              writer: copy.writer,
              fields: copy.fields,
              bodyJson: copy.bodyJson,
              pendingJson: copy.pending ? JSON.stringify(copy.pending) : null,
            })
            return writtenAt
          }
          if (options.blind) return { kind: 'written', writtenAt: stamped() }
          const stored: unknown = await result(store.get([userId, copy.draftId]))
          if (isUnknownVersion(stored)) return { kind: 'kept' }
          const base = storedBase(stored)
          if (base !== null && base > copy.baseRevision) return { kind: 'kept' }
          const writtenAt = stamped()
          // Every write, not only a first: a first copy written blind was not trimmed.
          const index = store.index(BY_ACCOUNT)
          const count = await result(index.count(accountRange()))
          if (count > COPY_LIMIT) await deleteKeys(store, index, accountRange(), count - COPY_LIMIT)
          return { kind: 'written', writtenAt }
        },
        { kind: 'failed' },
      ),

    removeIfHolds: (draftId, content) =>
      inTransaction(async (store) => {
        const key = [userId, draftId]
        const stored: unknown = await result(store.get(key))
        if (isUnknownVersion(stored)) return
        const held = rawContent(stored)
        if (held && copyHolds(held, content)) store.delete(key)
      }, undefined),

    remove: (draftId) =>
      inTransaction(async (store) => {
        store.delete([userId, draftId])
        return Promise.resolve()
      }, undefined),

    prune: () =>
      inTransaction(
        (store) =>
          deleteKeys(
            store,
            store.index(BY_AGE),
            backend.keyRange.upperBound(now() - COPY_MAX_AGE_MS),
          ),
        undefined,
      ),

    clear: () =>
      inTransaction(
        (store) => deleteKeys(store, store.index(BY_ACCOUNT), accountRange()),
        undefined,
      ),
  }
}

/**
 * Removes every copy `userId` has in this browser: for a sign-out control to call before it signs
 * out (there is none yet; see "Recovery copy" in `docs/internal/drafts.md`).
 */
export function clearCopies(userId: string, backend = browserCopyBackend()): Promise<void> {
  return createDraftCopies({ backend, userId }).clear()
}
