import { describe, expect, test } from 'vitest'

import { PRIMARIES, greyProfile, rgbProfile } from '../../testing/icc'
import { solidPng } from '../../testing/images'
import { iccDescription, isSrgbOrNone } from './icc'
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
