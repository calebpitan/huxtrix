import type z from 'zod'

import type { updateUserProfileInput } from '../usecases/user/update'

type UpdateProfileInput = z.input<typeof updateUserProfileInput>

/**
 * The input of `user.updateProfile` that sets `userId`'s name. The one place tests build it, so a
 * change to the procedure's input is a change here.
 */
export function updateProfileInput(
  userId: string,
  firstName: string,
  lastName = 'Tester',
): UpdateProfileInput {
  return { id: userId, data: { firstName, lastName, socials: [] } }
}
