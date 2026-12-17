import { isReservedPath, isValidUsername } from '@hux/content'

import { getSession } from '../auth/server'
import { classifyRefusal } from '../trpc/refusal'
import { getServerTRPC } from '../trpc/server'
import { User } from './types'

export type { User }

export async function getSessionUser() {
  const session = await getSession()

  if (!session) return null

  const { queryClient, trpc } = getServerTRPC()
  return await queryClient.fetchQuery(trpc.user.getByID.queryOptions({ id: session.user.id }))
}

/**
 * Resolves to `null` when no account has the username. Any other failure still rejects.
 */
export async function getUserByUsername(username: string) {
  // Not a username, or one of the app's own paths: nobody, with no procedure call. A value that is
  // not a string goes on to the procedure, which refuses it.
  if (typeof username === 'string' && (!isValidUsername(username) || isReservedPath(username))) {
    return null
  }

  const { queryClient, trpc } = getServerTRPC()

  try {
    return await queryClient.fetchQuery(trpc.user.getByUsername.queryOptions({ username }))
  } catch (error) {
    if (classifyRefusal(error) === 'not-found') return null
    throw error
  }
}
