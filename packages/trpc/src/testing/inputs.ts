import type z from 'zod'

import type { updateUserProfileInput } from '../usecases/user/update'

type UpdateProfileInput = z.input<typeof updateUserProfileInput>

/**
 * The input of `user.updateProfile` that sets the caller's name. The procedure takes the user from
 * the session, so the input names nobody. The one place tests build it, so a change to the
 * procedure's input is a change here.
 */
export function updateProfileInput(firstName: string, lastName = 'Tester'): UpdateProfileInput {
  return { data: { firstName, lastName, socials: [] } }
}
