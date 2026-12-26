import 'server-only'

import { type R2StorageConfig, r2Endpoint } from '@hux/trpc'

/** The variables that configure object storage. All are set, or none is. */
export const STORAGE_VARIABLES = [
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_UPLOADS_BUCKET',
  'R2_IMAGES_BUCKET',
  'IMAGES_BASE_URL',
] as const

/** A partial storage configuration. The message names the missing variables, never a value. */
export class StorageConfigError extends Error {
  override name = 'StorageConfigError'

  constructor(missing: readonly string[]) {
    super(`Object storage is partly configured. Missing: ${missing.join(', ')}`)
  }
}

type Env = Partial<Record<string, string | undefined>>

/**
 * The storage configuration from `env`, or `null` when none of `STORAGE_VARIABLES` is set (a
 * developer with no bucket, CI, the tests): the app then runs, and uploads answer
 * `storage-unavailable`. Throws `StorageConfigError` for a partial set. `R2_ENDPOINT` replaces the
 * account's endpoint, for a test server only.
 */
export function readStorageConfig(
  env: Env,
  endpointOf: (accountId: string) => string,
): R2StorageConfig | null {
  const value = (name: string) => {
    const raw = env[name]
    return raw === undefined || raw.trim() === '' ? undefined : raw
  }
  const missing = STORAGE_VARIABLES.filter((name) => value(name) === undefined)
  if (missing.length === STORAGE_VARIABLES.length) return null
  if (missing.length > 0) throw new StorageConfigError(missing)

  const required = (name: (typeof STORAGE_VARIABLES)[number]) => value(name) ?? ''
  return {
    endpoint: value('R2_ENDPOINT') ?? endpointOf(required('R2_ACCOUNT_ID')),
    region: 'auto',
    accessKeyId: required('R2_ACCESS_KEY_ID'),
    secretAccessKey: required('R2_SECRET_ACCESS_KEY'),
    uploadsBucket: required('R2_UPLOADS_BUCKET'),
    imagesBucket: required('R2_IMAGES_BUCKET'),
    imagesBaseUrl: required('IMAGES_BASE_URL'),
  }
}

/**
 * The app's storage configuration, read once, at import, as `config/server.ts` reads the rest.
 * `null` when none of `STORAGE_VARIABLES` is set. A partial set throws `StorageConfigError` here,
 * so `next build` fails while it collects the routes that import this, and a deployment never
 * starts with storage half configured; no request ever throws for it.
 */
export const storageConfig: R2StorageConfig | null = readStorageConfig(process.env, r2Endpoint)
