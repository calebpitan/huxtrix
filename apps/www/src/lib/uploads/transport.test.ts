// The three calls of an upload through the real upload client, the real transport and the route's
// handler, with a memory store in place of the bucket. Only fetch is replaced: it hands each
// request to the handler, and the PUT goes to the store as the browser's would.
import { insertDraft, insertUser } from '@hux/datasource/testing'
import { appRouter, createTRPCFetchHandler } from '@hux/trpc'
import { createUploadClient } from '@hux/trpc/react'
import { createMemoryStorage, testAuth, testSession } from '@hux/trpc/testing'

import { afterEach, expect, vi } from 'vitest'

import { test } from '../../../test/database'
import { createUploadTransport } from './transport'

// A 1 × 1 PNG
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

afterEach(() => {
  vi.unstubAllGlobals()
})

test('createUpload, the PUT, and confirm, one request each, unbatched', async ({ tx }) => {
  const storage = createMemoryStorage({ imagesBaseUrl: 'https://images.transport.test' })
  const ada = await insertUser(tx)
  const draft = await insertDraft(tx, ada.id)
  const handler = createTRPCFetchHandler({
    endpoint: '/api/trpc',
    router: appRouter,
    database: tx,
    auth: testAuth(testSession(ada)),
    storage,
  })
  const urls: string[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input, 'http://localhost')
    urls.push(`${url.pathname}${url.search}`)
    return handler(new Request(url, init))
  })

  let putHeaders: Record<string, string> | null = null
  const transport = createUploadTransport(createUploadClient(), (pending, file) => {
    putHeaders = { ...pending.headers }
    return file.arrayBuffer().then((buffer) => {
      const status = storage.putSigned(
        pending.uploadUrl,
        new Uint8Array(buffer),
        pending.headers['content-type'] ?? '',
      )
      if (status !== 200) throw new Error(`PUT ${status}`)
    })
  })
  const signal = new AbortController().signal

  const opened = await transport.createUpload(
    { draftId: draft.id, contentType: 'image/png', byteSize: PNG.byteLength },
    signal,
  )
  // A duration, not the server's clock time
  expect(opened.lifetimeMs).toBe(300_000)
  const pending = { ...opened, expiresAt: Date.now() + opened.lifetimeMs }
  await transport.put(pending, new Blob([PNG]), { signal, onProgress: () => undefined })
  const image = await transport.confirm(pending.id, signal)

  expect(putHeaders).toEqual({ 'content-type': 'image/png' })
  expect(image).toMatchObject({ id: pending.id, width: 1, height: 1 })
  expect(image.url.startsWith('https://images.transport.test/')).toBe(true)
  // No batch: one path per request, and no `batch=1`.
  expect(urls).toEqual(['/api/trpc/asset.createUpload', '/api/trpc/asset.confirm'])
})

test('a refusal reaches the session as its reason and status, and nothing else', async ({ tx }) => {
  const storage = createMemoryStorage()
  const ada = await insertUser(tx)
  const draft = await insertDraft(tx, ada.id)
  const handler = createTRPCFetchHandler({
    endpoint: '/api/trpc',
    router: appRouter,
    database: tx,
    auth: testAuth(testSession(ada)),
    storage,
  })
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    handler(
      new Request(new URL(input instanceof Request ? input.url : input, 'http://localhost'), init),
    ),
  )
  const transport = createUploadTransport(createUploadClient())
  const signal = new AbortController().signal
  const pending = await transport.createUpload(
    { draftId: draft.id, contentType: 'image/png', byteSize: PNG.byteLength },
    signal,
  )

  // Confirmed before any bytes arrived
  const error = await transport.confirm(pending.id, signal).catch((caught: unknown) => caught)
  expect(error).toMatchObject({
    failure: { kind: 'refused', reason: 'asset-upload-missing', status: 412 },
  })
  expect(String((error as Error).message)).not.toContain(pending.uploadUrl)
})
