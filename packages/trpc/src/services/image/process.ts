import type { Metadata, Sharp } from 'sharp'

import { AssetAnimationTooLargeError } from '../../server/errors/asset/animation-too-large'
import { AssetNotAnImageError } from '../../server/errors/asset/not-an-image'
import { AssetProcessingTimeoutError } from '../../server/errors/asset/processing-timeout'
import { AssetTooLargeError } from '../../server/errors/asset/too-large'
import { AssetTooManyFramesError } from '../../server/errors/asset/too-many-frames'
import { AssetTooManyPixelsError } from '../../server/errors/asset/too-many-pixels'
import { AssetTooWideOrTallError } from '../../server/errors/asset/too-wide-or-tall'
import { AssetTypeMismatchError } from '../../server/errors/asset/type-mismatch'
import { isSrgbOrNone } from './icc'
import {
  IMAGE_TIMEOUT_SECONDS,
  MAX_FRAMES,
  MAX_FRAME_PIXELS,
  MAX_SIDE,
  MAX_TOTAL_PIXELS,
  MAX_UPLOAD_BYTES,
  PNG_COMPRESSION_LEVEL,
} from './limits'
import { loadSharp } from './sharp'
import { IMAGE_TYPE_NAMES, type ImageType, isLosslessWebp, sniffImageType } from './sniff'

export interface ProcessedImage {
  body: Buffer
  /** From the encoder's output, never from the upload */
  contentType: ImageType
  /** Upright, after the EXIF orientation is applied. For an animation, one frame's size. */
  width: number
  height: number
  /** More than one frame */
  animated: boolean
  /** Frames in the image; 1 for a still image */
  frames: number
}

/** Every refusal `processImage` can give. Anything else it throws is a fault. */
export type ImageRefusal =
  | AssetNotAnImageError
  | AssetTypeMismatchError
  | AssetTooLargeError
  | AssetTooManyPixelsError
  | AssetTooWideOrTallError
  | AssetTooManyFramesError
  | AssetAnimationTooLargeError
  | AssetProcessingTimeoutError

const REFUSALS = [
  AssetNotAnImageError,
  AssetTypeMismatchError,
  AssetTooLargeError,
  AssetTooManyPixelsError,
  AssetTooWideOrTallError,
  AssetTooManyFramesError,
  AssetAnimationTooLargeError,
  AssetProcessingTimeoutError,
]

export function isImageRefusal(error: unknown): error is ImageRefusal {
  return REFUSALS.some((Refusal) => error instanceof Refusal)
}

const FORMAT_TYPES: Partial<Record<string, ImageType>> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
}

/** Checks the limits from the headers alone, before anything is decoded. */
function checkLimits(metadata: Metadata) {
  const frames = metadata.pages ?? 1
  const width = metadata.width
  const frameHeight = metadata.pageHeight ?? metadata.height
  const framePixels = width * frameHeight

  if (width > MAX_SIDE || frameHeight > MAX_SIDE) throw new AssetTooWideOrTallError()
  if (framePixels > MAX_FRAME_PIXELS) throw new AssetTooManyPixelsError()
  if (frames > MAX_FRAMES) throw new AssetTooManyFramesError()
  if (framePixels * frames > MAX_TOTAL_PIXELS) throw new AssetAnimationTooLargeError()
}

/**
 * The colour step.
 *
 * - Greyscale stays one channel, converted to sRGB's grey through its own profile if it has one,
 *   and written with no profile.
 * - No profile, or an sRGB one: sharp's default, plain sRGB with no profile.
 * - Any other profile: converted into Display P3 at 16 bits, and sharp's own small P3 profile is
 *   attached. Wide colours survive, and no text from the upload's profile reaches the output.
 */
function colourPolicy(image: Sharp, metadata: Metadata): Sharp {
  if (metadata.space === 'b-w' || metadata.space === 'grey16') return image.toColourspace('b-w')
  if (isSrgbOrNone(metadata.icc)) return image
  return image.pipelineColourspace('rgb16').withIccProfile('p3')
}

