import { cache } from 'react'

import { DatabaseSession } from '@hux/datasource'
import { getLogger } from '@hux/logger'
import { TRPCError, initTRPC } from '@trpc/server'

import { Effect, Exit, ManagedRuntime } from 'effect'

import { DatabaseDep } from '../services/injection'
import { Context, createContext, createContextInner } from './createContext'
import { SessionServices, createSessionContext } from './createRuntime'
import { errorReasonOf } from './errors/reasons'
import { describeFailure, safeInputAnswer } from './failureLog'
import { mapEffectError } from './mapEffectError'
import { type ProcedureMeta, runsInTransaction } from './meta'
import { createTRPCMiddlewares } from './middlewares'
import { runInTransaction } from './transaction'
import { trpcTransformer } from './transformer'

const SERVER_FAILURE_CODES = new Set<TRPCError['code']>([
  'INTERNAL_SERVER_ERROR',
  'NOT_IMPLEMENTED',
  'BAD_GATEWAY',
  'SERVICE_UNAVAILABLE',
  'GATEWAY_TIMEOUT',
])

const loggedFailure = Symbol.for('@hux/trpc/logged-failure')

function markLogged(error: unknown) {
  if (typeof error !== 'object' || error === null) return
  try {
    Object.defineProperty(error, loggedFailure, { value: true })
  } catch {
    // The error already carries the mark, or it rejects new properties.
  }
}

/**
 * One line per failed call. It names the failure by codes, constraint names and frames, and never
 * holds a message, a statement, a parameter or a database `detail` (see `failureLog.ts`): those can
 * hold what an author typed. The error object itself is never handed to the logger.
 */
function logTRPCFailure(message: string, error: unknown, fields: Record<string, unknown>) {
  const log = getLogger()
  const clientError = error instanceof TRPCError && !SERVER_FAILURE_CODES.has(error.code)
  const summary = describeFailure(error, { frames: !clientError })
  if (clientError) {
    log.warn(message, { ...fields, ...summary })
  } else {
    log.error(message, undefined, { ...fields, ...summary })
  }
  markLogged(error)
}

/** Logs request failures that the procedure middleware did not already record. */
export function logTRPCHandlerError(error: unknown, fields: { path?: string; type?: string }) {
  if (typeof error === 'object' && error !== null && loggedFailure in error) return
  logTRPCFailure('tRPC request failed', error, fields)
}

export type TRPCRoot = typeof t

const t = initTRPC
  .context<Context>()
  .meta<ProcedureMeta>()
  .create({
    transformer: trpcTransformer,
    // The one place `shape.data` is extended. A key added here is typed for the client, which
    // reads it as `error.data.<key>` without a cast.
    errorFormatter({ shape, error }) {
      // A refused input's message is zod's issue list, whose paths can hold the caller's text.
      const { message, stack } = safeInputAnswer(error, shape.message, shape.data.stack)
      const data = { ...shape.data, reason: errorReasonOf(error) }
      if (stack === undefined) delete data.stack
      else data.stack = stack
      return { ...shape, message, data }
    },
  })

// Base router and procedure helpers
export const createTRPCRouter = t.router
export const createCallerFactory = t.createCallerFactory

export const createTRPCContext = createContext.pipe(Effect.map((v) => cache(v)))
export const createTRPCContextInner = createContextInner.pipe(Effect.map((v) => cache(v)))

export const publicProcedure = t.procedure.use(async ({ ctx, meta, next, path, type }) => {
  if (!ctx.runtime) {
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'No runtime was provided' })
  }

  const runtime = ctx.runtime

  type Deps =
    | (typeof runtime extends ManagedRuntime.ManagedRuntime<infer R, never> ? R : never)
    | SessionServices

  // The rest of the chain, with every effect run on `session`.
  const callOn = (session: DatabaseSession) => {
    const services = createSessionContext(session)

    return next({
      ctx: {
        ...ctx,
        runtime,
        async runEffect<A, E, R extends Deps = never>(effect: Effect.Effect<A, E, R>): Promise<A> {
          const exit = await runtime.runPromiseExit(Effect.provideContext(effect, services))

          if (Exit.isFailure(exit)) {
            throw mapEffectError(exit.cause)
          }

          return exit.value
        },
      },
    })
  }

  const database = await runtime.runPromise(DatabaseDep)
  const started = Date.now()
  const fieldsNow = () => ({ path, type, durationMs: Date.now() - started })

  // A mutation runs in its own transaction, unless its meta opts out; a query runs on the root
  // handle.
  let result: Awaited<ReturnType<typeof callOn>>
  try {
    result = runsInTransaction(type, meta)
      ? await runInTransaction(database, callOn)
      : await callOn(database)
  } catch (error) {
    logTRPCFailure('tRPC procedure failed', error, fieldsNow())
    throw error
  }

  const fields = fieldsNow()
  const log = getLogger()
  if (!result.ok) {
    logTRPCFailure('tRPC procedure failed', result.error, fields)
  } else if (type === 'mutation') {
    log.info('tRPC procedure completed', fields)
  } else {
    log.debug('tRPC procedure completed', fields)
  }

  return result
})

export const apiProcedure = publicProcedure.use((opts) => {
  if (!opts.ctx.req || !opts.ctx.res) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'You are missing `req` or `res` in your call.',
    })
  }

  return opts.next({
    ctx: {
      req: opts.ctx.req,
      res: opts.ctx.res,
    },
  })
})

export const protectedProcedure = apiProcedure.use((opts) => {
  if (!opts.ctx.session?.user?.id || !opts.ctx.session?.user?.email) {
    throw new TRPCError({
      code: 'UNAUTHORIZED',
    })
  }

  return opts.next({
    ctx: {
      session: opts.ctx.session,
    },
  })
})

export const Middlewares = createTRPCMiddlewares(t)
