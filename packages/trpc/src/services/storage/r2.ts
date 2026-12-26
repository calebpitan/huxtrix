import { AwsClient } from 'aws4fetch'

import { ObjectTooLargeError, StorageRequestError } from './errors'
import { assertKey, normaliseBaseUrl, publicUrlFor } from './keys'
import { type SendDependencies, type Sent, type SignedRequest, send } from './send'
import type {
  Bucket,
  CallOptions,
  ObjectMetadata,
  SignUploadInput,
  SignedUpload,
  Storage,
  StorageOperation,
  StoredObject,
} from './types'

export interface R2StorageConfig {
  /** The S3 API endpoint: `r2Endpoint(accountId)`, or a test server */
  endpoint: string
  /** `auto` for R2 */
  region: string
  accessKeyId: string
  secretAccessKey: string
  uploadsBucket: string
  imagesBucket: string
  /** The image host, such as `https://images.example.com` */
  imagesBaseUrl: string
}

export interface R2StorageDependencies extends SendDependencies {
  /** The clock signatures are dated with */
  now: () => Date
}

/** R2's S3 API endpoint for an account. Presigned URLs work only on it, not on a custom domain. */
export function r2Endpoint(accountId: string): string {
  return `https://${accountId}.r2.cloudflarestorage.com`
}

/** `20261217T031500Z`, the form SigV4 dates take */
function amzDate(date: Date): string {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, '')
}

/**
 * Reads a body, stopping as soon as it passes `maxBytes`, or when `signal` aborts: the attempt's
 * timer, which keeps running while the body arrives. A real `fetch` body errors on that abort by
 * itself; the explicit wait covers any body that does not.
 */
async function readCapped(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (declared > maxBytes) {
    await response.body?.cancel()
    throw new ObjectTooLargeError(maxBytes)
  }
  if (!response.body) return new Uint8Array()

  const reader = response.body.getReader()
  const aborted = new Promise<never>((_resolve, reject) => {
    const onAbort = () => {
      reject(new Error('aborted'))
    }
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
  })
  // Nothing awaits it when the body finishes first.
  aborted.catch(() => undefined)

  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await Promise.race([reader.read(), aborted]).catch(
      async (error: unknown) => {
        await reader.cancel().catch(() => undefined)
        throw error
      },
    )
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new ObjectTooLargeError(maxBytes)
    }
    chunks.push(value)
  }

  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

/**
 * Object storage on Cloudflare R2 through its S3 API, path-style. `aws4fetch` only signs: its own
 * `fetch`, which retries 5xx and 429 up to ten times with no timeout, is never called. Requests go
 * through `send`, with the timeouts and retries in `RETRY_POLICIES`.
 */
export function createR2Storage(
  config: R2StorageConfig,
  dependencies: Partial<R2StorageDependencies> = {},
): Storage {
  const deps: R2StorageDependencies = {
    fetch: dependencies.fetch ?? globalThis.fetch,
    random: dependencies.random ?? Math.random,
    now: dependencies.now ?? (() => new Date()),
  }
  const aws = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: 's3',
    region: config.region,
    retries: 0,
  })
  const endpoint = config.endpoint.replace(/\/+$/, '')
  const imagesBase = normaliseBaseUrl(config.imagesBaseUrl)
  const buckets: Record<Bucket, string> = {
    uploads: config.uploadsBucket,
    images: config.imagesBucket,
  }

  const objectUrl = (bucket: Bucket, key: string) =>
    new URL(`${endpoint}/${encodeURIComponent(buckets[bucket])}/${assertKey(key)}`)

  const request = (
    operation: StorageOperation,
    method: string,
    bucket: Bucket,
    key: string,
    options: CallOptions | undefined,
    init: { headers?: Record<string, string>; body?: Uint8Array } = {},
  ): Promise<Sent> => {
    const url = objectUrl(bucket, key)
    // Signed afresh for each attempt; sent as an address and an init (see `SignedRequest`).
    const build = async (): Promise<SignedRequest> => {
      const signed = await aws.sign(url.toString(), {
        method,
        headers: init.headers,
        body: init.body,
        aws: { datetime: amzDate(deps.now()), allHeaders: true },
      })
      return { url: signed.url, method, headers: signed.headers, body: init.body }
    }
    return send(operation, build, deps, options?.signal)
  }

  const fail = (operation: StorageOperation, response: Response): never => {
    throw new StorageRequestError(operation, { kind: 'status', status: response.status })
  }

  return {
    async signUpload(input: SignUploadInput): Promise<SignedUpload> {
      const now = deps.now()
      const url = objectUrl('uploads', input.key)
      url.searchParams.set('X-Amz-Expires', String(input.expiresInSeconds))
      const signed = await aws.sign(url.toString(), {
        method: 'PUT',
        headers: { 'content-type': input.contentType, 'content-length': String(input.byteSize) },
        aws: { signQuery: true, allHeaders: true, datetime: amzDate(now) },
      })
      return {
        url: signed.url,
        headers: { 'content-type': input.contentType },
        expiresAt: new Date(now.getTime() + input.expiresInSeconds * 1000),
      }
    },

    async head(bucket, key, options): Promise<StoredObject | null> {
      const { response, release } = await request('head', 'HEAD', bucket, key, options)
      release()
      if (response.status === 404) return null
      if (!response.ok) fail('head', response)
      return {
        byteSize: Number(response.headers.get('content-length') ?? 0),
        contentType: response.headers.get('content-type') ?? undefined,
        cacheControl: response.headers.get('cache-control') ?? undefined,
      }
    },

    async read(bucket, key, maxBytes, options): Promise<Uint8Array | null> {
      const { response, signal, release } = await request('read', 'GET', bucket, key, options)
      try {
        if (response.status === 404) {
          await response.body?.cancel()
          return null
        }
        if (!response.ok) {
          await response.body?.cancel()
          fail('read', response)
        }
        return await readCapped(response, maxBytes, signal)
      } catch (error) {
        if (error instanceof ObjectTooLargeError || error instanceof StorageRequestError)
          throw error
        // The attempt's signal aborts on its own timer or on the caller's deadline.
        const kind = options?.signal?.aborted ? 'aborted' : signal.aborted ? 'timeout' : 'network'
        throw new StorageRequestError('read', { kind })
      } finally {
        release()
      }
    },

    async write(bucket, key, body, metadata: ObjectMetadata, options): Promise<void> {
      const { response, release } = await request('write', 'PUT', bucket, key, options, {
        headers: { 'content-type': metadata.contentType, 'cache-control': metadata.cacheControl },
        body,
      })
      release()
      await response.body?.cancel()
      if (!response.ok) fail('write', response)
    },

    async delete(bucket, key, options): Promise<void> {
      const { response, release } = await request('delete', 'DELETE', bucket, key, options)
      release()
      await response.body?.cancel()
      if (!response.ok && response.status !== 404) fail('delete', response)
    },

    publicUrl(key: string): string {
      return publicUrlFor(imagesBase, key)
    },
  }
}
