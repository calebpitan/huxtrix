import { describe, expect, test } from 'vitest'

import {
  IMAGE_LIMIT_TEXT,
  IMAGE_TYPES,
  IMAGE_TYPE_NAMES,
  SNIFF_BYTES,
  isImageType,
  sniffImageType,
} from './images'

const bytes = (...parts: (number[] | string)[]) =>
  Uint8Array.from(
    parts.flatMap((part) =>
      typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : part,
    ),
  )

/** The leading bytes of each type, padded past `SNIFF_BYTES` as a real file would be */
const HEADS = {
  'image/jpeg': bytes([0xff, 0xd8, 0xff, 0xe0], new Array(20).fill(0)),
  'image/png': bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], new Array(20).fill(0)),
  'image/webp': bytes('RIFF', [0x24, 0, 0, 0], 'WEBPVP8 ', new Array(12).fill(0)),
  'image/gif': bytes('GIF89a', new Array(20).fill(0)),
} as const

describe('sniffImageType', () => {
  test.for(IMAGE_TYPES)('reads %s from its leading bytes', (type) => {
    expect(sniffImageType(HEADS[type])).toBe(type)
  })

  test('needs no more than SNIFF_BYTES', () => {
    for (const type of IMAGE_TYPES) {
      expect(sniffImageType(HEADS[type].subarray(0, SNIFF_BYTES))).toBe(type)
    }
  })

  test('refuses anything else, and a file cut short', () => {
    expect(sniffImageType(bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(sniffImageType(bytes([0, 0, 0, 0x18], 'ftypheic', [0, 0, 0, 0]))).toBeNull()
    expect(sniffImageType(bytes('II*\0'))).toBeNull()
    expect(sniffImageType(new Uint8Array())).toBeNull()
    expect(sniffImageType(bytes('RIFF', [0, 0, 0, 0], 'WEB'))).toBeNull()
    expect(sniffImageType(bytes('GIF88a'))).toBeNull()
  })
})

describe('the image types', () => {
  test('are the four, each with a name and an extension', () => {
    expect(IMAGE_TYPES).toEqual(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
    expect(Object.keys(IMAGE_TYPE_NAMES).sort()).toEqual([...IMAGE_TYPES].sort())
    expect(isImageType('image/png')).toBe(true)
    expect(isImageType('image/svg+xml')).toBe(false)
  })
})

describe('IMAGE_LIMIT_TEXT', () => {
  // Pinned on purpose: a limit that changes changes its text, and this test, which names the
  // number an author reads, fails until the change is looked at.
  test('names each limit as the checks apply it', () => {
    expect(IMAGE_LIMIT_TEXT).toEqual({
      types: 'JPEG, PNG, WebP, or GIF',
      uploadSize: '10 MB',
      side: '65,500 pixels',
      framePixels: '50 megapixels',
      totalPixels: '100 megapixels',
      frames: '300 frames',
      perDay: '200 images',
    })
  })
})
