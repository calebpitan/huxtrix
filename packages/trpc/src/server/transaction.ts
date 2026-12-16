import { Database, DatabaseSession } from '@hux/datasource'
import { TRPCError } from '@trpc/server'

interface ProcedureResult {
  ok: boolean
}

/** Thrown inside the transaction callback so postgres.js rolls back. Never leaves this module. */
class RollbackSignal extends Error {
  constructor() {
    super('Rollback')
  }
}

/**
 * Runs one procedure call in its own transaction.
 *
 * The transaction commits when the call succeeds and rolls back when it fails, and the call's own
 * result, error included, is returned unchanged. When the commit itself fails (for example, a
 * statement failed and the use case caught the error and went on), the call fails with a
 * server-fault `TRPCError`.
 */
export async function runInTransaction<R extends ProcedureResult>(
  database: Database,
  run: (session: DatabaseSession) => Promise<R>,
): Promise<R> {
  const failed: { result?: R } = {}

  try {
    return await database.transaction(async (tx) => {
      const result = await run(tx)
      if (result.ok) return result

      failed.result = result
      throw new RollbackSignal()
    })
  } catch (cause) {
    if (cause instanceof RollbackSignal && failed.result) return failed.result
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Unknown error', cause })
  }
}
