import { describe, expect, test } from 'vitest'

import { PublicUserReadEntity } from './user'

const publicUser = {
  id: '01JX0000000000000000000AAA',
  createdAt: new Date('2026-01-02T03:04:05.000Z'),
  updatedAt: new Date('2026-02-03T04:05:06.000Z'),
  avatar: 'https://cdn.example.test/ada.png',
  names: { first: 'Ada', last: 'Lovelace' },
  socials: [{ name: 'x' as const, url: 'https://x.com/ada' }],
  summary: 'Wrote the first program.',
  username: 'ada',
}

describe('PublicUserReadEntity', () => {
  test('drops an email and an accounts field handed to it', () => {
    const parsed = PublicUserReadEntity.parse({
      ...publicUser,
      email: { address: 'ada@example.test', verified: true, verifiedAt: new Date() },
      accounts: [{ provider: 'google', type: 'oidc' }],
    })

    expect(parsed).not.toHaveProperty('email')
    expect(parsed).not.toHaveProperty('accounts')
    expect(Object.keys(parsed).sort()).toEqual([
      'avatar',
      'createdAt',
      'id',
      'names',
      'socials',
      'summary',
      'updatedAt',
      'username',
    ])
  })

  test('parsing its own output again gives the same value', () => {
    const once = PublicUserReadEntity.parse(publicUser)
    const twice = PublicUserReadEntity.parse(once)

    expect(once.names).toEqual({ first: 'Ada', last: 'Lovelace', name: 'Ada Lovelace' })
    expect(twice).toEqual(once)
  })
})
