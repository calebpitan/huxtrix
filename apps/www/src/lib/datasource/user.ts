import { isReservedPath, isValidUsername } from '@hux/content'
import { type AppRouter, getQueryClient } from '@hux/trpc'
import { TRPCClientError } from '@trpc/client'

import { auth } from '../auth/server'
import { trpc } from '../trpc/server'
import { User } from './types'

export type { User }

export async function getSessionUser() {
  const session = await auth()

  if (!session) return null

  const qc = getQueryClient()
  return await qc.fetchQuery(
    trpc.user.getByID.queryOptions({
      id: session.user.id,
    }),
  )
}

function isNotFoundError(error: unknown) {
  if (!(error instanceof TRPCClientError)) return false

  const { data } = error as TRPCClientError<AppRouter>
  return data?.code === 'NOT_FOUND'
}

/**
 * Resolves to `null` when no account has the username. Any other failure still rejects.
 */
export async function getUserByUsername(username: string) {
  // Not a username, or one of the app's own paths: nobody, with no procedure call.
  if (!isValidUsername(username) || isReservedPath(username)) return null

  const qc = getQueryClient()

  try {
    return await qc.fetchQuery(
      trpc.user.getByUsername.queryOptions({
        username,
      }),
    )
  } catch (error) {
    if (isNotFoundError(error)) return null
    throw error
  }
}
