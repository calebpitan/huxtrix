import { describe, expect, test } from 'vitest'

import {
  PRIMARIES,
  greyProfile,
  profileWithLongDescription,
  rgbProfile,
} from '../../testing/icc'
import { solidPng } from '../../testing/images'
import { MAX_DESCRIPTION_CHARS, iccDescription, isSrgbOrNone } from './icc'
import { loadSharp } from './sharp'

const sharp = loadSharp()

describe('iccDescription', () => {
  test('reads a v2 description', () => {
    expect(iccDescription(rgbProfile('ZqxMonitor9 Pro 777', PRIMARIES.adobeRgb))).toBe(
      'ZqxMonitor9 Pro 777',
    )
    expect(iccDescription(greyProfile('Gray Gamma 1.8', 1.8))).toBe('Gray Gamma 1.8')
  })

  test("reads the description of sharp's own P3 profile", async () => {
    const png = await solidPng({ width: 2, height: 2 }, [0, 255, 0])
    const tagged = await sharp(png).withIccProfile('p3').png().toBuffer()
    const { icc } = await sharp(tagged).metadata()

    expect(iccDescription(icc ?? new Uint8Array())).toMatch(/P3/)
  })

  test.each([
    ['empty', new Uint8Array()],
    ['a header only', new Uint8Array(132)],
    ['a tag count past the end', Buffer.concat([Buffer.alloc(128), Buffer.from([0, 0, 0, 9])])],
  ])('gives null for %s', (_name, profile) => {
    expect(iccDescription(profile)).toBe(null)
  })
})

describe('isSrgbOrNone', () => {
  test('is true with no profile, or one described as sRGB', () => {
    expect(isSrgbOrNone(undefined)).toBe(true)
    expect(isSrgbOrNone(rgbProfile('sRGB IEC61966-2.1', PRIMARIES.srgb))).toBe(true)
    expect(isSrgbOrNone(rgbProfile('c2ci sRGB v4', PRIMARIES.srgb))).toBe(true)
  })

  test('is false for any other profile, and for one it cannot read', () => {
    expect(isSrgbOrNone(rgbProfile('Display P3', PRIMARIES.displayP3))).toBe(false)
    expect(isSrgbOrNone(rgbProfile('ZqxMonitor9 Pro 777', PRIMARIES.adobeRgb))).toBe(false)
    expect(isSrgbOrNone(new Uint8Array(10))).toBe(false)
  })
})

describe('author-sized profiles', () => {
  test.each(['desc', 'mluc'] as const)(
    'read at most the start of a %s description of millions of letters',
    (type) => {
      const profile = profileWithLongDescription(8_000_000, type)
      const started = performance.now()
      const description = iccDescription(profile)

      expect(description?.length).toBeLessThanOrEqual(MAX_DESCRIPTION_CHARS)
      expect(performance.now() - started).toBeLessThan(50)
    },
  )

  /** A seeded generator, so a failure repeats */
  function random(seed: number) {
    let state = seed
    return () => {
      state = (state + 0x6d2b79f5) | 0
      let t = Math.imul(state ^ (state >>> 15), 1 | state)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  test('never throw on any prefix of a real profile, or on random bytes after a valid header', async () => {
    const png = await solidPng({ width: 2, height: 2 }, [0, 255, 0])
    const p3 = (await sharp(await sharp(png).withIccProfile('p3').png().toBuffer()).metadata()).icc
    const real = [rgbProfile('ZqxMonitor9 Pro 777', PRIMARIES.adobeRgb), Buffer.from(p3 ?? [])]

    for (const profile of real) {
      for (let length = 0; length <= profile.length; length += 1) {
        expect(() => isSrgbOrNone(profile.subarray(0, length))).not.toThrow()
      }
    }

    const next = random(75)
    for (let round = 0; round < 400; round += 1) {
      const header = real[round % 2] ?? Buffer.alloc(0)
      const size = 132 + Math.floor(next() * 600)
      const bytes = Buffer.alloc(size)
      header.copy(bytes, 0, 0, 132)
      for (let at = 132; at < size; at += 1) bytes[at] = Math.floor(next() * 256)
      // Half the rounds name a small tag count, so the entries and their offsets are read.
      if (round % 2 === 0) bytes.writeUInt32BE(1 + Math.floor(next() * 8), 128)
      if (round % 4 === 0) bytes.write('desc', 132, 'latin1')
      expect(() => isSrgbOrNone(bytes)).not.toThrow()
    }
  })
})
