import { appRouter, createTRPCFetchHandler } from '@hux/trpc'

import { auth } from '@/lib/auth/server'
import { database } from '@/lib/datasource'
import { getStorage } from '@/lib/storage'

/**
 * Seconds a call may run on Vercel. `asset.confirm` reads, re-encodes, and writes an image inside
 * its 45 s budget (`CONFIRM_BUDGET_MS`), and its claim (`CONFIRM_LEASE_SECONDS`, 120 s) outlives
 * this with room to spare. `route.test.ts` pins both.
 */
export const maxDuration = 60

let trpcHandler: ReturnType<typeof createTRPCFetchHandler> | undefined

// Built on the first request rather than at import, so importing the route reads nothing yet.
const handler = (req: Request) => {
  trpcHandler ??= createTRPCFetchHandler({
    // The same path as this route's folder, and as `TRPC_PATH` in `packages/trpc/src/react/client.tsx`,
    // where the browser sends its calls. Change all three together.
    endpoint: '/api/trpc',
    router: appRouter,
    database,
    auth,
    storage: getStorage(),
  })
  return trpcHandler(req)
}

export { handler as GET, handler as POST }
