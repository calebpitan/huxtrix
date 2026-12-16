import type { Database, DatabaseSession } from '@hux/datasource'

import type { TRPCSession } from '../server/createContext'
import { createTRPCRuntime } from '../server/createRuntime'
import { appRouter } from '../server/routers/app'
import { createCallerFactory, createTRPCContext } from '../server/trpc'
import { testAuth } from './session'

/** The commit-mode root database or a rollback-mode transaction. Either works. */
export type TestDatabaseHandle = Database | DatabaseSession

export interface TestCallerOptions {
  db: TestDatabaseHandle
  /** The signed-in session, or `null` for a signed-out caller */
  session: TRPCSession | null
  /** The request the context sees. Defaults to a POST to `http://localhost/api/trpc`. */
  req?: Request
}

const createAppCaller = createCallerFactory(appRouter)

export type AppCaller = ReturnType<typeof createAppCaller>

export interface TestCaller {
  caller: AppCaller
  runtime: ReturnType<typeof createTRPCRuntime>
  /** Disposes the runtime. Register it with `onTestFinished(dispose)`. */
  dispose: () => Promise<void>
}

/**
 * Builds the runtime the way the route does, with `db` as the database and `session` as what
 * `auth()` returns. It may be handed either test handle.
 *
 * #63 changes `createTRPCRuntime` to take the root database and open a transaction per mutation.
 * This function and `fetchTRPC` in `./http` are the only places in the helpers that build it.
 */
export function createTestRuntime(db: TestDatabaseHandle, session: TRPCSession | null) {
  // createTRPCRuntime types its handle as a transaction, while the commit-mode handle is the root
  // database. Repositories only call methods both have.
  return createTRPCRuntime({ session: db as DatabaseSession, auth: testAuth(session) })
}

/**
 * A server-side caller for `appRouter` that goes through the real context: `auth()`, then the
 * `req` and `res` that `apiProcedure` requires, then `protectedProcedure`'s session check.
 */
export async function createTestCaller(options: TestCallerOptions): Promise<TestCaller> {
  const req = options.req ?? new Request('http://localhost/api/trpc', { method: 'POST' })
  const runtime = createTestRuntime(options.db, options.session)
  const createContext = await runtime.runPromise(createTRPCContext)

  const context = await createContext({
    runtime,
    req,
    resHeaders: new Headers(),
    info: {
      accept: null,
      type: 'unknown',
      isBatchCall: false,
      calls: [],
      connectionParams: null,
      signal: req.signal,
      url: new URL(req.url),
    },
  })

  return {
    caller: createAppCaller(context),
    runtime,
    dispose: () => runtime.dispose(),
  }
}
