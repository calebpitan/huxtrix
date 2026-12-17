/**
 * The most characters of a profile description that are read. Only the start matters to the sRGB
 * test, and a description is author-sized data: an upload of about 1 KB can carry a deflated
 * profile with a description of millions of characters.
 */
export const MAX_DESCRIPTION_CHARS = 64

/** Real profiles have a few dozen tags. The table is not read past this many entries. */
const MAX_TAGS = 256
const HEADER_BYTES = 128
const TAG_ENTRY_BYTES = 12

/** `length` bytes at `start` lie inside `bytes` */
function inside(bytes: Uint8Array, start: number, length: number) {
  return start >= 0 && length >= 0 && start + length <= bytes.length
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

function uint32(bytes: Uint8Array, at: number): number | null {
  return inside(bytes, at, 4) ? view(bytes).getUint32(at) : null
}

function uint16(bytes: Uint8Array, at: number): number | null {
  return inside(bytes, at, 2) ? view(bytes).getUint16(at) : null
}

/** At most `MAX_DESCRIPTION_CHARS` one-byte characters from `start`, inside `end` */
function latin1(bytes: Uint8Array, start: number, end: number): string {
  let text = ''
  for (let at = start; at < end && text.length < MAX_DESCRIPTION_CHARS; at += 1) {
    text += String.fromCharCode(bytes[at] ?? 0)
  }
  return text
}

/** At most `MAX_DESCRIPTION_CHARS` UTF-16BE characters from `start`, inside `end` */
function utf16(bytes: Uint8Array, start: number, end: number): string {
  let text = ''
  for (let at = start; at + 1 < end && text.length < MAX_DESCRIPTION_CHARS; at += 2) {
    text += String.fromCharCode(uint16(bytes, at) ?? 0)
  }
  return text
}

const trimNulls = (text: string) => text.replace(/\0[\s\S]*$/, '')

/**
 * Reads the start of an ICC profile's description: the `desc` tag, as a v2
 * `textDescriptionType` or a v4 `multiLocalizedUnicodeType`, at most `MAX_DESCRIPTION_CHARS`
 * characters. Returns `null` for anything it cannot read; it never throws, whatever the bytes. The
 * description is only compared, never stored or logged: a device profile can name the device.
 */
export function iccDescription(profile: Uint8Array): string | null {
  const count = uint32(profile, HEADER_BYTES)
  if (count === null) return null

  for (let index = 0; index < Math.min(count, MAX_TAGS); index += 1) {
    const entry = HEADER_BYTES + 4 + index * TAG_ENTRY_BYTES
    if (!inside(profile, entry, TAG_ENTRY_BYTES)) return null
    if (latin1(profile, entry, entry + 4) !== 'desc') continue

    const offset = uint32(profile, entry + 4) ?? -1
    const size = uint32(profile, entry + 8) ?? -1
    if (size < 12 || !inside(profile, offset, size)) return null
    const end = offset + size
    const type = latin1(profile, offset, offset + 4)

    if (type === 'desc') {
      const length = uint32(profile, offset + 8) ?? 0
      return trimNulls(latin1(profile, offset + 12, Math.min(end, offset + 12 + length)))
    }
    if (type === 'mluc') {
      // The first record: language, country, length, and offset from the tag's start.
      const records = uint32(profile, offset + 8) ?? 0
      const length = uint32(profile, offset + 20)
      const start = uint32(profile, offset + 24)
      if (records === 0 || length === null || start === null) return null
      const textStart = offset + start
      if (!inside(profile, textStart, 0) || textStart > end) return null
      return trimNulls(utf16(profile, textStart, Math.min(end, textStart + length)))
    }
    return null
  }
  return null
}

/**
 * Whether an image with this profile can be written as plain sRGB with no profile: no profile, or
 * one whose description says sRGB. Any other profile, and one that cannot be read, goes through
 * Display P3; see `colourPolicy` in `process.ts`. Never throws.
 */
export function isSrgbOrNone(profile: Uint8Array | undefined): boolean {
  if (!profile) return true
  return /srgb/i.test(iccDescription(profile) ?? '')
}
