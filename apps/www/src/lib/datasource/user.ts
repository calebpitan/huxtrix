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
 *
 * Read through `caller`, not the query client: the server renders the result and the browser never
 * queries it, so nothing is dehydrated, and a lookup that fails leaves no rejected query behind.
 */
export async function getUserByUsername(username: string) {
  const { caller } = getServerTRPC()

  try {
    return await caller.user.getByUsername({ username })
  } catch (error) {
    if (classifyRefusal(error) === 'not-found') return null
    throw error
  }
}
