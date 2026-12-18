import { createHash } from 'node:crypto'

import { type StartedS3, startS3Container } from '@hux/testing/s3'

import { AwsClient } from 'aws4fetch'
import { afterAll, beforeAll, describe, expect, onTestFinished, test, vi } from 'vitest'

import { ObjectTooLargeError } from './errors'
import { createR2Storage, r2Endpoint } from './r2'
import { RETRY_POLICIES } from './send'
import { describeStorageContract } from './storage.contract'

const UPLOADS = 'contract-uploads'
const IMAGES = 'contract-images'
const IMAGES_BASE = 'http://127.0.0.1:9/contract-images'

let s3: StartedS3

// Starting the S3 gateway (and pulling its image on a first run) takes several seconds. One
// container serves every case in this file.
beforeAll(async () => {
  s3 = await startS3Container()
  const admin = new AwsClient({
    accessKeyId: s3.accessKeyId,
    secretAccessKey: s3.secretAccessKey,
    service: 's3',
    region: s3.region,
    retries: 0,
  })
  for (const bucket of [UPLOADS, IMAGES]) {
    const response = await admin.fetch(`${s3.endpoint}/${bucket}`, { method: 'PUT' })
    if (!response.ok) throw new Error(`Could not create a test bucket: ${response.status}`)
  }
}, 120_000)

afterAll(async () => {
  await s3.stop()
}, 30_000)

describeStorageContract('R2 on an S3-compatible server', () => ({
  imagesBaseUrl: IMAGES_BASE,
  create: (now) => ({
    storage: createR2Storage(
      {
        endpoint: s3.endpoint,
        region: s3.region,
        accessKeyId: s3.accessKeyId,
        secretAccessKey: s3.secretAccessKey,
        uploadsBucket: UPLOADS,
        imagesBucket: IMAGES,
        imagesBaseUrl: IMAGES_BASE,
      },
      { now },
    ),
    putSigned: async (signed, body, contentType) => {
      const response = await fetch(signed.url, {
        method: 'PUT',
        headers: { 'content-type': contentType },
        body,
      })
      await response.body?.cancel()
      return response.status
    },
  }),
}))

const OFFLINE = {
  endpoint: 'http://127.0.0.1:9',
  region: 'auto',
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'not-a-secret',
  uploadsBucket: 'uploads',
  imagesBucket: 'images',
  imagesBaseUrl: 'https://images.example.test',
}

describe('createR2Storage', () => {
  test('signs uploads for R2 with the content type and length, and a five-minute expiry', async () => {
    const storage = createR2Storage(
      {
        endpoint: r2Endpoint('0123456789abcdef'),
        region: 'auto',
        accessKeyId: 'AKIDEXAMPLE',
        secretAccessKey: 'not-a-secret',
        uploadsBucket: 'uploads',
        imagesBucket: 'images',
        imagesBaseUrl: 'https://images.example.test',
      },
      { now: () => new Date('2026-12-17T03:15:00.000Z') },
    )

    const signed = await storage.signUpload({
      key: 'u/01JZ0000000000000000000001',
      contentType: 'image/png',
      byteSize: 1234,
      expiresInSeconds: 300,
    })
    const url = new URL(signed.url)

    expect(url.origin).toBe('https://0123456789abcdef.r2.cloudflarestorage.com')
    expect(url.pathname).toBe('/uploads/u/01JZ0000000000000000000001')
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300')
    expect(url.searchParams.get('X-Amz-Date')).toBe('20261217T031500Z')
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host')
    expect(signed.expiresAt).toEqual(new Date('2026-12-17T03:20:00.000Z'))
  })

  test('stops reading a body without a declared length as soon as it passes the cap', async () => {
    let pulled = 0
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1
        controller.enqueue(new Uint8Array(100))
      },
      cancel() {
        cancelled = true
      },
    })
    const storage = createR2Storage(OFFLINE, {
      fetch: () => Promise.resolve(new Response(body, { status: 200 })),
    })

    await expect(storage.read('uploads', 'u/a', 250)).rejects.toBeInstanceOf(ObjectTooLargeError)
    expect(cancelled).toBe(true)
    expect(pulled).toBeLessThanOrEqual(4)
  })

  test('reports a body that stalls past the attempt timer as a timeout', async () => {
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
    })
    let cancelled = false
    const stalled = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(10))
      },
      cancel() {
        cancelled = true
      },
    })
    const storage = createR2Storage(OFFLINE, {
      fetch: () => Promise.resolve(new Response(stalled, { status: 200 })),
    })

    const outcome = storage.read('uploads', 'u/a', 100).catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(RETRY_POLICIES.read.timeoutMs)

    expect(await outcome).toMatchObject({ name: 'StorageRequestError', kind: 'timeout' })
    expect(cancelled).toBe(true)
  })

  test('never reaches the network on a key it refuses', async () => {
    const storage = createR2Storage(OFFLINE, {
      fetch: () => Promise.reject(new Error('should not be called')),
    })

    await expect(storage.head('uploads', '../etc/passwd')).rejects.toMatchObject({
      name: 'InvalidKeyError',
    })
  })
})

