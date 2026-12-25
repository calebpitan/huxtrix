// Uploads under test: files that sniff as images, previews that count, and a transport whose
// every call the test answers by hand.
import { vi } from 'vitest'

import type { ImageUploadDeps } from '@/compositions/editor/session-images'
import { createUploadQueue } from '@/lib/uploads/queue'
import type { ConfirmedImage, OpenedUpload, UploadTransport } from '@/lib/uploads/session'

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]

/** A file whose first bytes are a JPEG's, as the session sniffs them */
export function imageFile(name = 'photo.jpg', bytes: number[] = JPEG): File {
  return new File([Uint8Array.from(bytes)], name, { type: 'image/jpeg' })
}

/** A file whose first bytes are no image's */
export function textFile(name = 'notes.png'): File {
  return imageFile(name, [0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x20, 0x74, 0x68, 0x65, 0x72, 0x65, 0x21])
}

/** `URL.createObjectURL` and `revokeObjectURL`, counted; call the returned function to restore */
export function stubPreviews() {
  let made = 0
  const live = new Set<string>()
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: () => {
      const url = `blob:http://localhost/preview-${++made}`
      live.add(url)
      return url
    },
  })
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: (url: string) => live.delete(url),
  })
  return {
    live: () => live.size,
    restore: () => {
      Reflect.deleteProperty(URL, 'createObjectURL')
      Reflect.deleteProperty(URL, 'revokeObjectURL')
    },
  }
}

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

export const storedImage = (id: string): ConfirmedImage => ({
  id,
  url: `https://images.test/i/${id}.webp`,
  width: 800,
  height: 600,
})

/**
 * A transport the test drives: `createUpload` answers at once with `asset-<n>`; each PUT waits
 * until `finishPut(n)` (after `progress(n, fraction)` if wanted); each confirm waits until
 * `confirm(n)` or `refuse(n, error)`. `n` counts from 1 in the order the uploads were opened.
 */
export function controlledTransport() {
  let opened = 0
  const puts = new Map<
    number,
    Deferred<void> & { onProgress: (sent: number, total: number) => void }
  >()
  const confirms = new Map<number, Deferred<ConfirmedImage>>()
  const ensure = <T>(map: Map<number, T>, n: number, make: () => T) => {
    const held = map.get(n)
    if (held) return held
    const next = make()
    map.set(n, next)
    return next
  }

  const createUpload = vi.fn<UploadTransport['createUpload']>(() => {
    opened += 1
    const upload: OpenedUpload = {
      id: `asset-${opened}`,
      uploadUrl: `https://uploads.test/u/${opened}?X-Amz-Signature=secret`,
      headers: { 'content-type': 'image/jpeg' },
      lifetimeMs: 300_000,
    }
    return Promise.resolve(upload)
  })
  const put = vi.fn<UploadTransport['put']>((pending, _file, { onProgress }) => {
    const n = Number(pending.id.slice('asset-'.length))
    const held = ensure(puts, n, () => ({ ...deferred<void>(), onProgress }))
    held.onProgress = onProgress
    return held.promise
  })
  const confirm = vi.fn<UploadTransport['confirm']>((id) => {
    const n = Number(id.slice('asset-'.length))
    return ensure(confirms, n, () => deferred<ConfirmedImage>()).promise
  })
  const transport: UploadTransport = { createUpload, put, confirm }

  return {
    transport,
    /** The three calls, as mocks: what was sent, and with which signal */
    calls: { createUpload, put, confirm },
    progress: (n: number, fraction: number) => puts.get(n)?.onProgress(fraction * 100, 100),
    finishPut: (n: number) => puts.get(n)?.resolve(),
    failPut: (n: number, error: unknown) => puts.get(n)?.reject(error),
    confirm: (n: number) =>
      ensure(confirms, n, () => deferred<ConfirmedImage>()).resolve(storedImage(`asset-${n}`)),
    refuse: (n: number, error: unknown) =>
      ensure(confirms, n, () => deferred<ConfirmedImage>()).reject(error),
    deps: (): ImageUploadDeps => ({
      transport,
      network: { online: () => true, subscribe: () => () => undefined },
      queue: createUploadQueue(),
    }),
  }
}

/**
 * The surfaces' image live regions (`ImageAnnouncer`): what each holds now. A region is mounted
 * empty with its surface, and a message reaches it as it happens.
 */
export function announcements(): string[] {
  return [...document.querySelectorAll('p[role="status"].sr-only')].map(
    (region) => region.textContent ?? '',
  )
}

/**
 * Gives every element a size, so a grid of images lays out its cells (jsdom measures nothing).
 * Call the returned function to restore.
 */
export function stubElementSize(width = 400, height = 300) {
  const proto = HTMLElement.prototype
  Object.defineProperty(proto, 'clientWidth', { configurable: true, get: () => width })
  Object.defineProperty(proto, 'clientHeight', { configurable: true, get: () => height })
  return () => {
    Reflect.deleteProperty(proto, 'clientWidth')
    Reflect.deleteProperty(proto, 'clientHeight')
  }
}
