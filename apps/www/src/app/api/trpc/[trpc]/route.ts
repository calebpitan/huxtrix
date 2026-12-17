import { appRouter, createTRPCFetchHandler } from '@hux/trpc'

import { auth } from '@/lib/auth/server'
import { trpcDependencies } from '@/lib/trpc/dependencies'

let trpcHandler: ReturnType<typeof createTRPCFetchHandler> | undefined

// Built on the first request rather than at import, so importing the route reads nothing yet.
const handler = (req: Request) => {
  trpcHandler ??= createTRPCFetchHandler({
    // The same path as this route's folder, and as `TRPC_PATH` in `packages/trpc/src/react/client.tsx`,
    // where the browser sends its calls. Change all three together.
    endpoint: '/api/trpc',
    router: appRouter,
    ...trpcDependencies(),
    auth,
  })
  return trpcHandler(req)
}

export { handler as GET, handler as POST }
