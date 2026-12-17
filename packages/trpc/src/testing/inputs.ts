import { ulid } from '@hux/datasource'

import type z from 'zod'

import type { saveDraftInput } from '../usecases/draft/input'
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

export type DraftSaveInput = z.input<typeof saveDraftInput>

/**
 * A `draft.save` input for draft `id`: a first save (base revision 0) with a fresh save id and no
 * changes, unless `overrides` says otherwise. The one place tests build it.
 */
export function draftSave(id: string, overrides: Partial<DraftSaveInput> = {}): DraftSaveInput {
  return { id, baseRevision: 0, saveId: ulid(), changes: {}, ...overrides }
}
