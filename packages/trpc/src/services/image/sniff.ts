/**
 * The four types and the leading-bytes check are defined once in `@hux/content`, which the browser
 * reads too.
 */
export {
  IMAGE_TYPES,
  IMAGE_TYPE_NAMES,
  type ImageType,
  isImageType,
  sniffImageType,
} from '@hux/content'

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end))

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
