import { isReservedPath, isValidUsername } from '@hux/content'

import { Effect } from 'effect'

import { UserReadEntityMapper } from '../../entities/user'
import { UserNotFoundError } from '../../server/errors/user/notfound'
import { DatabaseSessionDep } from '../injection'

export function queryUserByID(id: string) {
  return Effect.gen(function* () {
    const db = yield* DatabaseSessionDep
    const user = yield* Effect.promise(() =>
      db.query.user.findFirst({
        where(fields, operators) {
          return operators.eq(fields.id, id)
        },
      }),
    )

    if (!user) {
      return yield* Effect.fail(new UserNotFoundError({ info: { label: 'id', value: id } }))
    }

    return UserReadEntityMapper.publicFromDict(user)
  })
}

/**
 * The account at a username, as both `/<username>` and a post's address look it up: one rule for
 * both. A string that cannot be a username (`isValidUsername`, length first) or that is one of the
 * app's own paths (`isReservedPath`, any case) is not found with no query, so no visitor input of
 * any size or content reaches the database, and the app's prefetched menu links cost nothing. Exact case, as stored,
 * and never a deleted account. The `lower` term lets `uq_users_username` serve the lookup.
 */
export function findUserByUsername(username: string) {
  return Effect.gen(function* () {
    if (!isValidUsername(username) || isReservedPath(username)) return undefined

    const db = yield* DatabaseSessionDep
    return yield* Effect.promise(() =>
      db.query.user.findFirst({
        where(fields, { and, eq, isNull, sql }) {
          return and(
            sql`lower(${fields.username}) = lower(${username})`,
            eq(fields.username, username),
            isNull(fields.deletedAt),
          )
        },
      }),
    )
  })
}

/**
 * The user's own error for a username nobody holds. It names at most the first 32 characters,
 * counted as code points so a cut never splits a character in two.
 */
export function userNotFoundByUsername(username: string) {
  const value = Array.from(username).slice(0, 32).join('')
  return new UserNotFoundError({ info: { label: 'username', value } })
}

export function queryUserByUsername(username: string) {
  return Effect.gen(function* () {
    const user = yield* findUserByUsername(username)
    if (!user) return yield* Effect.fail(userNotFoundByUsername(username))

    return UserReadEntityMapper.publicFromDict(user)
  })
}
