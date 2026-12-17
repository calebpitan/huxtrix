import { ID, datasource, sql } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'
import type { AnyTRPCProcedure } from '@trpc/server'

import { Effect } from 'effect'
import { describe, expect, onTestFinished, vi } from 'vitest'
import z from 'zod'

import { test } from '../../test/database'
import { DatabaseDep, DatabaseSessionDep, UserRepositoryDep } from '../services/injection'
import { fetchTRPC, readTRPCResponse, trpcBatchRequest } from '../testing'
import { UserExistsError } from './errors/user/exists'
import { type ProcedureMeta, runsInTransaction } from './meta'
import { appRouter } from './routers/app'
import { createServerTRPC } from './server'
import { createTRPCRouter, publicProcedure } from './trpc'

/**
 * The only procedures allowed to run a mutation without an enclosing transaction. Adding one is a
 * decision for review: see "Transactions" in docs/internal/api.md.
 */
const MUTATIONS_WITHOUT_TRANSACTION: string[] = ['asset.confirm']

interface ProcedureDef {
  type: string
  meta?: ProcedureMeta
}

function isProcedure(value: unknown): value is AnyTRPCProcedure {
  return typeof value === 'function' && '_def' in value && typeof value._def === 'object'
}

/** Every procedure of the app router, by its dotted path (tRPC keeps them flat in `procedures`). */
function appProcedures(): [string, ProcedureDef][] {
  const procedures: Record<string, unknown> = appRouter._def.procedures
  return Object.entries(procedures).flatMap(([path, value]) =>
    isProcedure(value) ? [[path, value._def as ProcedureDef] as [string, ProcedureDef]] : [],
  )
}

function mutationsWithoutTransaction(procedures: [string, ProcedureDef][]) {
  return procedures
    .filter(([, def]) => def.type === 'mutation' && !runsInTransaction(def.type, def.meta))
    .map(([path]) => path)
    .sort()
}

describe('the transaction opt-out', () => {
  test('is used by exactly the listed mutations of the app router', () => {
    const procedures = appProcedures()
    // The walk sees nested routers' procedures by their full path.
    expect(procedures.map(([path]) => path)).toContain('user.update')

    expect(mutationsWithoutTransaction(procedures)).toEqual(MUTATIONS_WITHOUT_TRANSACTION)
  })

  test('applies to mutations only', () => {
    expect(runsInTransaction('mutation', undefined)).toBe(true)
    expect(runsInTransaction('mutation', {})).toBe(true)
    expect(runsInTransaction('mutation', { transaction: 'none' })).toBe(false)
    expect(runsInTransaction('query', undefined)).toBe(false)
    expect(runsInTransaction('query', { transaction: 'none' })).toBe(false)
  })
})

// A router of test procedures: the same work, with and without the opt-out.

const renameInput = z.object({ id: ID, name: z.string() })

const renameThenFail = (id: string, name: string) =>
  Effect.gen(function* () {
    const repo = yield* UserRepositoryDep
    yield* Effect.promise(() => repo.update(id, { name: { first: name, last: 'L' } }))
    return yield* Effect.fail(new UserExistsError({ info: { label: 'username', value: 'taken' } }))
  })

/** Whether the session the use case sees is the root handle itself. */
const seesRootHandle = Effect.gen(function* () {
  const root = yield* DatabaseDep
  const session = yield* DatabaseSessionDep
  return session === root
})

const testRouter = createTRPCRouter({
  test: createTRPCRouter({
    renameThenFail: publicProcedure
      .input(renameInput)
      .mutation(({ ctx, input }) => ctx.runEffect(renameThenFail(input.id, input.name))),

    renameThenFailUnwrapped: publicProcedure
      .meta({ transaction: 'none' })
      .input(renameInput)
      .mutation(({ ctx, input }) => ctx.runEffect(renameThenFail(input.id, input.name))),

    sessionIsRoot: publicProcedure.mutation(({ ctx }) => ctx.runEffect(seesRootHandle)),

    sessionIsRootUnwrapped: publicProcedure
      .meta({ transaction: 'none' })
      .mutation(({ ctx }) => ctx.runEffect(seesRootHandle)),
  }),
})

async function readGivenName(url: string, id: string) {
  const reader = datasource(url)
  try {
    const [row] = await reader.execute<{ given_name: string }>(
      sql`SELECT given_name FROM users WHERE id = ${id}`,
    )
    return row?.given_name
  } finally {
    await reader.$client.end()
  }
}

describe('a mutation that opts out, over HTTP', () => {
  test('runs on the root handle; a default mutation runs on its transaction', async ({ db }) => {
    const response = await readTRPCResponse(
      await fetchTRPC(
        trpcBatchRequest([{ path: 'test.sessionIsRoot' }, { path: 'test.sessionIsRootUnwrapped' }]),
        { db, session: null, router: testRouter },
      ),
    )

    expect(response.results).toEqual([
      { ok: true, data: false },
      { ok: true, data: true },
    ])
  })

  test('keeps a write made before it failed; the default rolls it back', async ({
    db,
    database,
  }) => {
    const kept = await insertUser(db, { givenName: 'Before' })
    const rolledBack = await insertUser(db, { givenName: 'Before' })

    const response = await readTRPCResponse(
      await fetchTRPC(
        trpcBatchRequest([
          { path: 'test.renameThenFailUnwrapped', input: { id: kept.id, name: 'After' } },
          { path: 'test.renameThenFail', input: { id: rolledBack.id, name: 'After' } },
        ]),
        { db, session: null, router: testRouter },
      ),
    )

    expect(response.results.map((result) => result.ok)).toEqual([false, false])
    expect(await readGivenName(database.handle.url, kept.id)).toBe('After')
    expect(await readGivenName(database.handle.url, rolledBack.id)).toBe('Before')
  })
})

/** Calls `path` on an in-process caller, whatever the router's shape. */
function callByPath(caller: unknown, path: string, input: unknown): Promise<unknown> {
  const procedure = path
    .split('.')
    .reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], caller)
  return (procedure as (input: unknown) => Promise<unknown>)(input)
}

describe('the app router opens a transaction for every mutation but the listed ones', () => {
  // Signed out and with no input, every call is refused, but the transaction opens first: it sits
  // in publicProcedure, ahead of the session check and the input. So a mutation that opens none
  // shows here, whatever it would do with a valid call.
  const mutations = () =>
    appProcedures()
      .filter(([, def]) => def.type === 'mutation')
      .map(([path]) => path)
      .sort()

  test('over HTTP', async ({ tx }) => {
    const opened = vi.spyOn(tx, 'transaction')
    const without: string[] = []
    for (const path of mutations()) {
      const before = opened.mock.calls.length
      await fetchTRPC(trpcBatchRequest([{ path }]), { db: tx, session: null })
      if (opened.mock.calls.length === before) without.push(path)
    }

    expect(mutations().length).toBeGreaterThan(MUTATIONS_WITHOUT_TRANSACTION.length)
    expect(without).toEqual(MUTATIONS_WITHOUT_TRANSACTION)
  })

  test('in process', async ({ tx }) => {
    const opened = vi.spyOn(tx, 'transaction')
    const server = createServerTRPC({ database: tx, auth: () => Promise.resolve(null) })
    onTestFinished(server.dispose)
    const without: string[] = []
    for (const path of mutations()) {
      const before = opened.mock.calls.length
      await callByPath(server.forRequest().caller, path, undefined).catch(() => undefined)
      if (opened.mock.calls.length === before) without.push(path)
    }

    expect(without).toEqual(MUTATIONS_WITHOUT_TRANSACTION)
  })
})
