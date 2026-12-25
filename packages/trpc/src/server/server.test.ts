import { type DatabaseSession, ID, datasource, sql } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'
import { getLogger } from '@hux/logger'
import { captureLogs } from '@hux/testing/logs'
import { createTRPCClient } from '@trpc/client'
import { TRPCError } from '@trpc/server'
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query'

import { Effect } from 'effect'
import { describe, expect, onTestFinished, vi } from 'vitest'
import z from 'zod'

import { test } from '../../test/database'
import { makeQueryClient } from '../react/query-client'
import { UserRepositoryDep } from '../services/injection'
import { testSession } from '../testing'
import type { TRPCSession, TRPCSessionFn } from './createContext'
import { errorReasonOf } from './errors/reasons'
import type { AppRouter } from './routers/app'
import { createServerTRPC } from './server'
import { createCallerFactory, createTRPCRouter, protectedProcedure, publicProcedure } from './trpc'

// Procedures of the test's own, so the caller is tested apart from any product rule.
const testRouter = createTRPCRouter({
  whoami: protectedProcedure.query(({ ctx }) => ctx.session.user.id),
  extraKey: publicProcedure
    .output(z.object({ id: z.string() }))
    .query(() => ({ id: 'kept', secret: 'dropped' }) as { id: string }),
  renameThenFail: publicProcedure
    .input(z.object({ id: ID, name: z.string() }))
    .mutation(({ ctx, input }) =>
      ctx.runEffect(
        Effect.gen(function* () {
          const repo = yield* UserRepositoryDep
          yield* Effect.promise(() =>
            repo.update(input.id, { name: { first: input.name, last: 'L' } }),
          )
          return yield* Effect.die(new Error('after the write'))
        }),
      ),
    ),
})
const createTestRouterCaller = createCallerFactory(testRouter)

function serverFor(db: DatabaseSession, auth: TRPCSessionFn) {
  const server = createServerTRPC({ database: db, auth })
  onTestFinished(server.dispose)
  return server
}

/** An `auth` that answers each call with the next deferred session, resolved by the test. */
function deferredAuth() {
  const pending: ((session: TRPCSession | null) => void)[] = []
  const auth = vi.fn<TRPCSessionFn>(
    () =>
      new Promise((resolve) => {
        pending.push(resolve)
      }),
  )
  return { auth, answer: (index: number, session: TRPCSession | null) => pending[index]?.(session) }
}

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

