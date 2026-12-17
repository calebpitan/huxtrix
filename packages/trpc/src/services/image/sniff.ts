import type { ImageTypeName } from '../../server/errors/asset/type-mismatch'

/** The types an upload may declare and be */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const

export type ImageType = (typeof IMAGE_TYPES)[number]

const allowed = new Set<string>(IMAGE_TYPES)

export function isImageType(value: string): value is ImageType {
  return allowed.has(value)
}

/** How a type is named to an author, and the extension a file of it ends in */
export const IMAGE_TYPE_NAMES: Record<ImageType, { name: ImageTypeName; extension: string }> = {
  'image/jpeg': { name: 'JPEG', extension: 'jpg' },
  'image/png': { name: 'PNG', extension: 'png' },
  'image/webp': { name: 'WebP', extension: 'webp' },
  'image/gif': { name: 'GIF', extension: 'gif' },
}

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end))

const startsWith = (bytes: Uint8Array, prefix: readonly number[]) =>
  prefix.every((byte, index) => bytes[index] === byte)

/**
 * The image type the leading bytes say, or `null` for anything else: SVG, HTML, HEIC, AVIF, TIFF,
 * an empty file. The declared type and the file name are never trusted.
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

/** The RIFF chunks from `start` to `end`, as `[fourcc, payload start, payload end]` */
function* riffChunks(bytes: Uint8Array, start: number, end: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = start
  while (offset + 8 <= end) {
    const fourcc = ascii(bytes, offset, offset + 4)
    const size = view.getUint32(offset + 4, true)
    const payload = offset + 8
    yield [fourcc, payload, Math.min(payload + size, end)] as const
    offset = payload + size + (size % 2)
  }
}

/**
 * Whether a WebP is lossless: every image in it, the still image or each animation frame, is a
 * `VP8L` chunk. sharp's metadata does not say. Re-encoding a lossless WebP as lossy can make it
 * many times larger (a 584-byte screenshot became 15,320 bytes at quality 85).
 */
export function isLosslessWebp(bytes: Uint8Array): boolean {
  const kinds: string[] = []
  for (const [fourcc, start, end] of riffChunks(bytes, 12, bytes.length)) {
    if (fourcc === 'VP8 ' || fourcc === 'VP8L') kinds.push(fourcc)
    if (fourcc === 'ANMF') {
      // A frame's 16-byte header (position, size, duration, flags), then its own chunks.
      for (const [inner] of riffChunks(bytes, start + 16, end)) {
        if (inner === 'VP8 ' || inner === 'VP8L') kinds.push(inner)
      }
    }
  }
  return kinds.length > 0 && kinds.every((kind) => kind === 'VP8L')
}
