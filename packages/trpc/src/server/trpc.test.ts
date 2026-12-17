import { insertUser } from '@hux/datasource/testing'
import { TRPCError } from '@trpc/server'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../test/database'
import { createTestCaller, createTestContext, testSession } from '../testing'
import { createCallerFactory, createTRPCRouter, protectedProcedure } from './trpc'

// A protected procedure of its own, so the session rule is tested apart from any product rule.
const guardRouter = createTRPCRouter({
  whoami: protectedProcedure.query(({ ctx }) => ctx.session.user.id),
})
const createGuardCaller = createCallerFactory(guardRouter)

describe('protectedProcedure', () => {
  test('rejects a caller with no session with UNAUTHORIZED', async ({ tx }) => {
    const user = await insertUser(tx)
    const { caller, dispose } = await createTestCaller({ db: tx, session: null })
    onTestFinished(dispose)

    const call = caller.user.updateProfile({
      id: user.id,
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
      id: user.id,
      data: { firstName: 'Ada', lastName: 'Lovelace', socials: [] },
    })

    expect(updated).toMatchObject({ id: user.id, name: { first: 'Ada', last: 'Lovelace' } })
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

  test('hands the procedure the session user id', async ({ tx }) => {
    const user = await insertUser(tx)
    const { context, dispose } = await createTestContext({ db: tx, session: testSession(user) })
    onTestFinished(dispose)

    expect(await createGuardCaller(context).whoami()).toBe(user.id)
  })
})