// The browser PUTs to the uploads bucket from the app's origin, so the bucket needs the CORS rule
// in docs/internal/uploads.md. This checks that rule against the gateway: a preflight from the
// app's origin is allowed for the signed header, another origin is not, and the signed PUT itself
// answers with the origin allowed. The real bucket's rule is on the owner's list.
describe('the uploads bucket CORS rule', () => {
  const APP_ORIGIN = 'http://localhost:3000'
  const BUCKET = 'contract-cors'

  test('lets the app origin PUT a signed upload, and no other origin', async () => {
    const admin = new AwsClient({
      accessKeyId: s3.accessKeyId,
      secretAccessKey: s3.secretAccessKey,
      service: 's3',
      region: s3.region,
      retries: 0,
    })
    expect((await admin.fetch(`${s3.endpoint}/${BUCKET}`, { method: 'PUT' })).status).toBe(200)
    const rule = `<CORSConfiguration><CORSRule><AllowedOrigin>${APP_ORIGIN}</AllowedOrigin><AllowedMethod>PUT</AllowedMethod><AllowedHeader>content-type</AllowedHeader><MaxAgeSeconds>3000</MaxAgeSeconds></CORSRule></CORSConfiguration>`
    const set = await admin.fetch(`${s3.endpoint}/${BUCKET}?cors`, {
      method: 'PUT',
      body: rule,
      headers: {
        'content-md5': createHash('md5').update(rule).digest('base64'),
        'content-type': 'application/xml',
      },
    })
    expect(set.status).toBe(200)

    const storage = createR2Storage({
      endpoint: s3.endpoint,
      region: s3.region,
      accessKeyId: s3.accessKeyId,
      secretAccessKey: s3.secretAccessKey,
      uploadsBucket: BUCKET,
      imagesBucket: IMAGES,
      imagesBaseUrl: IMAGES_BASE,
    })
    const signed = await storage.signUpload({
      key: 'u/cors',
      contentType: 'image/png',
      byteSize: 4,
      expiresInSeconds: 300,
    })

    const preflight = (origin: string) =>
      fetch(signed.url, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'PUT',
          'Access-Control-Request-Headers': 'content-type',
        },
      })
    const allowed = await preflight(APP_ORIGIN)
    await allowed.body?.cancel()
    expect(allowed.status).toBe(200)
    expect(allowed.headers.get('access-control-allow-origin')).toBe(APP_ORIGIN)
    expect(allowed.headers.get('access-control-allow-methods')).toContain('PUT')
    const refused = await preflight('http://elsewhere.example')
    await refused.body?.cancel()
    expect(refused.status).toBe(403)

    const sent = await fetch(signed.url, {
      method: 'PUT',
      body: new Uint8Array(4),
      headers: { ...signed.headers, Origin: APP_ORIGIN },
    })
    await sent.body?.cancel()
    expect(sent.status).toBe(200)
    expect(sent.headers.get('access-control-allow-origin')).toBe(APP_ORIGIN)
  })
})
