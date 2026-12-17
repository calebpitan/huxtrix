import { describe, expect, test } from 'vitest'

import { describeStorageContract } from '../services/storage/storage.contract'
import { createMemoryStorage } from './storage'

const IMAGES = 'https://images.test'

describeStorageContract('memory', () => ({
  imagesBaseUrl: IMAGES,
  create: (now) => {
    const storage = createMemoryStorage({ imagesBaseUrl: IMAGES, now })
    return {
      storage,
      putSigned: (signed, body, contentType) =>
        Promise.resolve(storage.putSigned(signed.url, body, contentType)),
    }
  },
}))

describe('memory storage test hooks', () => {
  test('failNext fails the next calls of one operation only', async () => {
    const storage = createMemoryStorage()
    storage.seed('uploads', 'u/a', new Uint8Array([1]))
    storage.failNext('head', 2)

    await expect(storage.head('uploads', 'u/a')).rejects.toMatchObject({ status: 503 })
    await expect(storage.head('uploads', 'u/a')).rejects.toMatchObject({ status: 503 })
    expect(await storage.read('uploads', 'u/a', 1)).toEqual(new Uint8Array([1]))
    expect(await storage.head('uploads', 'u/a')).toMatchObject({ byteSize: 1 })
  })

  test('keys lists one bucket, sorted', () => {
    const storage = createMemoryStorage()
    storage.seed('images', 'i/b.png', new Uint8Array([1]))
    storage.seed('images', 'i/a.png', new Uint8Array([1]))
    storage.seed('uploads', 'u/c', new Uint8Array([1]))

    expect(storage.keys('images')).toEqual(['i/a.png', 'i/b.png'])
  })
})
