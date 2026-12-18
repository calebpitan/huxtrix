import { describe, expect, test } from 'vitest'

import { PRIMARIES, greyProfile, profileWithLongDescription, rgbProfile } from '../../testing/icc'
import {
  SVG,
  animation,
  gifClaiming,
  greyAlpha,
  greyPng,
  palettePng,
  pngClaiming,
  sidewaysJpegWithGps,
  solidPng,
  taggedPng,
} from '../../testing/images'
import { embedIccProfile, pngChunks } from '../../testing/png'
import { iccDescription } from './icc'
import { MAX_UPLOAD_BYTES } from './limits'
import { isImageRefusal, processImage } from './process'
import { loadSharp } from './sharp'
import { isLosslessWebp } from './sniff'

const sharp = loadSharp()

const DEVICE = 'ZqxMonitor9 Pro 777'

/** The stored values of the first pixel, read without any colour conversion */
async function storedPixel(image: Buffer) {
  const { data, info } = await sharp(image, { ignoreIcc: true })
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { values: [...data.subarray(0, info.channels)], channels: info.channels }
}

describe('processImage refuses', () => {
  test('more bytes than an upload may have', async () => {
    const tooLarge = new Uint8Array(MAX_UPLOAD_BYTES + 1)
    await expect(processImage(tooLarge, 'image/png')).rejects.toMatchObject({
      reason: 'asset-too-large',
    })
  })

  test('a file that is not an image, whatever it was declared as', async () => {
    await expect(processImage(SVG, 'image/png')).rejects.toMatchObject({
      reason: 'asset-not-an-image',
      check: 'sniff',
    })
  })

  test('an image of another allowed type than declared, naming both', async () => {
    const webp = await sharp(await solidPng({ width: 4, height: 4 }, [1, 2, 3]))
      .webp()
      .toBuffer()

    const refusal = processImage(webp, 'image/jpeg')
    await expect(refusal).rejects.toMatchObject({ reason: 'asset-type-mismatch' })
    await expect(refusal).rejects.toHaveProperty(
      'message',
      'This file is a WebP image, but it was added as a JPEG. Rename it to end in .webp and add it again.',
    )
  })

  test('the right leading bytes on a body that does not decode', async () => {
    const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)])
    await expect(processImage(broken, 'image/jpeg')).rejects.toMatchObject({
      reason: 'asset-not-an-image',
      check: 'header',
      operation: 'VipsJpeg',
    })
  })

  test('headers that read, on pixels that do not decode, naming the failed operation', async () => {
    // The header claims 10,000 × 5,000; there are no pixels behind it.
    const refusal: unknown = await processImage(
      await pngClaiming(10_000, 5_000),
      'image/png',
    ).catch((error: unknown) => error)
    expect(refusal).toMatchObject({ reason: 'asset-not-an-image', check: 'decode' })
    expect((refusal as { operation?: string }).operation).toMatch(/^\w+$/)
  })

  // Each limit is read from the headers before anything is decoded, so a header that claims the
  // size is enough. No test builds a large image.
  test.each([
    ['a side over 65,500 px', () => pngClaiming(65_501, 1), 'asset-too-wide-or-tall'],
    ['a frame over 50 MP', () => pngClaiming(10_000, 5_001), 'asset-too-many-pixels'],
    ['a frame of exactly 50 MP', () => pngClaiming(10_000, 5_000), 'asset-not-an-image'],
    ['an animation of 301 frames', () => gifClaiming(1, 1, 301), 'asset-too-many-frames'],
    [
      '300 frames over 100 MP in all',
      () => gifClaiming(600, 600, 300),
      'asset-animation-too-large',
    ],
  ] as const)('%s', async (_name, make, reason) => {
    const image = await make()
    const started = performance.now()
    await expect(
      processImage(image, image[0] === 0x89 ? 'image/png' : 'image/gif'),
    ).rejects.toMatchObject({
      reason,
    })
    // Refused from the headers: nothing as large as the claim was decoded.
    expect(performance.now() - started).toBeLessThan(500)
  })

  test('an SVG handed straight to sharp, past the leading-bytes check', async () => {
    await expect(sharp(SVG).metadata()).rejects.toThrow()
  })
})

