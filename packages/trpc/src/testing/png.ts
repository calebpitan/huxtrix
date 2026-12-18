import { crc32, deflateSync } from 'node:zlib'

const SIGNATURE_BYTES = 8

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const typed = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typed))
  return Buffer.concat([length, typed, crc])
}

/** The chunks of a PNG, in order, as `[type, data]`. */
export function pngChunks(png: Uint8Array): [string, Buffer][] {
  const buffer = Buffer.from(png)
  const chunks: [string, Buffer][] = []
  let offset = SIGNATURE_BYTES
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('latin1', offset + 4, offset + 8)
    chunks.push([type, buffer.subarray(offset + 8, offset + 8 + length)])
    offset += 12 + length
  }
  return chunks
}

/**
 * Tags a PNG with an ICC profile without touching its pixels, as a camera or an editor would: the
 * stored values stay as they are and now mean what the profile says. (sharp's `withIccProfile`
 * converts the pixels into the profile instead.) Any profile already there is replaced.
 */
export function embedIccProfile(png: Uint8Array, profile: Buffer, name = 'ICC Profile'): Buffer {
  const buffer = Buffer.from(png)
  const out: Buffer[] = [buffer.subarray(0, SIGNATURE_BYTES)]
  const iccp = chunk(
    'iCCP',
    Buffer.concat([Buffer.from(`${name}\0`, 'latin1'), Buffer.from([0]), deflateSync(profile)]),
  )
  for (const [type, data] of pngChunks(buffer)) {
    if (type === 'iCCP' || type === 'sRGB' || type === 'gAMA' || type === 'cHRM') continue
    out.push(chunk(type, data))
    if (type === 'IHDR') out.push(iccp)
  }
  return Buffer.concat(out)
}
