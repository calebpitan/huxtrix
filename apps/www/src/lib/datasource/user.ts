import { isReservedPath, isValidUsername } from '@hux/content'
import { TRPCError } from '@trpc/server'

import { getSession } from '../auth/server'
import { ServerCallError, classifyRefusal } from '../trpc/refusal'
import { getServerTRPC } from '../trpc/server'
import { User } from './types'

export type { User }

/**
 * The signed-in visitor's account, or `null` when no one is signed in. Read through the request's
 * query client, so the root layout dehydrates it for the browser's `user.getByID`.
 *
 * Any failure rejects with a `ServerCallError`, never with the procedure's `TRPCError`, whose message
 * can hold the id. Its callers wrap every page (the root layout, the app bar, the error pages), so
 * a refusal is not turned into a 401 or a 404 here: that would replace every page, the error pages
 * included. The procedure has already logged the failure.
 */
export async function getSessionUser() {
  const session = await getSession()

  if (!session) return null

  const { queryClient, trpc } = getServerTRPC()
  try {
    return await queryClient.fetchQuery(trpc.user.getByID.queryOptions({ id: session.user.id }))
  } catch (error) {
    throw new ServerCallError(error instanceof TRPCError ? error.code : 'UNKNOWN')
  }
}

/**
 * Resolves to `null` when no account has the username. Any other failure still rejects.
 *
 * Read through `caller`, not the query client: the server renders the result and the browser never
 * queries it, so nothing is dehydrated, and a lookup that fails leaves no rejected query behind.
 */
export async function getUserByUsername(username: string) {
  // Not a username, or one of the app's own paths: nobody, with no procedure call. A value that is
  // not a string goes on to the procedure, which refuses it.
  if (typeof username === 'string' && (!isValidUsername(username) || isReservedPath(username))) {
    return null
  }

  const { caller } = getServerTRPC()

  try {
    return await caller.user.getByUsername({ username })
  } catch (error) {
    if (classifyRefusal(error) === 'not-found') return null
    throw error
  }
}