describe('processImage time', () => {
  /**
   * A truecolour PNG of two-colour noise, 6000 × 6000 (36 MP, under 10 MiB at level 6). Its
   * re-encode takes about 1.5 s on a development laptop and longer on one CPU, so a 1 s limit
   * always stops it. Truecolour, because the palette path quantises after libvips's last progress
   * signal and is not stopped.
   */
  async function slowPng(): Promise<Buffer> {
    const side = 6000
    const rgb = Buffer.alloc(side * side * 3)
    let state = 12345
    for (let pixel = 0; pixel < side * side; pixel += 1) {
      state ^= state << 13
      state ^= state >>> 17
      state ^= state << 5
      const on = state & 1
      rgb[pixel * 3] = on ? 200 : 30
      rgb[pixel * 3 + 1] = on ? 40 : 160
      rgb[pixel * 3 + 2] = on ? 90 : 220
    }
    return sharp(rgb, { raw: { width: side, height: side, channels: 3 } })
      .png({ compressionLevel: 6 })
      .toBuffer()
  }

  // Heavy by nature: building the input costs about as much as re-encoding it (1.5 s), and
  // sharp's limit counts whole seconds, so the run waits 1 s more.
  test('stops a re-encode that runs past the timeout, as its own refusal', async () => {
    const png = await slowPng()

    // The reason pins how the timeout is recognised (a message starting with `timeout:`): if sharp
    // changes it, this refusal becomes `asset-not-an-image`. Without the timeout the re-encode
    // completes and the promise resolves.
    await expect(processImage(png, 'image/png', { timeoutSeconds: 1 })).rejects.toMatchObject({
      reason: 'asset-processing-timeout',
    })
  }, 15_000)
})

describe('processImage writes', () => {
  test('a JPEG upright, without EXIF or GPS', async () => {
    const jpeg = await sidewaysJpegWithGps({ width: 40, height: 20 })
    expect((await sharp(jpeg).metadata()).exif).toBeDefined()

    const out = await processImage(jpeg, 'image/jpeg')
    const metadata = await sharp(out.body).metadata()

    expect(out).toMatchObject({ contentType: 'image/jpeg', width: 20, height: 40, animated: false })
    expect(metadata).toMatchObject({ format: 'jpeg', width: 20, height: 40 })
    expect(metadata.exif).toBeUndefined()
    expect(metadata.orientation).toBeUndefined()
    expect(out.body.includes('TestCam')).toBe(false)
  })

  test('a PNG without the bytes appended after it', async () => {
    const png = Buffer.concat([
      await solidPng({ width: 8, height: 8 }, [10, 20, 30]),
      Buffer.from('<script>alert(1)</script>'),
    ])
    const out = await processImage(png, 'image/png')
    expect(out.body.includes('<script>')).toBe(false)
  })

  test('a palette PNG as a palette, with the same pixels', async () => {
    const png = await palettePng({ width: 64, height: 16 }, 200)
    const out = await processImage(png, 'image/png')

    expect((await sharp(out.body).metadata()).isPalette).toBe(true)
    expect(await sharp(out.body).raw().toBuffer()).toEqual(await sharp(png).raw().toBuffer())
  })

  /**
   * The zlib header at the start of the image data carries the level class in its top two bits:
   * 2 for the default, level 6, and 3 for levels 7 to 9. Level 9 took seconds more on large images
   * for a few per cent of size (see uploads.md, Decisions).
   */
  test.for([
    ['truecolour', () => solidPng({ width: 64, height: 64 }, [10, 20, 30])],
    ['palette', () => palettePng({ width: 64, height: 16 }, 200)],
  ] as const)('a %s PNG at zlib level 6', async ([, source]) => {
    const out = await processImage(await source(), 'image/png')
    const data = pngChunks(out.body).find(([type]) => type === 'IDAT')?.[1]

    expect(data?.[1] === undefined ? undefined : data[1] >> 6).toBe(2)
  })

  test('a 16-bit PNG at 8 bits a channel', async () => {
    // A Uint16Array is read as 16 bits a channel.
    const png16 = await sharp(new Uint16Array(8 * 8 * 3).fill(0x8080), {
      raw: { width: 8, height: 8, channels: 3 },
    })
      .toColourspace('rgb16')
      .png()
      .toBuffer()
    expect((await sharp(png16).metadata()).depth).toBe('ushort')

    const out = await processImage(png16, 'image/png')
    expect((await sharp(out.body).metadata()).depth).toBe('uchar')
  })

  test('a lossless WebP lossless, and a lossy one lossy', async () => {
    const source = await solidPng({ width: 16, height: 16 }, [200, 10, 10])
    const lossless = await sharp(source).webp({ lossless: true }).toBuffer()
    const lossy = await sharp(source).webp({ quality: 60 }).toBuffer()

    expect(isLosslessWebp((await processImage(lossless, 'image/webp')).body)).toBe(true)
    expect(isLosslessWebp((await processImage(lossy, 'image/webp')).body)).toBe(false)
  })

  test.each(['gif', 'webp'] as const)(
    'an animated %s with its frames, delays, and loop',
    async (format) => {
      const input = await animation(format, { width: 12, height: 10 }, 5)
      const out = await processImage(input, `image/${format}`)
      const metadata = await sharp(out.body, { animated: true }).metadata()

      expect(out).toMatchObject({ width: 12, height: 10, animated: true })
      expect(metadata).toMatchObject({ format, pages: 5, pageHeight: 10, loop: 0 })
      expect(metadata.delay).toEqual([100, 100, 100, 100, 100])
    },
  )

  test('a single-frame GIF as not animated', async () => {
    const out = await processImage(await animation('gif', { width: 6, height: 4 }, 1), 'image/gif')
    expect(out).toMatchObject({ contentType: 'image/gif', width: 6, height: 4, animated: false })
  })
})

