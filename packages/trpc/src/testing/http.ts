import type { DatabaseSession } from '@hux/datasource'
import type { AnyTRPCRouter } from '@trpc/server'

import superjson from 'superjson'

import type { TRPCSession } from '../server/createContext'
import { createTRPCFetchHandler } from '../server/handler'
import { appRouter } from '../server/routers/app'
import type { Storage } from '../services/storage/types'
import { testAuth } from './session'
import { createMemoryStorage } from './storage'

export const TRPC_ENDPOINT = '/api/trpc'

export interface TRPCCall {
  /** The procedure path, as in `user.getByID` */
  path: string
  input?: unknown
}

export interface TRPCRequestOptions {
  /** Defaults to `http://localhost` */
  origin?: string
  headers?: HeadersInit
}

function batchUrl(calls: readonly TRPCCall[], origin: string) {
  const paths = calls.map((call) => call.path).join(',')
  const url = new URL(`${TRPC_ENDPOINT}/${paths}`, origin)
  url.searchParams.set('batch', '1')
  return url
}

function encodeInputs(calls: readonly TRPCCall[]) {
  return JSON.stringify(
    Object.fromEntries(calls.map((call, index) => [index, superjson.serialize(call.input)])),
  )
}

/**
 * A batched request in the wire format `httpBatchLink` uses: the paths joined with commas,
 * `?batch=1`, and each input encoded with superjson under its index. POST sends the inputs as the
 * body, as the client does for mutations. GET sends them in `input`, as it does for queries.
 */
export function trpcBatchRequest(
  calls: readonly TRPCCall[],
  options: TRPCRequestOptions & { method?: 'GET' | 'POST' } = {},
): Request {
  const method = options.method ?? 'POST'
  const url = batchUrl(calls, options.origin ?? 'http://localhost')
  const headers = new Headers(options.headers)

  if (method === 'GET') {
    url.searchParams.set('input', encodeInputs(calls))
    return new Request(url, { method, headers })
  }

  headers.set('content-type', 'application/json')
  return new Request(url, { method, headers, body: encodeInputs(calls) })
}

/** One query over GET, exactly as the app's client sends it (a batch of one). */
export function trpcQueryRequest(
  path: string,
  input?: unknown,
  options: TRPCRequestOptions = {},
): Request {
  return trpcBatchRequest([{ path, input }], { ...options, method: 'GET' })
}

export interface TRPCErrorResult {
  message: string
  /** The tRPC code name, such as `UNAUTHORIZED` */
  code: string
  httpStatus: number
  path?: string
  /** `error.data.reason`: the tagged error's stable reason, or `null` for an untagged failure */
  reason: string | null
  /** `error.data.problems`, sent only by a refused publish; left out when the answer has none */
  problems?: unknown[]
}

export type TRPCCallResult = { ok: true; data: unknown } | { ok: false; error: TRPCErrorResult }

export interface TRPCResponse {
  status: number
  headers: Headers
  /** The body exactly as sent, for assertions on what leaves the server */
  text: string
  /** One entry per call, in order, decoded with superjson */
  results: TRPCCallResult[]
}

type SerializedResult = Parameters<typeof superjson.deserialize>[0]

interface WireError {
  message?: unknown
  data?: {
    code?: unknown
    httpStatus?: unknown
    path?: unknown
    reason?: unknown
    problems?: unknown
  }
}

function decodeEntry(entry: unknown): TRPCCallResult {
  if (typeof entry !== 'object' || entry === null) {
    throw new Error(`readTRPCResponse: unexpected entry ${JSON.stringify(entry)}`)
  }

  if ('result' in entry) {
    const result = entry.result as { data?: SerializedResult }
    return {
      ok: true,
      data: result.data === undefined ? undefined : superjson.deserialize(result.data),
    }
  }

  if ('error' in entry) {
    const error = superjson.deserialize<WireError>(entry.error as SerializedResult)
    return {
      ok: false,
      error: {
        message: String(error.message),
        code: String(error.data?.code),
        httpStatus: Number(error.data?.httpStatus),
        path: typeof error.data?.path === 'string' ? error.data.path : undefined,
        reason: typeof error.data?.reason === 'string' ? error.data.reason : null,
        ...(Array.isArray(error.data?.problems)
          ? { problems: error.data.problems as unknown[] }
          : {}),
      },
    }
  }

  throw new Error(`readTRPCResponse: unexpected entry ${JSON.stringify(entry)}`)
}

/** Reads a tRPC response: the raw text, and each call's data or error. */
export async function readTRPCResponse(response: Response): Promise<TRPCResponse> {
  const text = await response.text()
  const body = JSON.parse(text) as unknown
  const entries = Array.isArray(body) ? (body as unknown[]) : [body]

  return {
    status: response.status,
    headers: response.headers,
    text,
    results: entries.map(decodeEntry),
  }
}

export interface FetchTRPCOptions {
  /** The commit-mode root database: each mutation opens its own transaction on it */
  db: DatabaseSession
  session: TRPCSession | null
  /** Defaults to `appRouter`. A test may pass a router of its own procedures. */
  router?: AnyTRPCRouter
  /** Defaults to a fresh `createMemoryStorage()`. Pass one to look inside it after the call. */
  storage?: Storage
}

/**
 * Handles `request` with `createTRPCFetchHandler`, the handler the route uses, built for this one
 * request with `db` and an `auth()` that returns `session`. To send several requests through one
 * handler, call `createTRPCFetchHandler` directly.
 */
export async function fetchTRPC(request: Request, options: FetchTRPCOptions): Promise<Response> {
  const handler = createTRPCFetchHandler({
    endpoint: TRPC_ENDPOINT,
    router: options.router ?? appRouter,
    database: options.db,
    auth: testAuth(options.session),
    storage: options.storage ?? createMemoryStorage(),
  })
  return handler(request)
}
