import type { AssetCleanupRow, AssetRepository, DatabaseSession } from '@hux/datasource'
import { getLogger } from '@hux/logger'

import { assetUploadKey } from '../../services/asset/keys'
import {
  CLEANUP_AGE_SECONDS,
  CLEANUP_BATCH,
  CLEANUP_BUDGET_MS,
  CLEANUP_CONCURRENCY,
} from '../../services/image/limits'
import { type StorageFailureFields, storageFailureFields } from '../../services/storage/errors'
import type { Bucket, Storage } from '../../services/storage/types'

export interface CleanupAssetsOptions {
  /** On the root database: every statement commits on its own. */
  assets: AssetRepository<DatabaseSession>
  storage: Storage
  /** Defaults to `CLEANUP_BUDGET_MS` */
  budgetMs?: number
}

/** What one run did. Counts only. */
export interface CleanupAssetsResult {
  removedPending: number
  removedRefused: number
  removedOrphans: number
  /** Rows kept because one of their objects could not be deleted; the next run tries again */
  failedObjects: number
  /** Rows whose delete the database refused; skipped, and listed again by the next run */
  failedRows: number
  /** True when rows were left for the next run by the budget, or by a full pass that removed none */
  more: boolean
  durationMs: number
}

/** What the line says about a refused row delete: the error's class and code, never its message */
interface RowFailure {
  type: string
  code: string | undefined
}

const IDENTIFIER = /^[A-Za-z_$][\w$]{0,63}$/
const CODE = /^[A-Z0-9_]{1,40}$/

function rowFailureOf(error: unknown): RowFailure {
  const type =
    error instanceof Error && IDENTIFIER.test(error.constructor.name)
      ? error.constructor.name
      : 'unknown'
  const cause = error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined
  const raw = cause?.code ?? (error as { code?: unknown } | null)?.code
  return { type, code: typeof raw === 'string' && CODE.test(raw) ? raw : undefined }
}

/** The objects a row owns: its upload, and its image once a key is recorded */
function objectsOf(row: AssetCleanupRow): [Bucket, string][] {
  const objects: [Bucket, string][] = []
  if (row.status !== 'ready') objects.push(['uploads', assetUploadKey(row.id)])
  if (row.key) objects.push(['images', row.key])
  return objects
}

/**
 * The daily cleanup. Removes pending and refused assets older than 24 hours, and ready ones that
 * no draft and no post holds, with their objects.
 *
 * Objects go first, then the row, deleted only if it is still as it was listed: a row deleted
 * first would leave an object nothing can find again. Deleting a missing object succeeds, so a
 * run that stopped half-way is finished by the next. Reads `CLEANUP_BATCH` rows a query, deletes
 * `CLEANUP_CONCURRENCY` rows' objects at once, and stops after `budgetMs`.
 *
 * A row the database will not delete is counted in `failedRows` and skipped; the run goes on.
 *
 * Writes one info line, `asset cleanup`, with the result; when an object delete failed, the first
 * failure's `{ operation, kind, status, code }` as `storage`; and when a row delete failed, the
 * first one's `{ type, code }` as `row`.
 */
export async function cleanupAssets(options: CleanupAssetsOptions): Promise<CleanupAssetsResult> {
  const { assets, storage } = options
  const started = Date.now()
  const deadline = started + (options.budgetMs ?? CLEANUP_BUDGET_MS)
  const result: CleanupAssetsResult = {
    removedPending: 0,
    removedRefused: 0,
    removedOrphans: 0,
    failedObjects: 0,
    failedRows: 0,
    more: true,
    durationMs: 0,
  }
  let firstFailure: StorageFailureFields | undefined
  let firstRowFailure: RowFailure | undefined

  const remove = async (row: AssetCleanupRow, orphan: boolean): Promise<boolean> => {
    try {
      for (const [bucket, key] of objectsOf(row)) await storage.delete(bucket, key)
    } catch (error) {
      result.failedObjects += 1
      firstFailure ??= storageFailureFields(error)
      return false
    }
    try {
      if (!(await assets.deleteForCleanup(row))) return false
    } catch (error) {
      // One row the database will not delete must not stop the run.
      result.failedRows += 1
      firstRowFailure ??= rowFailureOf(error)
      return false
    }
    if (orphan) result.removedOrphans += 1
    else if (row.status === 'refused') result.removedRefused += 1
    else result.removedPending += 1
    return true
  }

  try {
    while (Date.now() < deadline) {
      const stale = await assets.listStale(CLEANUP_AGE_SECONDS, CLEANUP_BATCH)
      const orphans = await assets.listOrphans(CLEANUP_AGE_SECONDS, CLEANUP_BATCH)
      const work = [
        ...stale.map((row) => () => remove(row, false)),
        ...orphans.map((row) => () => remove(row, true)),
      ]

      let removed = 0
      for (let start = 0; start < work.length; start += CLEANUP_CONCURRENCY) {
        const done = await Promise.all(
          work.slice(start, start + CLEANUP_CONCURRENCY).map((run) => run()),
        )
        removed += done.filter(Boolean).length
      }

      if (stale.length < CLEANUP_BATCH && orphans.length < CLEANUP_BATCH) {
        // Every row due was listed this pass. One whose object failed waits for the next run.
        result.more = false
        break
      }
      // A full pass that removed nothing would list the same rows again.
      if (removed === 0) break
    }
  } finally {
    result.durationMs = Date.now() - started
    getLogger().info('asset cleanup', { ...result, storage: firstFailure, row: firstRowFailure })
  }

  return result
}
