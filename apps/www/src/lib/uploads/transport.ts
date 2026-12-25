import type { UploadClient } from '@hux/trpc/react'
import { TRPCClientError } from '@trpc/client'

import { type PutOptions, sendPut } from './put'
import { type CallFailure, UploadCallError, type UploadTransport } from './session'

interface ErrorData {
  httpStatus?: unknown
  reason?: unknown
}

/**
 * How a tRPC call failed, without its message: a refusal keeps the server's reason and status; a
 * call that never got an answer is the network; any other failure is the server's.
 */
export function callFailureOf(error: unknown): CallFailure {
  if (error instanceof UploadCallError) return error.failure
  if (!(error instanceof TRPCClientError)) return { kind: 'network' }
  const data = (error as TRPCClientError<never>).data as ErrorData | undefined
  const status = typeof data?.httpStatus === 'number' ? data.httpStatus : null
  const reason = typeof data?.reason === 'string' ? data.reason : null
  if (status === null) return { kind: 'network' }
  if (reason !== null || (status >= 400 && status < 500)) {
    return { kind: 'refused', reason, status }
  }
  return { kind: 'server' }
}

const mapped = async <T>(call: () => Promise<T>) => {
  try {
    return await call()
  } catch (error) {
    throw new UploadCallError(callFailureOf(error))
  }
}

/** The three calls of an upload, through the unbatched upload client and an XHR PUT */
export function createUploadTransport(
  client: UploadClient,
  put: typeof sendPut = sendPut,
  putOptions: Pick<PutOptions, 'network' | 'createRequest' | 'stallMs'> = {},
): UploadTransport {
  return {
    createUpload: (input, signal) =>
      mapped(async () => {
        const opened = await client.asset.createUpload.mutate(input, { signal })
        return {
          id: opened.id,
          uploadUrl: opened.uploadUrl,
          headers: opened.headers,
          // A duration: the server's `expiresAt` is on its clock, not the browser's.
          lifetimeMs: opened.expiresInSeconds * 1000,
        }
      }),
    put: (pending, file, options) => put(pending, file, { ...putOptions, ...options }),
    confirm: (id, signal) =>
      mapped(async () => {
        const image = await client.asset.confirm.mutate({ id }, { signal })
        return { id: image.id, url: image.url, width: image.width, height: image.height }
      }),
  }
}
