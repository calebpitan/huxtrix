import { inspect } from 'node:util'

import { ID, sql } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'
import { getLogger } from '@hux/logger'

import { Effect } from 'effect'
import { describe, expect, onTestFinished, vi } from 'vitest'
import z from 'zod'

import { test } from '../../test/database'
import { DatabaseSessionDep, UserRepositoryDep } from '../services/injection'
import { type TRPCCall, fetchTRPC, readTRPCResponse, trpcBatchRequest } from '../testing'
import { createTRPCRouter, publicProcedure } from './trpc'

// What an author types must never reach a log line or a response, whatever fails. Each procedure
// below fails in one of the ways a real one can, with the author's text in the statement or the
// input. The marker stands for that text.

const MARKER = `MARKER-69-${Math.random().toString(36).slice(2, 10)}`

const writeInput = z.object({ id: ID, text: z.string() })

const writeUsername = (id: string, text: string) =>
  Effect.flatMap(UserRepositoryDep, (repo) =>
    Effect.promise(() => repo.update(id, { username: text })),
  )

const leakRouter = createTRPCRouter({
  leak: createTRPCRouter({
    // The database refuses the statement; the rejection is a defect.
    defect: publicProcedure
      .input(writeInput)
      .mutation(({ ctx, input }) => ctx.runEffect(writeUsername(input.id, input.text))),

    // The same refusal kept as a typed failure: the driver's error is a plain `Error`.
    typed: publicProcedure.input(writeInput).mutation(({ ctx, input }) =>
      ctx.runEffect(
        Effect.flatMap(UserRepositoryDep, (repo) =>
          Effect.tryPromise({
            try: () => repo.update(input.id, { username: input.text }),
            catch: (error) => error as Error,
          }),
        ),
      ),
    ),

    // jsonb refuses a NUL; Postgres quotes the start of the JSON in its error.
    json: publicProcedure
      .input(z.object({ text: z.string() }))
      .mutation(({ ctx, input }) =>
        ctx.runEffect(
          Effect.flatMap(DatabaseSessionDep, (db) =>
            Effect.promise(() => db.execute(sql`select ${input.text}::text::jsonb`)),
          ),
        ),
      ),

    // Refused input: a value over its limit, and a record whose key is the author's text.
    input: publicProcedure
      .input(z.object({ title: z.string().max(5), counts: z.record(z.string(), z.number()) }))
      .mutation(() => 'unreachable'),
  }),
})

/** What the capture reads from a spy, whatever it spies on. */
interface Spied {
  mock: { calls: unknown[][] }
  mockRestore: () => void
}

/** Every argument of every log call and console write, as text that shows hidden fields too. */
function captureLogs() {
  const log = getLogger()
  const spies: Spied[] = [
    vi.spyOn(log, 'debug'),
    vi.spyOn(log, 'info'),
    vi.spyOn(log, 'warn'),
    vi.spyOn(log, 'error'),
    vi.spyOn(console, 'error').mockImplementation(() => undefined),
    vi.spyOn(console, 'warn').mockImplementation(() => undefined),
    vi.spyOn(console, 'log').mockImplementation(() => undefined),
  ]
  onTestFinished(() => {
    for (const spy of spies) spy.mockRestore()
  })

  return {
    count: () => spies.reduce((total, spy) => total + spy.mock.calls.length, 0),
    text: () =>
      spies
        .flatMap((spy) => spy.mock.calls)
        .map((args) => inspect(args, { depth: Infinity, showHidden: true }))
        .join('\n'),
  }
}

function send(db: Parameters<typeof fetchTRPC>[1]['db'], calls: TRPCCall[]) {
  return fetchTRPC(trpcBatchRequest(calls), { db, session: null, router: leakRouter }).then(
    readTRPCResponse,
  )
}

/** Driver and database text that must never leave the server. */
function expectNoDriverText(text: string) {
  expect(text).not.toMatch(/Failed query|params:|Failing row|JSON data|already exists|Key \(/)
}

describe('an author’s text in a failed call', () => {
  test('never reaches a log line or the response, whatever failed', async ({ db }) => {
    const taken = await insertUser(db, { username: `${MARKER}-taken` })
    const user = await insertUser(db)
    const logs = captureLogs()

    const read = await send(db, [
      { path: 'leak.defect', input: { id: user.id, text: taken.username } },
      { path: 'leak.typed', input: { id: user.id, text: taken.username } },
      { path: 'leak.json', input: { text: `[{"text":"${MARKER}\\u0000"}]` } },
      { path: 'leak.input', input: { title: MARKER, counts: { [MARKER]: 'x' } } },
    ])

    expect(read.results.map((result) => (result.ok ? 'ok' : result.error.code))).toEqual([
      'INTERNAL_SERVER_ERROR',
      'INTERNAL_SERVER_ERROR',
      'INTERNAL_SERVER_ERROR',
      'BAD_REQUEST',
    ])
    expect(logs.count()).toBe(4)
    expect(read.text).not.toContain(MARKER)
    expectNoDriverText(read.text)
    expect(logs.text()).not.toContain(MARKER)
    expectNoDriverText(logs.text())
  })

  test('in a body tRPC cannot parse never reaches a log line or the response', async ({ db }) => {
    const logs = captureLogs()
    const request = new Request('http://localhost/api/trpc/leak.input?batch=1', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: `{"0":{"json":{"title":"${MARKER}" oops`,
    })

    const read = await fetchTRPC(request, { db, session: null, router: leakRouter }).then(
      readTRPCResponse,
    )

    expect(read.status).toBe(400)
    expect(logs.count()).toBeGreaterThan(0)
    expect(read.text).not.toContain(MARKER)
    expect(logs.text()).not.toContain(MARKER)
  })
})
