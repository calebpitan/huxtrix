import { loadSharp } from '../services/image/sharp'
import { embedIccProfile } from './png'

const sharp = loadSharp()

/**
 * Small images for tests, made with the same sharp the upload code uses. Each is a few kilobytes,
 * so the limits are tested with headers that claim a large size, not with large images.
 */

interface Size {
  width: number
  height: number
}

function rawRgb(
  { width, height }: Size,
  pixel: (x: number, y: number) => [number, number, number],
) {
  const data = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set(pixel(x, y), (y * width + x) * 3)
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } })
}

/** A gradient, so a re-encode has something to compress */
export function gradient(size: Size) {
  return rawRgb(size, (x, y) => [(x * 7) % 256, (y * 5) % 256, ((x + y) * 3) % 256])
}

export function solidPng(size: Size, colour: [number, number, number]): Promise<Buffer> {
  return rawRgb(size, () => colour)
    .png()
    .toBuffer()
}

/** A JPEG stored sideways, with EXIF orientation 6 (turn 90° clockwise to view) and a GPS position */
export function sidewaysJpegWithGps(stored: Size): Promise<Buffer> {
  return gradient(stored)
    .jpeg({ quality: 90 })
    .withMetadata({ orientation: 6 })
    .withExifMerge({
      IFD0: { Make: 'TestCam', Model: 'Ninety' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1' },
    })
    .toBuffer()
}

/** A grey PNG, one channel, every pixel `value` */
export function greyPng(size: Size, value: number): Promise<Buffer> {
  const data = Buffer.alloc(size.width * size.height, value)
  return sharp(data, { raw: { ...size, channels: 1 } })
    .toColourspace('b-w')
    .png()
    .toBuffer()
}

/** Grey with alpha: grey `value`, and alpha rising from 0 along each row */
export function greyAlpha(size: Size, value: number, format: 'png' | 'webp'): Promise<Buffer> {
  const data = Buffer.alloc(size.width * size.height * 2)
  for (let index = 0; index < size.width * size.height; index += 1) {
    data[index * 2] = value
    data[index * 2 + 1] = (index % size.width) * Math.floor(256 / size.width)
  }
  const image = sharp(data, { raw: { ...size, channels: 2 } }).toColourspace('b-w')
  return format === 'png' ? image.png().toBuffer() : image.webp({ lossless: true }).toBuffer()
}

/** A PNG whose stored values are `colour`, tagged with `profile` without converting them */
export async function taggedPng(
  size: Size,
  colour: [number, number, number],
  profile: Buffer,
): Promise<Buffer> {
  return embedIccProfile(await solidPng(size, colour), profile)
}

/** A palette PNG of `colours` distinct colours in vertical stripes */
export function palettePng(size: Size, colours: number): Promise<Buffer> {
  return rawRgb(size, (x) => {
    const index = x % colours
    return [index, 255 - index, (index * 37) % 256]
  })
    .png({ palette: true, colours, dither: 0 })
    .toBuffer()
}

/** An animation of `frames` frames, each a different solid colour, 100 ms apart, looping forever */
export async function animation(
  format: 'gif' | 'webp',
  frame: Size,
  frames: number,
): Promise<Buffer> {
  const height = frame.height * frames
  const data = Buffer.alloc(frame.width * height * 3)
  for (let page = 0; page < frames; page += 1) {
    const colour = [(page * 40) % 256, 255 - ((page * 40) % 256), (page * 90) % 256]
    for (let pixel = 0; pixel < frame.width * frame.height; pixel += 1) {
      data.set(colour, (page * frame.width * frame.height + pixel) * 3)
    }
  }
  const image = sharp(data, {
    raw: { width: frame.width, height, channels: 3, pageHeight: frame.height },
  })
  const options = { loop: 0, delay: Array<number>(frames).fill(100) }
  return format === 'gif'
    ? image.gif(options).toBuffer()
    : image.webp({ ...options, quality: 80 }).toBuffer()
}

/**
 * A PNG whose header claims `width` × `height`, followed by nothing but the end. sharp reads the
 * size from the header, so the limits are tested without a large image.
 */
export async function pngClaiming(width: number, height: number): Promise<Buffer> {
  const png = await solidPng({ width: 1, height: 1 }, [0, 0, 0])
  const claimed = Buffer.from(png)
  // IHDR's data starts after the 8-byte signature and the chunk's length and type.
  claimed.writeUInt32BE(width, 16)
  claimed.writeUInt32BE(height, 20)
  const { crc32 } = await import('node:zlib')
  claimed.writeUInt32BE(crc32(claimed.subarray(12, 29)), 29)
  return claimed
}

/**
 * A GIF whose logical screen is `width` × `height`, with `frames` frames of one pixel each. libvips
 * counts each frame at the screen's size.
 */
export function gifClaiming(width: number, height: number, frames: number): Buffer {
  const header = Buffer.alloc(13)
  header.write('GIF89a', 0, 'latin1')
  header.writeUInt16LE(width, 6)
  header.writeUInt16LE(height, 8)
  // A global colour table of two entries, black and white.
  header[10] = 0x80
  const palette = Buffer.from([0, 0, 0, 255, 255, 255])
  const loop = Buffer.from([0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0])
  const frame = Buffer.from([
    // Graphic control: 100 ms
    0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00,
    // Image descriptor: 1 × 1 at 0,0
    0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0,
    // LZW minimum code size 2, one sub-block holding one pixel of colour 0, then the end
    0x02, 0x02, 0x44, 0x01, 0x00,
  ])
  return Buffer.concat([
    header,
    palette,
    loop,
    ...Array<Buffer>(frames).fill(frame),
    Buffer.from([0x3b]),
  ])
}

export const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>',
)

export const HTML = Buffer.from(
  '<!doctype html><html><body><script>alert(1)</script></body></html>',
)

/** The leading bytes of an HEIC file: an `ftyp` box of brand `heic` */
export const HEIC = Buffer.from([0, 0, 0, 0x18, ...Buffer.from('ftypheic'), 0, 0, 0, 0])

/** The leading bytes of an AVIF file: an `ftyp` box of brand `avif` */
export const AVIF = Buffer.from([0, 0, 0, 0x18, ...Buffer.from('ftypavif'), 0, 0, 0, 0])
