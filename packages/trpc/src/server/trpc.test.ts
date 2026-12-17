import { insertUser } from '@hux/datasource/testing'
import { getLogger } from '@hux/logger'
import { TRPCError } from '@trpc/server'

import { describe, expect, onTestFinished, vi } from 'vitest'

import { test } from '../../test/database'
import { createTestCaller, createTestContext, createTestRuntime, testSession } from '../testing'
import { completedLogLevel } from './meta'
import {
  createCallerFactory,
  createTRPCContextInner,
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from './trpc'

// A protected procedure of its own, so the session rule is tested apart from any product rule.
const guardRouter = createTRPCRouter({
  whoami: protectedProcedure.query(({ ctx }) => ctx.session.user.id),
})
const createGuardCaller = createCallerFactory(guardRouter)

describe('protectedProcedure', () => {
  test('rejects a caller with no session with UNAUTHORIZED', async ({ tx }) => {
    const { caller, dispose } = await createTestCaller({ db: tx, session: null })
    onTestFinished(dispose)

    const call = caller.user.updateProfile({
      data: { firstName: 'Ada', lastName: 'Lovelace', socials: [] },
    })

    await expect(call).rejects.toBeInstanceOf(TRPCError)
    await expect(call).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })

  test('runs the procedure for a caller with a session', async ({ tx }) => {
    const user = await insertUser(tx)
    const { caller, dispose } = await createTestCaller({ db: tx, session: testSession(user) })
    onTestFinished(dispose)

    const updated = await caller.user.updateProfile({
      data: { firstName: 'Ada', lastName: 'Lovelace', socials: [] },
    })

    expect(updated).toMatchObject({ id: user.id, names: { first: 'Ada', last: 'Lovelace' } })
  })

  test.for([
    ['an empty user id', ''],
    ['no user id', undefined],
  ] as const)('rejects a session with %s with UNAUTHORIZED', async ([, id], { tx }) => {
    const user = await insertUser(tx)
    // The session is malformed on purpose: the guard is what refuses it.
    const session = { ...testSession(user), user: { ...testSession(user).user, id } } as never
    const { context, dispose } = await createTestContext({ db: tx, session })
    onTestFinished(dispose)

    await expect(createGuardCaller(context).whoami()).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
  })

  test.for([
    ['an empty email', ''],
    ['no email', undefined],
  ] as const)(
    'rejects a session with a user id and %s with UNAUTHORIZED',
    async ([, email], { tx }) => {
      const user = await insertUser(tx)
      // The session is malformed on purpose: the guard is what refuses it.
      const session = { ...testSession(user), user: { ...testSession(user).user, email } } as never
      const { context, dispose } = await createTestContext({ db: tx, session })
      onTestFinished(dispose)

      await expect(createGuardCaller(context).whoami()).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      })
    },
  )

  test('hands the procedure the session user id', async ({ tx }) => {
    const user = await insertUser(tx)
    const { context, dispose } = await createTestContext({ db: tx, session: testSession(user) })
    onTestFinished(dispose)

    expect(await createGuardCaller(context).whoami()).toBe(user.id)
  })

  // A Server Component calls in process: there is no HTTP request, so the context has no `req`.
  test('runs for a signed-in caller whose context has no request', async ({ tx }) => {
    const user = await insertUser(tx)
    const runtime = createTestRuntime(tx, testSession(user))
    onTestFinished(() => runtime.dispose())
    const createInner = await runtime.runPromise(createTRPCContextInner)
    const context = await createInner({ session: testSession(user), runtime })

    expect(context.req).toBeUndefined()
    expect(await createGuardCaller(context).whoami()).toBe(user.id)
  })
})

// Procedures that only succeed or fail, so the completion line is tested apart from any work.
const levelRouter = createTRPCRouter({
  autosave: publicProcedure.meta({ completedLog: 'debug' }).mutation(() => 'saved'),
  failingAutosave: publicProcedure.meta({ completedLog: 'debug' }).mutation(() => {
    throw new TRPCError({ code: 'CONFLICT' })
  }),
  rename: publicProcedure.mutation(() => 'renamed'),
  read: publicProcedure.query(() => 'read'),
  loudRead: publicProcedure.meta({ completedLog: 'info' }).query(() => 'read'),
})
const createLevelCaller = createCallerFactory(levelRouter)

/** The procedures that wrote a completion line at each level. */
function captureCompletions() {
  const log = getLogger()
  const spies = { debug: vi.spyOn(log, 'debug'), info: vi.spyOn(log, 'info') }
  const warn = vi.spyOn(log, 'warn')
  onTestFinished(() => {
    spies.debug.mockRestore()
    spies.info.mockRestore()
    warn.mockRestore()
  })
  const completed = (spy: { mock: { calls: unknown[][] } }) =>
    spy.mock.calls.flatMap(([message, fields]) =>
      message === 'tRPC procedure completed' &&
      typeof fields === 'object' &&
      fields !== null &&
      'path' in fields
        ? [fields.path]
        : [],
    )
  return {
    debug: () => completed(spies.debug),
    info: () => completed(spies.info),
    warned: () => warn.mock.calls.length,
  }
}

describe('the completion line', () => {
  test('is debug for a procedure that asks for it, and the defaults are unchanged', async ({
    tx,
  }) => {
    const { context, dispose } = await createTestContext({ db: tx, session: null })
    onTestFinished(dispose)
    const caller = createLevelCaller(context)
    const lines = captureCompletions()

    await caller.autosave()
    await caller.rename()
    await caller.read()
    await caller.loudRead()

    expect(lines.debug()).toEqual(['autosave', 'read'])
    expect(lines.info()).toEqual(['rename', 'loudRead'])
  })

  test('does not quiet a failure: a failed autosave still warns', async ({ tx }) => {
    const { context, dispose } = await createTestContext({ db: tx, session: null })
    onTestFinished(dispose)
    const lines = captureCompletions()

    await expect(createLevelCaller(context).failingAutosave()).rejects.toMatchObject({
      code: 'CONFLICT',
    })

    expect(lines.warned()).toBe(1)
    expect([...lines.debug(), ...lines.info()]).toEqual([])
  })

  test('completedLogLevel', () => {
    expect(completedLogLevel('mutation', undefined)).toBe('info')
    expect(completedLogLevel('query', {})).toBe('debug')
    expect(completedLogLevel('mutation', { completedLog: 'debug' })).toBe('debug')
    expect(completedLogLevel('query', { completedLog: 'info' })).toBe('info')
  })
})
