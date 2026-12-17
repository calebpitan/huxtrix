import { type DatabaseSession, ID, datasource, sql } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'
import { getLogger } from '@hux/logger'
import { TRPCError } from '@trpc/server'

import { Effect } from 'effect'
import { describe, expect, onTestFinished, vi } from 'vitest'
import z from 'zod'

import { test } from '../../test/database'
import { UserRepositoryDep } from '../services/injection'
import {
  type TRPCCall,
  createTestContext,
  fetchTRPC,
  readTRPCResponse,
  testAuth,
  testSession,
  trpcBatchRequest,
  trpcQueryRequest,
  updateProfileInput,
} from '../testing'
import type { TRPCSession } from './createContext'
import { UserExistsError } from './errors/user/exists'
import { createTRPCFetchHandler } from './handler'
import { createCallerFactory, createTRPCRouter, publicProcedure } from './trpc'

// A router of test procedures built from the exported procedures, so these tests depend on the
// transaction boundary and on no product procedure's rules.

const renameInput = z.object({ id: ID, name: z.string() })
const usernameInput = z.object({ id: ID, username: z.string() })

const rename = (id: string, name: string) =>
  Effect.gen(function* () {
    const repo = yield* UserRepositoryDep
    const result = yield* Effect.promise(() =>
      repo.update(id, { name: { first: name, last: 'L' } }),
    )
    if (result.isErr()) return yield* Effect.fail(result.error)
    return result.value.id
  })

const takeUsername = (id: string, username: string) =>
  Effect.gen(function* () {
    const repo = yield* UserRepositoryDep
    yield* Effect.promise(() => repo.update(id, { username }))
  })

