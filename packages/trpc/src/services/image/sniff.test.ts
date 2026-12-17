import { describe, expect, test } from 'vitest'

import { AVIF, HEIC, HTML, SVG, animation, solidPng } from '../../testing/images'
import { loadSharp } from './sharp'
import { isLosslessWebp, sniffImageType } from './sniff'

const sharp = loadSharp()

describe('sniffImageType', () => {
  test('names the four allowed types from their leading bytes', async () => {
    const png = await solidPng({ width: 2, height: 2 }, [1, 2, 3])

    expect(sniffImageType(png)).toBe('image/png')
    expect(sniffImageType(await sharp(png).jpeg().toBuffer())).toBe('image/jpeg')
    expect(sniffImageType(await sharp(png).webp().toBuffer())).toBe('image/webp')
    expect(sniffImageType(await sharp(png).gif().toBuffer())).toBe('image/gif')
    expect(sniffImageType(Buffer.from('GIF87a'))).toBe('image/gif')
  })

  test.each([
    ['SVG', SVG],
    ['HTML', HTML],
    ['HEIC', HEIC],
    ['AVIF', AVIF],
    ['a RIFF that is not WebP', Buffer.from('RIFF\0\0\0\0WAVEfmt ')],
    ['an empty file', Buffer.alloc(0)],
  ])('refuses %s', (_name, bytes) => {
    expect(sniffImageType(bytes)).toBe(null)
  })
})

describe('isLosslessWebp', () => {
  test('tells a lossless still from a lossy one', async () => {
    const png = await solidPng({ width: 8, height: 8 }, [9, 99, 199])
    expect(isLosslessWebp(await sharp(png).webp({ lossless: true }).toBuffer())).toBe(true)
    expect(isLosslessWebp(await sharp(png).webp({ quality: 80 }).toBuffer())).toBe(false)
    // With alpha, a lossy WebP has an extended header and an ALPH chunk before its VP8 chunk.
    const withAlpha = await sharp(png).ensureAlpha(0.5).webp({ quality: 80 }).toBuffer()
    expect(isLosslessWebp(withAlpha)).toBe(false)
  })

  test('reads the frames of an animation', async () => {
    const lossy = await animation('webp', { width: 8, height: 8 }, 3)
    const lossless = await sharp(lossy, { animated: true }).webp({ lossless: true }).toBuffer()

    expect(isLosslessWebp(lossy)).toBe(false)
    expect(isLosslessWebp(lossless)).toBe(true)
  })

  test('says no for a truncated file', () => {
    expect(isLosslessWebp(Buffer.from('RIFF\x10\0\0\0WEBPVP8L'))).toBe(false)
  })
})
