import { ID, datasource, sql } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'
import type { AnyTRPCProcedure } from '@trpc/server'

import { Effect } from 'effect'
import { describe, expect } from 'vitest'
import z from 'zod'

import { test } from '../../test/database'
import { DatabaseDep, DatabaseSessionDep, UserRepositoryDep } from '../services/injection'
import { fetchTRPC, readTRPCResponse, trpcBatchRequest } from '../testing'
import { UserExistsError } from './errors/user/exists'
import { type ProcedureMeta, runsInTransaction } from './meta'
import { appRouter } from './routers/app'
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
