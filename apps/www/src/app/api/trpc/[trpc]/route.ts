import { appRouter, createTRPCFetchHandler } from '@hux/trpc'

import { auth } from '@/lib/auth/server'
import { database } from '@/lib/datasource'

const handler = createTRPCFetchHandler({
  endpoint: '/api/trpc',
  router: appRouter,
  database,
  auth,
})

export { handler as GET, handler as POST }
