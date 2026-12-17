/**
 * Builds small ICC v2 profiles for tests, so no test reads a profile from the system. Each has a
 * description, a D50 white point, and a pure gamma curve. Enough for libvips to convert through.
 */

type XYZ = readonly [number, number, number]

const D50: XYZ = [0.9642, 1, 0.8249]

/** Primaries adapted to D50, as ICC profiles store them */
export const PRIMARIES = {
  srgb: [
    [0.4361, 0.2225, 0.0139],
    [0.3851, 0.7169, 0.0971],
    [0.1431, 0.0606, 0.7141],
  ],
  displayP3: [
    [0.5151, 0.2412, -0.0011],
    [0.292, 0.6922, 0.0419],
    [0.1571, 0.0666, 0.7841],
  ],
  adobeRgb: [
    [0.6097, 0.3111, 0.0195],
    [0.2053, 0.6257, 0.0609],
    [0.1492, 0.0632, 0.7446],
  ],
} as const satisfies Record<string, readonly [XYZ, XYZ, XYZ]>

function s15Fixed16(value: number): Buffer {
  const buffer = Buffer.alloc(4)
  buffer.writeInt32BE(Math.round(value * 65536))
  return buffer
}

function xyzTag(xyz: XYZ): Buffer {
  return Buffer.concat([Buffer.from('XYZ '), Buffer.alloc(4), ...xyz.map(s15Fixed16)])
}

function curveTag(gamma: number): Buffer {
  const buffer = Buffer.alloc(14)
  buffer.write('curv', 0)
  buffer.writeUInt32BE(1, 8)
  buffer.writeUInt16BE(Math.round(gamma * 256), 12)
  return buffer
}

function descriptionTag(text: string): Buffer {
  const ascii = Buffer.from(`${text}\0`, 'latin1')
  const count = Buffer.alloc(4)
  count.writeUInt32BE(ascii.length)
  // Unicode language and count, ScriptCode code and count, and its 67 bytes: all empty.
  return Buffer.concat([
    Buffer.from('desc'),
    Buffer.alloc(4),
    count,
    ascii,
    Buffer.alloc(4 + 4 + 2 + 1 + 67),
  ])
}

function textTag(text: string): Buffer {
  return Buffer.concat([Buffer.from('text'), Buffer.alloc(4), Buffer.from(`${text}\0`, 'latin1')])
}

function pad4(buffer: Buffer): Buffer {
  const rest = buffer.length % 4
  return rest === 0 ? buffer : Buffer.concat([buffer, Buffer.alloc(4 - rest)])
}

function assemble(colourSpace: 'RGB ' | 'GRAY', tags: [string, Buffer][]): Buffer {
  const tableSize = 4 + tags.length * 12
  let offset = 128 + tableSize
  const table = Buffer.alloc(tableSize)
  table.writeUInt32BE(tags.length, 0)
  const bodies: Buffer[] = []
  tags.forEach(([signature, data], index) => {
    const entry = 4 + index * 12
    table.write(signature, entry, 'latin1')
    table.writeUInt32BE(offset, entry + 4)
    table.writeUInt32BE(data.length, entry + 8)
    const padded = pad4(data)
    bodies.push(padded)
    offset += padded.length
  })

  const header = Buffer.alloc(128)
  header.writeUInt32BE(offset, 0)
  header.writeUInt32BE(0x02100000, 8)
  header.write('mntr', 12, 'latin1')
  header.write(colourSpace, 16, 'latin1')
  header.write('XYZ ', 20, 'latin1')
  header.writeUInt16BE(2026, 24)
  header.writeUInt16BE(1, 26)
  header.writeUInt16BE(1, 28)
  header.write('acsp', 36, 'latin1')
  D50.forEach((value, index) => s15Fixed16(value).copy(header, 68 + index * 4))

  return Buffer.concat([header, table, ...bodies])
}

/** An RGB monitor profile with the given primaries and one gamma for all three channels. */
export function rgbProfile(
  description: string,
  primaries: readonly [XYZ, XYZ, XYZ],
  gamma = 2.2,
): Buffer {
  const curve = curveTag(gamma)
  return assemble('RGB ', [
    ['desc', descriptionTag(description)],
    ['wtpt', xyzTag(D50)],
    ['rXYZ', xyzTag(primaries[0])],
    ['gXYZ', xyzTag(primaries[1])],
    ['bXYZ', xyzTag(primaries[2])],
    ['rTRC', curve],
    ['gTRC', curve],
    ['bTRC', curve],
    ['cprt', textTag('No copyright, test profile')],
  ])
}

/** A greyscale profile with one gamma curve, such as Gray Gamma 1.8. */
export function greyProfile(description: string, gamma: number): Buffer {
  return assemble('GRAY', [
    ['desc', descriptionTag(description)],
    ['wtpt', xyzTag(D50)],
    ['kTRC', curveTag(gamma)],
    ['cprt', textTag('No copyright, test profile')],
  ])
}

/**
 * A profile of a header, one tag entry, and a description of `length` letters: what an upload can
 * carry in a few kilobytes, since the PNG chunk deflates it.
 */
export function profileWithLongDescription(length: number, type: 'desc' | 'mluc'): Buffer {
  const tagSize = type === 'desc' ? 12 + length : 28 + length
  const size = 144 + tagSize
  const profile = Buffer.alloc(size, 0x41)
  profile.fill(0, 0, 144)
  profile.writeUInt32BE(size, 0)
  profile.write('RGB XYZ ', 16, 'latin1')
  profile.write('acsp', 36, 'latin1')
  profile.writeUInt32BE(1, 128)
  profile.write('desc', 132, 'latin1')
  profile.writeUInt32BE(144, 136)
  profile.writeUInt32BE(tagSize, 140)
  if (type === 'desc') {
    profile.write('desc', 144, 'latin1')
    profile.writeUInt32BE(0, 148)
    profile.writeUInt32BE(length, 152)
  } else {
    profile.write('mluc', 144, 'latin1')
    profile.writeUInt32BE(0, 148)
    profile.writeUInt32BE(1, 152)
    profile.writeUInt32BE(12, 156)
    profile.write('enUS', 160, 'latin1')
    profile.writeUInt32BE(length, 164)
    profile.writeUInt32BE(28, 168)
  }
  return profile
}
