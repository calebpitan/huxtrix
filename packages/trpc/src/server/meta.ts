/**
 * Options a procedure declares with `.meta({ ... })`, read by the middleware chain in `trpc.ts`.
 *
 * One optional key per concern, so a procedure that sets nothing gets every default. Add a new
 * concern here as its own key, with a comment saying what reads it and what its absence means.
 */
export interface ProcedureMeta {
  /**
   * Read by `publicProcedure`. Absent: a mutation runs inside one transaction, opened before the
   * resolver and committed after it (see `docs/internal/api.md`).
   *
   * `'none'`: the mutation runs on the root handle with no enclosing transaction, as a query does.
   * Only for slow work that is not database work and has to sit between statements, such as
   * storage calls or image processing. Each statement then commits on its own, so the use case
   * must keep every intermediate state recoverable. A test pins the list of procedures that set
   * it (`transaction-optout.test.ts`).
   */
  transaction?: 'none'

  /**
   * Read by `publicProcedure`: the level of the line written when the call succeeds. Absent: info
   * for a mutation, debug for a query. `'debug'` suits a mutation the client sends often and on
   * its own, such as an autosave, so production (which logs at info) writes no line per call. A
   * failed call still writes its warning or error line.
   */
  completedLog?: 'debug' | 'info'
}

/** True when a procedure of `type` with `meta` runs inside its own transaction. */
export function runsInTransaction(type: string, meta: ProcedureMeta | undefined): boolean {
  return type === 'mutation' && meta?.transaction !== 'none'
}

/** The level of the line written when a procedure of `type` with `meta` succeeds. */
export function completedLogLevel(type: string, meta: ProcedureMeta | undefined): 'debug' | 'info' {
  return meta?.completedLog ?? (type === 'mutation' ? 'info' : 'debug')
}
