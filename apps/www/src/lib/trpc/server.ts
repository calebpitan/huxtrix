import 'server-only'

import { type AppRouter, createExternalTRPC } from '@hux/trpc'

import { evaluate } from '../utils'

/**
 * The server's own loopback address for the API, for the server-side caller below. Server only:
 * the browser sends its calls to a path on the page's origin (`TRPCReactProvider`).
 */
function serverLoopbackUrl() {
  const base = evaluate(() => {
    if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
    return 'http://localhost:3000'
  })

  return `${base}/api/trpc`
}

export const trpc = createExternalTRPC<AppRouter>({ externalUrl: serverLoopbackUrl() })
