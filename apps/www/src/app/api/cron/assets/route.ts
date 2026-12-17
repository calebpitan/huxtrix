import { createHash, timingSafeEqual } from 'node:crypto'

import { AssetRepository } from '@hux/datasource'
import { getLogger } from '@hux/logger'
import { cleanupAssets, storageFailureFields } from '@hux/trpc'

import { database } from '@/lib/datasource'
import { getStorage } from '@/lib/storage'

/** The cleanup works for at most `CLEANUP_BUDGET_MS` (50 s), under this. */
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'no-store' }

const digest = (value: string) => createHash('sha256').update(value).digest()

/**
 * True when the request carries `Authorization: Bearer <CRON_SECRET>`, as Vercel Cron sends it.
 * Compared in constant time on the digests, so neither the length nor a prefix leaks. With no
 * secret set, nothing is authorised.
 */
function isAuthorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const given = request.headers.get('authorization') ?? ''
  return timingSafeEqual(digest(given), digest(`Bearer ${secret}`))
}

/**
 * The daily asset cleanup, run by Vercel Cron (`vercel.json`). Answers 401 with no body without
 * the secret, 503 when the app has no storage, 200 with the counts, and 500 with no detail.
 */
export async function GET(request: Request) {
  if (!isAuthorised(request)) return new Response(null, { status: 401, headers: NO_STORE })

  try {
    const storage = getStorage()
    if (!storage) {
      return Response.json({ error: 'storage-unavailable' }, { status: 503, headers: NO_STORE })
    }
    const result = await cleanupAssets({ assets: new AssetRepository(database), storage })
    return Response.json(result, { headers: NO_STORE })
  } catch (error) {
    // Only what code wrote: the class name and a storage failure's fields. Never the message.
    const type = error instanceof Error && /^\w{1,64}$/.test(error.name) ? error.name : 'unknown'
    getLogger().error('asset cleanup failed', undefined, {
      type,
      storage: storageFailureFields(error),
    })
    return new Response(null, { status: 500, headers: NO_STORE })
  }
}
