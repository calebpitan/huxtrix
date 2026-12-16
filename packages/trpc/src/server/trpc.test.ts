import { insertUser } from '@hux/datasource/testing'
import { TRPCError } from '@trpc/server'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../test/database'
import { createTestCaller, testSession } from '../testing'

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
})
