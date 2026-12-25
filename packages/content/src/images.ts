/**
 * What an image upload may be: the types, the size, the pixel and frame limits, and the day's
 * count. The browser checks a file against these before it sends anything, and the server checks
 * every upload against the same values, so the two cannot disagree. Nothing here imports anything.
 */

/** The types an upload may declare and be */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const

export type ImageType = (typeof IMAGE_TYPES)[number]

const allowed = new Set<string>(IMAGE_TYPES)

export function isImageType(value: string): value is ImageType {
  return allowed.has(value)
}

export type ImageTypeName = 'JPEG' | 'PNG' | 'WebP' | 'GIF'

/** How a type is named to an author, and the extension a file of it ends in */
export const IMAGE_TYPE_NAMES: Readonly<
  Record<ImageType, { readonly name: ImageTypeName; readonly extension: string }>
> = {
  'image/jpeg': { name: 'JPEG', extension: 'jpg' },
  'image/png': { name: 'PNG', extension: 'png' },
  'image/webp': { name: 'WebP', extension: 'webp' },
  'image/gif': { name: 'GIF', extension: 'gif' },
}

/** 10 MiB, the most an upload may declare and the most a confirm reads */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

/** Pixels in one frame. A still image is one frame. */
export const MAX_FRAME_PIXELS = 50_000_000

/** Pixels in all frames of an animation together */
export const MAX_TOTAL_PIXELS = 100_000_000

/** Frames in an animation */
export const MAX_FRAMES = 300

/** The longest side, JPEG's own maximum */
export const MAX_SIDE = 65_500

/** Uploads one author may create in 24 hours, refused ones included */
export const UPLOADS_PER_DAY = 200

/**
 * The leading bytes `sniffImageType` reads, and all it needs: a caller reads this many from the
 * start of a file and no more.
 */
export const SNIFF_BYTES = 12

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end))

const startsWith = (bytes: Uint8Array, prefix: readonly number[]) =>
  prefix.every((byte, index) => bytes[index] === byte)

/**
 * The image type the leading bytes say, or `null` for anything else: SVG, HTML, HEIC, AVIF, TIFF,
 * an empty file. Reads at most `SNIFF_BYTES`. The declared type and the file name are never
 * trusted.
 */
export function sniffImageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') {
    return 'image/webp'
  }
  const gif = ascii(bytes, 0, 6)
  if (gif === 'GIF87a' || gif === 'GIF89a') return 'image/gif'
  return null
}

const grouped = new Intl.NumberFormat('en-US')

const typeNames = IMAGE_TYPES.map((type) => IMAGE_TYPE_NAMES[type].name)

/**
 * The limits as an author reads them, built from the values above so a message can never name a
 * number the check does not use. `MAX_UPLOAD_BYTES` is named in MB of 1024 × 1024 bytes, as file
 * managers on most systems show a file's size.
 */
export const IMAGE_LIMIT_TEXT = {
  types: `${typeNames.slice(0, -1).join(', ')}, or ${typeNames.at(-1)}`,
  uploadSize: `${grouped.format(MAX_UPLOAD_BYTES / (1024 * 1024))} MB`,
  side: `${grouped.format(MAX_SIDE)} pixels`,
  framePixels: `${grouped.format(MAX_FRAME_PIXELS / 1_000_000)} megapixels`,
  totalPixels: `${grouped.format(MAX_TOTAL_PIXELS / 1_000_000)} megapixels`,
  frames: `${grouped.format(MAX_FRAMES)} frames`,
  perDay: `${grouped.format(UPLOADS_PER_DAY)} images`,
} as const