describe('createServerTRPC', () => {
  test("signed in, a protected procedure answers with the caller's own data", async ({ tx }) => {
    const user = await insertUser(tx)
    const request = serverFor(tx, () => Promise.resolve(testSession(user))).forRequest()

    expect(await createTestRouterCaller(request.getContext).whoami()).toBe(user.id)

    // The procedure takes the user from the session, so the answer is the visitor's own account.
    const updated = await request.caller.user.updateProfile({
      data: { firstName: 'Ada', lastName: 'Lovelace', socials: [] },
    })
    expect(updated).toMatchObject({ id: user.id, names: { first: 'Ada' } })
  })

  test('signed out, a protected procedure throws UNAUTHORIZED with no reason', async ({ tx }) => {
    const request = serverFor(tx, () => Promise.resolve(null)).forRequest()

    const error: unknown = await createTestRouterCaller(request.getContext)
      .whoami()
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(TRPCError)
    expect(error).toMatchObject({ code: 'UNAUTHORIZED' })
    expect(errorReasonOf(error)).toBeNull()
  })

  test("two interleaved requests with different sessions never see each other's data", async ({
    tx,
  }) => {
    const ada = await insertUser(tx)
    const grace = await insertUser(tx)
    const { auth, answer } = deferredAuth()
    const server = serverFor(tx, auth)
    const first = createTestRouterCaller(server.forRequest().getContext)
    const second = createTestRouterCaller(server.forRequest().getContext)

    // Both requests wait on their session; the second is answered first.
    const firstCalls = [first.whoami(), first.whoami()]
    const secondCalls = [second.whoami(), second.whoami()]
    await vi.waitFor(() => expect(auth).toHaveBeenCalledTimes(2))
    answer(1, testSession(grace))
    const secondLater = second.whoami()
    answer(0, testSession(ada))

    expect(await Promise.all(firstCalls)).toEqual([ada.id, ada.id])
    expect(await Promise.all([...secondCalls, secondLater])).toEqual([grace.id, grace.id, grace.id])
  })

  test('reads the session once per request object however many calls it makes', async ({ tx }) => {
    const user = await insertUser(tx)
    const auth = vi.fn<TRPCSessionFn>(() => Promise.resolve(testSession(user)))
    const server = serverFor(tx, auth)
    const request = server.forRequest()

    await Promise.all([
      request.caller.user.getByID({ id: user.id }),
      request.caller.user.getByID({ id: user.id }),
      createTestRouterCaller(request.getContext).whoami(),
    ])
    expect(auth).toHaveBeenCalledTimes(1)

    await server.forRequest().caller.user.getByID({ id: user.id })
    expect(auth).toHaveBeenCalledTimes(2)
  })

  test('validates the output in process', async ({ tx }) => {
    const user = await insertUser(tx)
    const request = serverFor(tx, () => Promise.resolve(null)).forRequest()

    const read = await request.caller.user.getByID({ id: user.id })
    expect(read.id).toBe(user.id)
    expect(read).not.toHaveProperty('email')

    expect(await createTestRouterCaller(request.getContext).extraKey()).toEqual({ id: 'kept' })
  })

  test('validates the input in process: a malformed id is BAD_REQUEST', async ({ tx }) => {
    const request = serverFor(tx, () => Promise.resolve(null)).forRequest()

    await expect(request.caller.user.getByID({ id: 'not-a-ulid' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
  })

  test('a mutation called in process runs in its own transaction', async ({ db, database }) => {
    const user = await insertUser(db, { givenName: 'Before' })
    const request = serverFor(db, () => Promise.resolve(testSession(user))).forRequest()

    await request.caller.user.updateProfile({
      data: { firstName: 'Committed', lastName: 'L', socials: [] },
    })
    expect(await readGivenName(database.handle.url, user.id)).toBe('Committed')

    await expect(
      createTestRouterCaller(request.getContext).renameThenFail({ id: user.id, name: 'Rolled' }),
    ).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' })
    expect(await readGivenName(database.handle.url, user.id)).toBe('Committed')
  })

  test("builds the browser's query keys, and its query options call in process", async ({ tx }) => {
    const user = await insertUser(tx)
    const request = serverFor(tx, () => Promise.resolve(null)).forRequest()
    const browser = createTRPCOptionsProxy<AppRouter>({
      client: createTRPCClient<AppRouter>({ links: [] }),
      queryClient: makeQueryClient(),
    })

    expect(request.trpc.user.getByID.queryKey({ id: user.id })).toEqual(
      browser.user.getByID.queryKey({ id: user.id }),
    )

    const read = await request.queryClient.fetchQuery(
      request.trpc.user.getByID.queryOptions({ id: user.id }),
    )
    expect(read.id).toBe(user.id)
  })

  test('each request object has its own query client', ({ tx }) => {
    const server = serverFor(tx, () => Promise.resolve(null))

    // A shared one would send one visitor's prefetched data to another.
    expect(server.forRequest().queryClient).not.toBe(server.forRequest().queryClient)
  })

  test('a session reader that throws is logged once, by policy, and the caller gets a fixed error', async ({
    tx,
  }) => {
    const secret = 'cookie for ada@example.test could not be decoded'
    const request = serverFor(tx, () => Promise.reject(new Error(secret))).forRequest()
    const logs = captureLogs(getLogger())

    const errors = await Promise.all([
      request.caller.user.getByID({ id: '01JF0000000000000000000000' }).catch((e: unknown) => e),
      createTestRouterCaller(request.getContext)
        .whoami()
        .catch((e: unknown) => e),
    ])

    for (const error of errors) {
      expect(error).toBeInstanceOf(TRPCError)
      expect(error).toMatchObject({ code: 'INTERNAL_SERVER_ERROR' })
      expect((error as Error).message).not.toContain('ada@')
    }
    expect(logs.levels.error.mock.calls.map(([message]) => message)).toEqual([
      'tRPC request failed',
    ])
    expect(logs.text()).not.toContain('ada@')
  })
})