function encode(image: Sharp, type: ImageType, bytes: Uint8Array, metadata: Metadata): Sharp {
  switch (type) {
    case 'image/jpeg':
      return image.jpeg({ quality: 85, mozjpeg: true })
    case 'image/png':
      return metadata.isPalette
        ? image.png({ compressionLevel: PNG_COMPRESSION_LEVEL, palette: true, dither: 0 })
        : image.png({ compressionLevel: PNG_COMPRESSION_LEVEL })
    case 'image/webp':
      return isLosslessWebp(bytes)
        ? image.webp({ lossless: true, effort: 4 })
        : image.webp({ quality: 85, effort: 4 })
    case 'image/gif':
      return image.gif()
  }
}

export interface ProcessImageOptions {
  /** Defaults to `IMAGE_TIMEOUT_SECONDS`. At least 1: sharp counts whole seconds. */
  timeoutSeconds?: number
}

/**
 * sharp's own timeout fails with a plain `Error` whose message starts with `timeout:` (sharp
 * 0.35.6, libvips 8.18). `process.test.ts` pins this, so an upgrade that changes it fails there.
 */
function isSharpTimeout(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith('timeout:')
}

/**
 * An identifier a libvips message starts with, such as `pngload_buffer:` or `VipsJpeg:`, after
 * the fixed text sharp puts before a header error.
 */
const OPERATION = /^(?:Input buffer has corrupt header: )?([A-Za-z_][A-Za-z0-9_]{0,39}):/

/**
 * The libvips operation named at the start of sharp's message, when there is one. Only the
 * identifier is kept: the rest of the message is never logged.
 */
export function libvipsOperation(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined
  return OPERATION.exec(error.message)?.[1]
}

async function readMetadata(bytes: Uint8Array): Promise<Metadata> {
  try {
    // Headers only. No pixel limit here: the limits below give each its own reason.
    return await loadSharp()(bytes, { animated: true, limitInputPixels: false }).metadata()
  } catch (error) {
    throw new AssetNotAnImageError({ check: 'header', operation: libvipsOperation(error) })
  }
}

/**
 * Checks an upload and re-encodes it, so what is stored is always an image the server wrote: no
 * EXIF, GPS, XMP, or comments, no bytes after the image, upright, in a known colour space.
 *
 * Refuses with one of `ImageRefusal`: by size, by leading bytes, by a type other than the declared
 * one, by the limits read from the headers, when sharp cannot decode it, or when decoding and
 * re-encoding run past the timeout.
 */
export async function processImage(
  bytes: Uint8Array,
  declared: ImageType,
  options: ProcessImageOptions = {},
): Promise<ProcessedImage> {
  if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new AssetTooLargeError()

  const actual = sniffImageType(bytes)
  if (!actual) throw new AssetNotAnImageError({ check: 'sniff' })
  if (actual !== declared) {
    throw new AssetTypeMismatchError({
      types: { declared: IMAGE_TYPE_NAMES[declared], actual: IMAGE_TYPE_NAMES[actual] },
    })
  }

  const metadata = await readMetadata(bytes)
  // No known file reaches this: the four loaders allowed in `sharp.ts` decide on the same
  // leading bytes as the sniff. It guards a loader added to that list later, which could read a
  // file the sniff named differently.
  if (FORMAT_TYPES[metadata.format] !== actual) throw new AssetNotAnImageError({ check: 'format' })
  checkLimits(metadata)

  const frames = metadata.pages ?? 1
  const animated = frames > 1
  const input = loadSharp()(bytes, { animated, limitInputPixels: MAX_TOTAL_PIXELS })
  // EXIF orientation applies to a still image only.
  const oriented = animated ? input : input.autoOrient()
  const pipeline = encode(colourPolicy(oriented, metadata), actual, bytes, metadata).timeout({
    seconds: options.timeoutSeconds ?? IMAGE_TIMEOUT_SECONDS,
  })

  let output: { data: Buffer; info: { format: string; width: number; height: number } }
  try {
    output = await pipeline.toBuffer({ resolveWithObject: true })
  } catch (error) {
    if (isSharpTimeout(error)) throw new AssetProcessingTimeoutError()
    throw new AssetNotAnImageError({ check: 'decode', operation: libvipsOperation(error) })
  }

  const contentType = FORMAT_TYPES[output.info.format]
  if (!contentType) throw new Error(`Unexpected output format: ${output.info.format}`)

  return {
    body: output.data,
    contentType,
    width: output.info.width,
    height: animated ? output.info.height / frames : output.info.height,
    animated,
    frames,
  }
}