describe('processImage colour', () => {
  test('an untagged image as plain sRGB with no profile', async () => {
    const out = await processImage(
      await solidPng({ width: 4, height: 4 }, [200, 30, 40]),
      'image/png',
    )
    expect((await sharp(out.body).metadata()).icc).toBeUndefined()
    expect((await storedPixel(out.body)).values).toEqual([200, 30, 40])
  })

  test('an sRGB-tagged image as plain sRGB with no profile', async () => {
    const png = await taggedPng(
      { width: 4, height: 4 },
      [200, 30, 40],
      rgbProfile('sRGB IEC61966-2.1 (test)', PRIMARIES.srgb),
    )
    const out = await processImage(png, 'image/png')
    expect((await sharp(out.body).metadata()).icc).toBeUndefined()
  })

  test('Display P3 green kept exactly, tagged with the standard P3 profile', async () => {
    const png = await taggedPng(
      { width: 4, height: 4 },
      [0, 255, 0],
      rgbProfile('Display P3 (test)', PRIMARIES.displayP3),
    )
    const out = await processImage(png, 'image/png')
    const icc = (await sharp(out.body).metadata()).icc

    expect((await storedPixel(out.body)).values).toEqual([0, 255, 0])
    expect(iccDescription(icc ?? new Uint8Array())).toMatch(/P3/)
  })

  test("a device profile's colours converted into P3, and its name not kept", async () => {
    const png = await taggedPng(
      { width: 4, height: 4 },
      [200, 30, 40],
      rgbProfile(DEVICE, PRIMARIES.adobeRgb),
    )
    for (const type of ['image/png', 'image/jpeg', 'image/webp'] as const) {
      const input =
        type === 'image/png'
          ? png
          : await sharp(png)
              .keepIccProfile()
              .toFormat(type.slice(6) as 'jpeg')
              .toBuffer()
      const out = await processImage(input, type)
      const icc = (await sharp(out.body).metadata()).icc

      expect(iccDescription(icc ?? new Uint8Array())).toMatch(/P3/)
      expect(out.body.includes(DEVICE)).toBe(false)
      expect(icc?.includes(DEVICE)).toBe(false)
    }
  })

  test.each(['desc', 'mluc'] as const)(
    'a 1 KB PNG whose profile has a %s of a million letters: a result or a refusal, never a fault',
    async (type) => {
      const png = embedIccProfile(
        await solidPng({ width: 8, height: 8 }, [10, 200, 30]),
        profileWithLongDescription(1_000_000, type),
      )
      expect(png.length).toBeLessThan(2_000)

      const outcome = await processImage(png, 'image/png').then(
        (image) => ({ image, error: undefined }),
        (error: unknown) => ({ image: undefined, error }),
      )
      if (outcome.error === undefined) expect(outcome.image?.contentType).toBe('image/png')
      else expect(isImageRefusal(outcome.error)).toBe(true)
    },
  )

  test('a grey image with a grey profile converted through it, as one channel with no profile', async () => {
    // Gray Gamma 1.8: a stored 128 is (128/255)^1.8 = 0.290 linear light, which sRGB's curve
    // writes as 146.5. Allowed ±2: the curve's gamma is stored as 1.80078 (8.8 fixed point), and
    // the conversion runs at 8 bits.
    const png = embedIccProfile(
      await greyPng({ width: 4, height: 4 }, 128),
      greyProfile('Gray Gamma 1.8', 1.8),
    )
    const out = await processImage(png, 'image/png')
    const metadata = await sharp(out.body).metadata()
    const pixel = await storedPixel(out.body)

    expect(metadata).toMatchObject({ channels: 1, space: 'b-w' })
    expect(metadata.icc).toBeUndefined()
    expect(Math.abs((pixel.values[0] ?? 0) - 146.5)).toBeLessThanOrEqual(2)
  })

  test('an untagged grey image unchanged, as one channel', async () => {
    const out = await processImage(await greyPng({ width: 4, height: 4 }, 128), 'image/png')
    expect(await sharp(out.body).metadata()).toMatchObject({ channels: 1, space: 'b-w' })
    expect((await storedPixel(out.body)).values[0]).toBe(128)
  })

  test.each(['png', 'webp'] as const)('grey with alpha keeps its alpha, as %s', async (format) => {
    const input = await greyAlpha({ width: 16, height: 2 }, 90, format)
    const before = await sharp(input).ensureAlpha().extractChannel('alpha').raw().toBuffer()

    const out = await processImage(input, `image/${format}`)
    const metadata = await sharp(out.body).metadata()
    const after = await sharp(out.body).extractChannel('alpha').raw().toBuffer()

    expect(metadata.hasAlpha).toBe(true)
    // PNG stays grey with alpha; WebP has no grey mode, so it is written as RGB with alpha.
    expect(metadata.channels).toBe(format === 'png' ? 2 : 4)
    expect(after).toEqual(before)
  })
})
