/**
 * Reads the description of an ICC profile: the `desc` tag, as a v2 `textDescriptionType` or a v4
 * `multiLocalizedUnicodeType`. Returns `null` for anything it cannot read. The description is only
 * compared, never stored or logged: a device profile can name the device it came from.
 */
export function iccDescription(profile: Uint8Array): string | null {
  if (profile.length < 132) return null
  const view = new DataView(profile.buffer, profile.byteOffset, profile.byteLength)
  const count = view.getUint32(128)
  if (count > 1024 || 132 + count * 12 > profile.length) return null

  for (let index = 0; index < count; index += 1) {
    const entry = 132 + index * 12
    if (ascii(profile, entry, entry + 4) !== 'desc') continue
    const offset = view.getUint32(entry + 4)
    const size = view.getUint32(entry + 8)
    if (offset + size > profile.length || size < 12) return null
    const tag = profile.subarray(offset, offset + size)
    const type = ascii(tag, 0, 4)

    if (type === 'desc') {
      const length = new DataView(tag.buffer, tag.byteOffset, tag.byteLength).getUint32(8)
      if (12 + length > tag.length) return null
      return ascii(tag, 12, 12 + length).replace(/\0+$/, '')
    }
    if (type === 'mluc') {
      const tagView = new DataView(tag.buffer, tag.byteOffset, tag.byteLength)
      if (tagView.getUint32(8) === 0 || tag.length < 28) return null
      const length = tagView.getUint32(20)
      const start = tagView.getUint32(24)
      if (start + length > tag.length) return null
      let text = ''
      for (let at = start; at + 1 < start + length; at += 2) {
        text += String.fromCharCode(tagView.getUint16(at))
      }
      return text.replace(/\0+$/, '')
    }
    return null
  }
  return null
}

function ascii(bytes: Uint8Array, start: number, end: number) {
  return String.fromCharCode(...bytes.subarray(start, end))
}

/**
 * Whether an image with this profile can be written as plain sRGB with no profile: no profile, or
 * one whose description says sRGB. Any other profile goes through Display P3 so wide colours are
 * kept; see `colourPolicy` in `process.ts`.
 */
export function isSrgbOrNone(profile: Uint8Array | undefined): boolean {
  if (!profile) return true
  return /srgb/i.test(iccDescription(profile) ?? '')
}