const testRouter = createTRPCRouter({
  test: createTRPCRouter({
    rename: publicProcedure
      .input(renameInput)
      .mutation(({ ctx, input }) => ctx.runEffect(rename(input.id, input.name))),

    renameThenFail: publicProcedure
      .input(renameInput)
      .mutation(({ ctx, input }) =>
        ctx.runEffect(
          Effect.andThen(
            rename(input.id, input.name),
            Effect.fail(new UserExistsError({ info: { label: 'username', value: 'taken' } })),
          ),
        ),
      ),

    renameThenThrow: publicProcedure.input(renameInput).mutation(async ({ ctx, input }) => {
      await ctx.runEffect(rename(input.id, input.name))
      throw new Error('The resolver threw')
    }),

    takeUsername: publicProcedure
      .input(usernameInput)
      .mutation(({ ctx, input }) => ctx.runEffect(takeUsername(input.id, input.username))),

    // Renames, then runs a statement the database refuses and carries on as if nothing happened.
    renameThenSwallow: publicProcedure
      .input(renameInput.extend({ username: z.string() }))
      .mutation(({ ctx, input }) =>
        ctx.runEffect(
          Effect.gen(function* () {
            yield* rename(input.id, input.name)
            const repo = yield* UserRepositoryDep
            yield* Effect.tryPromise(() =>
              repo.update(input.id, { username: input.username }),
            ).pipe(Effect.ignore)
            return 'carried on'
          }),
        ),
      ),

    renameBadOutput: publicProcedure
      .input(renameInput)
      .output(z.object({ count: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const id = await ctx.runEffect(rename(input.id, input.name))
        return { count: id } as unknown as { count: number }
      }),

    readName: publicProcedure.input(z.object({ id: ID })).query(({ ctx, input }) =>
      ctx.runEffect(
        Effect.gen(function* () {
          const repo = yield* UserRepositoryDep
          const user = yield* Effect.promise(() => repo.find(input.id))
          return user?.name.first ?? null
        }),
      ),
    ),

    whoami: publicProcedure.query(({ ctx }) => ctx.session?.user.id ?? null),
  }),
})

const createTestRouterCaller = createCallerFactory(testRouter)

/** Reads a user's name and username on a connection of its own, after any transaction ended. */
async function readUser(url: string, id: string) {
  const reader = datasource(url)
  try {
    const [row] = await reader.execute<{ given_name: string; username: string | null }>(
      sql`SELECT given_name, username FROM users WHERE id = ${id}`,
    )
    return row
  } finally {
    await reader.$client.end()
  }
}

function sendTest(db: DatabaseSession, calls: TRPCCall[], method: 'GET' | 'POST' = 'POST') {
  return fetchTRPC(trpcBatchRequest(calls, { method }), {
    db,
    session: null,
    router: testRouter,
  }).then(readTRPCResponse)
}

/** What a client must never see: the private rollback signal, or the SQL that failed. */
function expectNoInternals(text: string) {
  expect(text).not.toMatch(/rollback/i)
  expect(text).not.toMatch(/duplicate key|unique constraint|update "users"|uq_users/i)
}

/** The class names a failure line gives for its failure chain. */
function failureTypesOf(field: unknown): string[] {
  if (typeof field !== 'object' || field === null || !('failure' in field)) return []
  if (!Array.isArray(field.failure)) return []
  return field.failure.flatMap((link: unknown) =>
    typeof link === 'object' && link !== null && 'type' in link && typeof link.type === 'string'
      ? [link.type]
      : [],
  )
}

describe('a mutation over HTTP', () => {
  test('that succeeds is committed', async ({ db, database }) => {
    const user = await insertUser(db)

    const response = await sendTest(db, [
      { path: 'test.rename', input: { id: user.id, name: 'Ada' } },
    ])

    expect(response.status).toBe(200)
    expect(response.results).toEqual([{ ok: true, data: user.id }])
    expect(await readUser(database.handle.url, user.id)).toMatchObject({ given_name: 'Ada' })
  })

  test('through user.updateProfile, with a session, is committed', async ({ db, database }) => {
    const user = await insertUser(db)

    const response = await fetchTRPC(
      trpcBatchRequest([
        { path: 'user.updateProfile', input: updateProfileInput(user.id, 'Grace') },
      ]),
      { db, session: testSession(user) },
    ).then(readTRPCResponse)

    expect(response.status).toBe(200)
    expect(await readUser(database.handle.url, user.id)).toMatchObject({ given_name: 'Grace' })
  })

  test('whose result is a failure writes nothing, and the client gets its own error', async ({
    db,
    database,
  }) => {
    const user = await insertUser(db, { givenName: 'Before' })

    const response = await sendTest(db, [
      { path: 'test.renameThenFail', input: { id: user.id, name: 'After' } },
    ])

    expect(response.status).toBe(409)
    expect(response.results).toEqual([
      {
        ok: false,
        error: expect.objectContaining({
          code: 'CONFLICT',
          message: 'User with username "taken" already exists',
        }) as unknown,
      },
    ])
    expect(await readUser(database.handle.url, user.id)).toMatchObject({ given_name: 'Before' })
  })

  test('that throws writes nothing and fails with INTERNAL_SERVER_ERROR', async ({
    db,
    database,
  }) => {
    const user = await insertUser(db, { givenName: 'Before' })

    const response = await sendTest(db, [
      { path: 'test.renameThenThrow', input: { id: user.id, name: 'After' } },
    ])

    expect(response.status).toBe(500)
    expect(response.results).toEqual([
      { ok: false, error: expect.objectContaining({ code: 'INTERNAL_SERVER_ERROR' }) as unknown },
    ])
    expectNoInternals(response.text)
    expect(await readUser(database.handle.url, user.id)).toMatchObject({ given_name: 'Before' })
  })

  test('that the database refuses writes nothing and fails with INTERNAL_SERVER_ERROR', async ({
    db,
    database,
  }) => {
    const taken = await insertUser(db, { username: 'taken' })
    const user = await insertUser(db, { username: 'mine' })

    const response = await sendTest(db, [
      { path: 'test.takeUsername', input: { id: user.id, username: taken.username } },
    ])

    expect(response.status).toBe(500)
    expect(response.results).toEqual([
      {
        ok: false,
        error: expect.objectContaining({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Unknown error',
        }) as unknown,
      },
    ])
    expectNoInternals(response.text)
    expect(await readUser(database.handle.url, user.id)).toMatchObject({ username: 'mine' })
  })

  test('whose commit fails reaches the client as INTERNAL_SERVER_ERROR', async ({
    db,
    database,
  }) => {
    const taken = await insertUser(db, { username: 'taken' })
    const user = await insertUser(db, { givenName: 'Before', username: 'mine' })

    const response = await sendTest(db, [
      {
        path: 'test.renameThenSwallow',
        input: { id: user.id, name: 'After', username: taken.username },
      },
    ])

    expect(response.status).toBe(500)
    expect(response.results).toEqual([
      {
        ok: false,
        error: expect.objectContaining({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Unknown error',
        }) as unknown,
      },
    ])
    expectNoInternals(response.text)
    expect(await readUser(database.handle.url, user.id)).toMatchObject({
      given_name: 'Before',
      username: 'mine',
    })
  })

  test('whose output fails its schema is rolled back', async ({ db, database }) => {
    const user = await insertUser(db, { givenName: 'Before' })

    const response = await sendTest(db, [
      { path: 'test.renameBadOutput', input: { id: user.id, name: 'After' } },
    ])

    expect(response.results).toEqual([
      { ok: false, error: expect.objectContaining({ code: 'INTERNAL_SERVER_ERROR' }) as unknown },
    ])
    expect(await readUser(database.handle.url, user.id)).toMatchObject({ given_name: 'Before' })
  })
})

describe('a batch with a good and a failing mutation', () => {
  test.for(['good first', 'failing first'] as const)(
    '%s: 207, the good one committed, the failing one with its own error',
    async (order, { db, database }) => {
      const good = await insertUser(db, { givenName: 'Before' })
      const taken = await insertUser(db, { username: 'taken' })
      const failing = await insertUser(db, { username: 'mine' })

      const goodCall = { path: 'test.rename', input: { id: good.id, name: 'After' } }
      const failingCall = {
        path: 'test.takeUsername',
        input: { id: failing.id, username: taken.username },
      }
      const calls = order === 'good first' ? [goodCall, failingCall] : [failingCall, goodCall]

      const response = await sendTest(db, calls)

      const goodResult = { ok: true, data: good.id }
      const failingResult = {
        ok: false,
        error: expect.objectContaining({ code: 'INTERNAL_SERVER_ERROR' }) as unknown,
      }
      expect(response.status).toBe(207)
      expect(response.results).toEqual(
        order === 'good first' ? [goodResult, failingResult] : [failingResult, goodResult],
      )
      expectNoInternals(response.text)
      expect(await readUser(database.handle.url, good.id)).toMatchObject({ given_name: 'After' })
      expect(await readUser(database.handle.url, failing.id)).toMatchObject({ username: 'mine' })
    },
  )
})

describe('on a rollback-mode transaction', () => {
  test('a failing mutation rolls back to its savepoint and the transaction stays usable', async ({
    tx,
  }) => {
    const taken = await insertUser(tx, { username: 'taken' })
    const user = await insertUser(tx, { givenName: 'Before', username: 'mine' })
    const { context, dispose } = await createTestContext({ db: tx, session: null })
    onTestFinished(dispose)
    const caller = createTestRouterCaller(context)

    await caller.test.rename({ id: user.id, name: 'After' })
    const failing = caller.test.takeUsername({ id: user.id, username: taken.username ?? '' })

    await expect(failing).rejects.toBeInstanceOf(TRPCError)
    await expect(failing).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' })
    const [row] = await tx.execute<{ given_name: string; username: string }>(
      sql`SELECT given_name, username FROM users WHERE id = ${user.id}`,
    )
    expect(row).toEqual({ given_name: 'After', username: 'mine' })
  })
})

describe('in process', () => {
  test('a failing mutation writes nothing and a good one commits', async ({ db, database }) => {
    const user = await insertUser(db, { givenName: 'Before' })
    const { context, dispose } = await createTestContext({ db, session: null })
    onTestFinished(dispose)
    const caller = createTestRouterCaller(context)

    const failing = caller.test.renameThenFail({ id: user.id, name: 'Failed' })
    await expect(failing).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await readUser(database.handle.url, user.id)).toMatchObject({ given_name: 'Before' })

    await caller.test.rename({ id: user.id, name: 'After' })
    expect(await readUser(database.handle.url, user.id)).toMatchObject({ given_name: 'After' })
  })
})

