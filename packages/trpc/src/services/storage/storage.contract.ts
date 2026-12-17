import { describe, expect, test } from 'vitest'

import { ObjectTooLargeError } from './errors'
import type { SignedUpload, Storage } from './types'

/** One storage under test, with the browser's side of an upload. */
export interface ContractSubject {
  storage: Storage
  /** PUTs `body` to a signed URL as the browser would, and answers with the HTTP status. */
  putSigned: (signed: SignedUpload, body: Uint8Array, contentType: string) => Promise<number>
}

export interface ContractHarness {
  /**
   * A storage whose clock reads `now`. Each call may share buckets with the others, so every case
   * uses keys of its own.
   */
  create: (now?: () => Date) => ContractSubject
  /** The image host `create` was configured with */
  imagesBaseUrl: string
}

const bytes = (length: number, fill = 7) => new Uint8Array(length).fill(fill)

let counter = 0
const uniqueKey = (prefix: string) => {
  counter += 1
  return `${prefix}/contract-${process.pid}-${Date.now()}-${counter}`
}

const IMAGE_METADATA = {
  contentType: 'image/webp',
  cacheControl: 'public, max-age=31536000, immutable',
}

/**
 * The behaviour every `Storage` must have, run against R2 (through an S3-compatible server) and
 * against the in-memory store. A rule the confirm flow relies on belongs here, so the fake used by
 * the procedure tests cannot drift from the real thing.
 */
export function describeStorageContract(name: string, harness: () => ContractHarness) {
  describe(`${name}: the Storage contract`, () => {
    test('a signed upload with the signed type and size is stored', async () => {
      const { storage, putSigned } = harness().create()
      const key = uniqueKey('u')
      const body = bytes(1234)
      const signed = await storage.signUpload({
        key,
        contentType: 'image/png',
        byteSize: body.byteLength,
        expiresInSeconds: 300,
      })

      expect(signed.headers).toEqual({ 'content-type': 'image/png' })
      expect(await putSigned(signed, body, 'image/png')).toBe(200)
      expect(await storage.head('uploads', key)).toMatchObject({
        byteSize: 1234,
        contentType: 'image/png',
      })
      expect(await storage.read('uploads', key, 2000)).toEqual(body)
    })

    test('a signed upload refuses another content type, and stores nothing', async () => {
      const { storage, putSigned } = harness().create()
      const key = uniqueKey('u')
      const body = bytes(64)
      const signed = await storage.signUpload({
        key,
        contentType: 'image/png',
        byteSize: body.byteLength,
        expiresInSeconds: 300,
      })

      expect(await putSigned(signed, body, 'image/jpeg')).toBe(403)
      expect(await storage.head('uploads', key)).toBe(null)
    })

    test('a signed upload refuses another byte size, and stores nothing', async () => {
      const { storage, putSigned } = harness().create()
      const key = uniqueKey('u')
      const signed = await storage.signUpload({
        key,
        contentType: 'image/png',
        byteSize: 64,
        expiresInSeconds: 300,
      })

      expect(await putSigned(signed, bytes(65), 'image/png')).toBe(403)
      expect(await storage.head('uploads', key)).toBe(null)
    })

    test('an expired signed upload is refused', async () => {
      const tenMinutesAgo = () => new Date(Date.now() - 10 * 60 * 1000)
      const { storage, putSigned } = harness().create(tenMinutesAgo)
      const key = uniqueKey('u')
      const body = bytes(64)
      const signed = await storage.signUpload({
        key,
        contentType: 'image/png',
        byteSize: body.byteLength,
        expiresInSeconds: 300,
      })

      expect(signed.expiresAt.getTime()).toBeLessThan(Date.now())
      expect(await putSigned(signed, body, 'image/png')).toBe(403)
      expect(await storage.head('uploads', key)).toBe(null)
    })

    test('a missing object heads and reads as null, and deletes without error', async () => {
      const { storage } = harness().create()
      const key = uniqueKey('u')

      expect(await storage.head('uploads', key)).toBe(null)
      expect(await storage.read('uploads', key, 10)).toBe(null)
      await expect(storage.delete('uploads', key)).resolves.toBeUndefined()
    })

    test('a read past its byte cap fails', async () => {
      const { storage } = harness().create()
      const key = uniqueKey('i')
      await storage.write('images', key, bytes(2048), IMAGE_METADATA)

      await expect(storage.read('images', key, 2047)).rejects.toBeInstanceOf(ObjectTooLargeError)
      expect(await storage.read('images', key, 2048)).toHaveLength(2048)
    })

    test('a written image keeps its type and cache header, and is gone once deleted', async () => {
      const { storage } = harness().create()
      const key = `${uniqueKey('i')}.webp`
      const body = bytes(300, 9)
      await storage.write('images', key, body, IMAGE_METADATA)

      expect(await storage.head('images', key)).toEqual({ byteSize: 300, ...IMAGE_METADATA })
      expect(await storage.read('images', key, 300)).toEqual(body)
      // The buckets are separate: the same key in the other one is not there.
      expect(await storage.head('uploads', key)).toBe(null)

      await storage.delete('images', key)
      expect(await storage.head('images', key)).toBe(null)
    })

    test('an aborted call fails without reaching the store', async () => {
      const { storage } = harness().create()
      const key = uniqueKey('i')
      const signal = AbortSignal.abort()

      await expect(
        storage.write('images', key, bytes(10), IMAGE_METADATA, { signal }),
      ).rejects.toMatchObject({ name: 'StorageRequestError', kind: 'aborted' })
      expect(await storage.head('images', key)).toBe(null)
    })

    test('public URLs are on the image host', () => {
      const { storage } = harness().create()
      const base = harness().imagesBaseUrl.replace(/\/+$/, '')
      expect(storage.publicUrl('i/abc.webp')).toBe(`${base}/i/abc.webp`)
    })
  })
}
