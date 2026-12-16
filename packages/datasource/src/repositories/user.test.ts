import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { NoResultFoundError } from '../errors'
import { insertAccount, insertUser } from '../testing'
import { UserRepository } from './user'

describe('UserRepository.existsByUsername', () => {
  test('is true for a username that exists', async ({ tx }) => {
    await insertUser(tx, { username: 'ada' })

    expect(await new UserRepository(tx).existsByUsername('ada')).toBe(true)
  })

  test('is false for a username nobody has', async ({ tx }) => {
    await insertUser(tx, { username: 'ada' })

    expect(await new UserRepository(tx).existsByUsername('grace')).toBe(false)
  })

  test('is false for a soft-deleted user unless deleted users are included', async ({ tx }) => {
    await insertUser(tx, { username: 'ada', deletedAt: new Date('2026-01-01T00:00:00Z') })
    const repo = new UserRepository(tx)

    expect(await repo.existsByUsername('ada')).toBe(false)
    expect(await repo.existsByUsername('ada', { redacted: 'include' })).toBe(true)
  })
})

describe('UserRepository.find', () => {
  test("loads the user's accounts", async ({ tx }) => {
    const user = await insertUser(tx)
    const account = await insertAccount(tx, user.id, { providerAccountId: 'google-ada' })

    const found = await new UserRepository(tx).find(user.id)

    expect(found?.accounts).toEqual([
      expect.objectContaining({
        id: account.id,
        userId: user.id,
        provider: { accountId: 'google-ada', name: 'google' },
      }),
    ])
  })
})

describe('UserRepository.update', () => {
  test('changes the row and returns the mapped entity', async ({ tx }) => {
    const user = await insertUser(tx, { givenName: 'Ada', familyName: 'Byron', username: 'ada' })

    const result = await new UserRepository(tx).update(user.id, {
      username: 'lovelace',
      name: { first: 'Ada', last: 'Lovelace' },
    })

    expect(result.isOk()).toBe(true)
    const entity = result._unsafeUnwrap()
    expect(entity).toMatchObject({
      id: user.id,
      username: 'lovelace',
      name: { first: 'Ada', last: 'Lovelace' },
      email: { address: user.email },
    })

    const stored = await new UserRepository(tx).find(user.id)
    expect(stored?.username).toBe('lovelace')
    expect(stored?.name).toEqual({ first: 'Ada', last: 'Lovelace' })
  })

  test('returns NoResultFoundError for an id with no row', async ({ tx }) => {
    const result = await new UserRepository(tx).update('01JZ0000000000000000000000', {
      username: 'nobody',
    })

    expect(result.isErr()).toBe(true)
    expect(result._unsafeUnwrapErr()).toBeInstanceOf(NoResultFoundError)
  })
})