describe('the transaction boundary', () => {
  test('a query opens no transaction, a mutation opens one', async ({ db }) => {
    const user = await insertUser(db, { givenName: 'Ada' })
    const transaction = vi.spyOn(db, 'transaction')
    onTestFinished(() => transaction.mockRestore())

    const query = await sendTest(db, [{ path: 'test.readName', input: { id: user.id } }], 'GET')
    expect(query.results).toEqual([{ ok: true, data: 'Ada' }])
    expect(transaction).not.toHaveBeenCalled()

    await sendTest(db, [{ path: 'test.rename', input: { id: user.id, name: 'Grace' } }])
    expect(transaction).toHaveBeenCalledTimes(1)
  })

  test('writes one log line per failed call, and none mentions the rollback', async ({ db }) => {
    const good = await insertUser(db)
    const taken = await insertUser(db, { username: 'taken' })
    const user = await insertUser(db)
    const warn = vi.spyOn(getLogger(), 'warn')
    const error = vi.spyOn(getLogger(), 'error')
    onTestFinished(() => {
      warn.mockRestore()
      error.mockRestore()
    })

    const response = await sendTest(db, [
      { path: 'test.rename', input: { id: good.id, name: 'Fine' } },
      { path: 'test.renameThenFail', input: { id: user.id, name: 'No' } },
      { path: 'test.takeUsername', input: { id: user.id, username: taken.username } },
      { path: 'test.renameThenSwallow', input: { id: user.id, name: 'No', username: 'taken' } },
    ])

    expect(response.results.map((result) => result.ok)).toEqual([true, false, false, false])
    const lines = [...warn.mock.calls, ...error.mock.calls]
    expect(lines).toHaveLength(3)
    for (const [message] of lines) expect(message).toBe('tRPC procedure failed')

    // Each line names its failure by class; the rollback's own signal is never one of them.
    const logged = lines.flatMap((args) => args.flatMap(failureTypesOf))
    expect(logged.length).toBeGreaterThan(0)
    expect(logged).not.toContain('RollbackSignal')
  })
})

describe('one handler serving several requests', () => {
  test('each request gets its own identity', async ({ db }) => {
    const ada = await insertUser(db)
    const grace = await insertUser(db)
    let session: TRPCSession | null = null
    const handler = createTRPCFetchHandler({
      endpoint: '/api/trpc',
      router: testRouter,
      database: db,
      auth: () => testAuth(session)(),
    })

    const whoami = async (as: TRPCSession | null) => {
      session = as
      const response = await readTRPCResponse(await handler(trpcQueryRequest('test.whoami')))
      return response.results[0]
    }

    expect(await whoami(testSession({ id: ada.id, email: ada.email }))).toEqual({
      ok: true,
      data: ada.id,
    })
    expect(await whoami(null)).toEqual({ ok: true, data: null })
    expect(await whoami(testSession({ id: grace.id, email: grace.email }))).toEqual({
      ok: true,
      data: grace.id,
    })
  })
})
