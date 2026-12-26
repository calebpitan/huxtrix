import 'server-only'

import type { TRPCRuntimeDependencies } from '@hux/trpc'

import { database } from '@/lib/datasource'
import { getStorage } from '@/lib/storage'

/**
 * What the API is given besides the session reader: the database and the object storage (none when
 * no storage variable is set). The route's handler and the in-process caller both read it here, so
 * the two cannot be built with different things. Call it on first use, not at import.
 */
export function trpcDependencies(): TRPCRuntimeDependencies {
  return { database, storage: getStorage() }
}
