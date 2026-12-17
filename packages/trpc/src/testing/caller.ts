import type { DatabaseSession } from '@hux/datasource'

import type { Context, TRPCSession } from '../server/createContext'
import { createTRPCRuntime } from '../server/createRuntime'
import { appRouter } from '../server/routers/app'
import { createCallerFactory, createTRPCContext } from '../server/trpc'
import type { Storage } from '../services/storage/types'
import { testAuth } from './session'
import { createMemoryStorage } from './storage'

/**
 * The commit-mode root database or a rollback-mode transaction. Either works: on the root, each
 * mutation runs in its own transaction; on a transaction, in its own savepoint.
 */
export type TestDatabaseHandle = DatabaseSession

export interface TestContextOptions {
  db: TestDatabaseHandle
  /** The signed-in session, or `null` for a signed-out caller */
  session: TRPCSession | null
  /** The request the context sees. Defaults to a POST to `http://localhost/api/trpc`. */
  req?: Request
  /** Defaults to a fresh `createMemoryStorage()`. Pass one to look inside it after the call. */
  storage?: Storage
}

export type TestCallerOptions = TestContextOptions

const createAppCaller = createCallerFactory(appRouter)

export type AppCaller = ReturnType<typeof createAppCaller>

export interface TestContext {
  context: Context
  runtime: ReturnType<typeof createTRPCRuntime>
  /** Disposes the runtime. Register it with `onTestFinished(dispose)`. */
  dispose: () => Promise<void>
}

export interface TestCaller extends Omit<TestContext, 'context'> {
  caller: AppCaller
}

/**
 * Builds the runtime the way the route's handler does, with `db`, `session` as `auth()`, and an
 * in-memory storage unless one is given.
 */
export function createTestRuntime(
  db: TestDatabaseHandle,
  session: TRPCSession | null,
  storage: Storage = createMemoryStorage(),
) {
  return createTRPCRuntime({ database: db, auth: testAuth(session), storage })
}

/**
 * The context a server-side caller gets, built through the real `createTRPCContext`: `auth()`, and
 * the `req` and `res` that `apiProcedure` requires. Pass it to `createCallerFactory(router)` to call
 * a router other than `appRouter`.
 */
export async function createTestContext(options: TestContextOptions): Promise<TestContext> {
  const req = options.req ?? new Request('http://localhost/api/trpc', { method: 'POST' })
  const runtime = createTestRuntime(options.db, options.session, options.storage)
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

  return { context, runtime, dispose: () => runtime.dispose() }
}

/**
 * A server-side caller for `appRouter` that goes through the real context: `auth()`, then the
 * `req` and `res` that `apiProcedure` requires, then `protectedProcedure`'s session check.
 */
export async function createTestCaller(options: TestCallerOptions): Promise<TestCaller> {
  const { context, runtime, dispose } = await createTestContext(options)
  return { caller: createAppCaller(context), runtime, dispose }
}
