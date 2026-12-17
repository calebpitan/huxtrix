import { type DatabaseSession, sql } from '@hux/datasource'
import { insertUser } from '@hux/datasource/testing'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../../../test/database'
import { createTestCaller, testSession } from '../../../testing'

type Caller = Awaited<ReturnType<typeof createTestCaller>>['caller']

interface Names {
  given_name: string
  family_name: string
  username: string | null
}

const CALLER: Names = { given_name: 'Before', family_name: 'Caller', username: 'caller' }
const OTHER: Names = { given_name: 'Other', family_name: 'User', username: 'other' }

/**
 * Each update procedure, sent an input that also names another user's id, as a client written
 * before #64 or a hostile one would send it. The input schemas hold no id, so the key is dropped;
 * the cast stands in for a client that ignores the types. `after` is the caller's row afterwards.
 */
const UPDATES = [
  {
    path: 'user.update',
    call: (caller: Caller, id: string) =>
      caller.user.update({
        id,
        data: { firstName: 'New', lastName: 'Name', username: 'renamed' },
      } as never),
    after: { given_name: 'New', family_name: 'Name', username: 'renamed' },
  },
  {
    path: 'user.updateProfile',
    call: (caller: Caller, id: string) =>
      caller.user.updateProfile({
        id,
        data: { firstName: 'New', lastName: 'Name', socials: [] },
      } as never),
    after: { given_name: 'New', family_name: 'Name', username: 'caller' },
  },
  {
    path: 'user.updateUsername',
    call: (caller: Caller, id: string) =>
      caller.user.updateUsername({ id, data: { username: 'renamed' } } as never),
    after: { given_name: 'Before', family_name: 'Caller', username: 'renamed' },
  },
] as const

async function readNames(tx: Pick<DatabaseSession, 'execute'>, id: string) {
  const [row] = await tx.execute<Names & Record<string, unknown>>(
    sql`SELECT given_name, family_name, username FROM users WHERE id = ${id}`,
  )

  return row
}

describe('the user update procedures act on the signed-in caller alone (#64)', () => {
  test.for(UPDATES)(
    '$path changes the caller, and leaves the user its input names untouched',
    async ({ call, after }, { tx }) => {
      const me = await insertUser(tx, {
        givenName: CALLER.given_name,
        familyName: CALLER.family_name,
        username: CALLER.username,
      })
      const other = await insertUser(tx, {
        givenName: OTHER.given_name,
        familyName: OTHER.family_name,
        username: OTHER.username,
      })
      const { caller, dispose } = await createTestCaller({ db: tx, session: testSession(me) })
      onTestFinished(dispose)

      const answer = await call(caller, other.id)

      // The answer is the caller's own record, so the address in it is the caller's own.
      expect(answer).toMatchObject({ id: me.id, email: { address: me.email } })
      expect(await readNames(tx, other.id)).toEqual(OTHER)
      expect(await readNames(tx, me.id)).toEqual(after)
    },
  )

  test.for(UPDATES)('$path is refused signed out, and changes nobody', async ({ call }, { tx }) => {
    const other = await insertUser(tx, {
      givenName: OTHER.given_name,
      familyName: OTHER.family_name,
      username: OTHER.username,
    })
    const { caller, dispose } = await createTestCaller({ db: tx, session: null })
    onTestFinished(dispose)

    await expect(call(caller, other.id)).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect(await readNames(tx, other.id)).toEqual(OTHER)
  })
})

describe('user.updateUsername applies the username rule (#85)', () => {
  test.for([
    { name: 'a near miss the old pattern took seconds on', username: `${'a'.repeat(28)}!` },
    { name: 'a 100,000-character name', username: 'a'.repeat(100_000) },
    { name: 'a 100,000-character near miss', username: `${'a'.repeat(100_000)}!` },
    { name: 'one character over the limit', username: 'a'.repeat(31) },
  ])('refuses $name as BAD_REQUEST, and changes nothing', async ({ username }, { tx }) => {
    const me = await insertUser(tx, { username: CALLER.username })
    const { caller, dispose } = await createTestCaller({ db: tx, session: testSession(me) })
    onTestFinished(dispose)

    await expect(caller.user.updateUsername({ data: { username } })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
    expect((await readNames(tx, me.id))?.username).toBe(CALLER.username)
  })

  test('accepts a name of exactly 30 characters', async ({ tx }) => {
    const me = await insertUser(tx, { username: CALLER.username })
    const { caller, dispose } = await createTestCaller({ db: tx, session: testSession(me) })
    onTestFinished(dispose)

    const username = `a${'b1'.repeat(14)}c`
    await caller.user.updateUsername({ data: { username } })
    expect((await readNames(tx, me.id))?.username).toBe(username)
  })
})

describe('a reserved name is refused at save: no lookup would ever find it (#77)', () => {
  const SAVES = [
    {
      path: 'user.updateUsername',
      call: (caller: Caller, username: string) =>
        caller.user.updateUsername({ data: { username } }),
    },
    {
      path: 'user.update',
      call: (caller: Caller, username: string) =>
        caller.user.update({ data: { firstName: 'Ada', lastName: 'L', username } }),
    },
  ]
  const RESERVED = ['settings', 'Bookmarks', 'ROBOTS.TXT', 'favicon.ico', 'admin']

  test.for(SAVES.flatMap((save) => RESERVED.map((username) => ({ ...save, username }))))(
    '$path refuses $username as not available, and changes nothing',
    async ({ call, username }, { tx }) => {
      const me = await insertUser(tx, { username: CALLER.username })
      const { caller, dispose } = await createTestCaller({ db: tx, session: testSession(me) })
      onTestFinished(dispose)

      const error: unknown = await call(caller, username).catch((reason: unknown) => reason)
      expect(error).toMatchObject({ code: 'BAD_REQUEST' })
      expect(String((error as Error).message)).toContain('That username is not available.')
      expect((await readNames(tx, me.id))?.username).toBe(CALLER.username)
    },
  )
})
