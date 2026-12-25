import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { createPreview, livePreviewCount, releasePreview } from './previews'

// jsdom has no object URLs. Each test counts what the module asks the browser for.
let made: string[]
let revoked: string[]

const original = {
  createObjectURL: Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL'),
}

beforeEach(() => {
  made = []
  revoked = []
  let next = 0
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => {
      const url = `blob:http://localhost/${++next}`
      made.push(url)
      return url
    }),
  })
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: vi.fn((url: string) => revoked.push(url)),
  })
})

afterEach(() => {
  for (const [name, descriptor] of Object.entries(original)) {
    if (descriptor) Object.defineProperty(URL, name, descriptor)
    else Reflect.deleteProperty(URL, name)
  }
})

const file = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })

describe('previews', () => {
  test('every preview made is revoked exactly once', () => {
    const first = createPreview(file())
    const second = createPreview(file())
    const third = createPreview(file())
    expect(livePreviewCount()).toBe(3)

    first.release()
    first.release()
    releasePreview(second.url)
    releasePreview(second.url)
    second.release()
    third.release()

    expect(made).toHaveLength(3)
    expect(revoked.sort()).toEqual([...made].sort())
    expect(livePreviewCount()).toBe(0)
  })

  test('an address this module did not make is left alone', () => {
    releasePreview('blob:http://localhost/someone-else')
    releasePreview('https://images.example/a.webp')
    releasePreview(null)
    releasePreview(undefined)
    expect(revoked).toEqual([])
  })
})

describe('the one owner', () => {
  // ESLint guards the app, but skips src/components/editor and src/components/ui (see
  // eslint.config.js). This scan covers every folder.
  test('no other module makes or revokes an object URL', () => {
    const src = join(import.meta.dirname, '../..')
    const files = (readdirSync(src, { recursive: true }) as string[])
      .filter((path) => /\.(ts|tsx)$/.test(path) && !/\.test\.tsx?$/.test(path))
      .filter((path) => /\b(create|revoke)ObjectURL\b/.test(readFileSync(join(src, path), 'utf8')))
      .map((path) => relative(src, join(src, path)))
    expect(files).toEqual(['components/images/previews.ts'])
  })
})
