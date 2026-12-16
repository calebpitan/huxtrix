import { appRouter, createTRPCFetchHandler } from '@hux/trpc'

import { auth } from '@/lib/auth/server'
import { database } from '@/lib/datasource'

let trpcHandler: ReturnType<typeof createTRPCFetchHandler> | undefined

// Built on the first request rather than at import, so importing the route reads nothing yet.
const handler = (req: Request) => {
  trpcHandler ??= createTRPCFetchHandler({
    endpoint: '/api/trpc',
    router: appRouter,
    database,
    auth,
  })
  return trpcHandler(req)
}

export { handler as GET, handler as POST }
