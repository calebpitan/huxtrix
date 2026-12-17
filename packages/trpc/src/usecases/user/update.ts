import { USERNAME_NOT_AVAILABLE, isReservedPath, isValidUsername } from '@hux/content'
import { SocialsVObject } from '@hux/datasource'

import { Effect, pipe } from 'effect'
import z from 'zod'

import { UserReadEntityMapper } from '../../entities/user'
import { UserExistsError } from '../../server/errors/user'
import { UserRepositoryDep } from '../../services/injection'

/**
 * The username rule from `@hux/content`: the length first, then a pattern that never backtracks,
 * and never one of the app's own paths, in any case (no lookup would ever find it).
 */
const UsernameInput = z
  .string()
  .refine(isValidUsername, { error: 'Invalid username' })
  .refine((value) => !isReservedPath(value), { error: USERNAME_NOT_AVAILABLE })

const checkIfUsernameTaken = (username: string) => {
  return pipe(
    UserRepositoryDep,
    Effect.flatMap((repo) => Effect.promise(() => repo.existsByUsername(username))),
    Effect.flatMap((exists) =>
      exists
        ? Effect.fail(new UserExistsError({ info: { label: 'username', value: username } }))
        : Effect.void,
    ),
  )
}

//////////////////////////////////////////////////////////////////////////////////////////////////
// UPDATE USER PROFILE
export const updateUserProfileInput = z.object({
  data: z.object({
    firstName: z.string(),
    lastName: z.string(),
    socials: z.array(SocialsVObject),
  }),
})

export function updateUserProfileUseCase(
  userId: string,
  input: z.infer<typeof updateUserProfileInput>,
) {
  return Effect.gen(function* () {
    const repo = yield* UserRepositoryDep

    const result = yield* Effect.promise(() =>
      repo.update(userId, {
        name: {
          first: input.data.firstName,
          last: input.data.lastName,
        },
        socials: input.data.socials,
      }),
    )

    if (result.isErr()) {
      return yield* Effect.fail(result.error)
    }

    return UserReadEntityMapper.fromAggregate(result.value)
  })
}

//////////////////////////////////////////////////////////////////////////////////////////////////
// UPDATE USERNAME
export const updateUsernameInput = z.object({
  data: z.object({ username: UsernameInput }),
})

export function updateUsernameUseCase(userId: string, input: z.infer<typeof updateUsernameInput>) {
  return Effect.gen(function* () {
    const repo = yield* UserRepositoryDep
    const current = yield* Effect.promise(() => repo.one(userId))

    if (current.isErr()) {
      return yield* Effect.fail(current.error)
    }

    if (current.value.username !== input.data.username) {
      yield* checkIfUsernameTaken(input.data.username)
    }

    const result = yield* Effect.promise(() =>
      repo.update(userId, {
        username: input.data.username,
      }),
    )

    if (result.isErr()) {
      return yield* Effect.fail(result.error)
    }

    return UserReadEntityMapper.fromAggregate(result.value)
  })
}

//////////////////////////////////////////////////////////////////////////////////////////////////
// UPDATE USER: Useful for doing initial user setup, for example, user's signed up with magic email
// don't get a chance to set their first name, last name, and user name, until now.
export const updateUserInput = z.object({
  data: z.object({
    firstName: z.string(),
    lastName: z.string(),
    username: UsernameInput,
  }),
})

export function updateUserUseCase(userId: string, input: z.infer<typeof updateUserInput>) {
  return Effect.gen(function* () {
    const repo = yield* UserRepositoryDep
    const current = yield* Effect.promise(() => repo.one(userId))

    if (current.isErr()) {
      return yield* Effect.fail(current.error)
    }

    if (current.value.username !== input.data.username) {
      yield* checkIfUsernameTaken(input.data.username)
    }

    const result = yield* Effect.promise(() =>
      repo.update(userId, {
        name: {
          first: input.data.firstName,
          last: input.data.lastName,
        },
        username: input.data.username,
      }),
    )

    if (result.isErr()) {
      return yield* Effect.fail(result.error)
    }

    return UserReadEntityMapper.fromAggregate(result.value)
  })
}
