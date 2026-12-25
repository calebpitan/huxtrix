import { DRAFT_BODY_MAX_DEPTH } from '../limits'

/**
 * What a value is in the body: an array of nodes, a top-level node (an element), any other node (an
 * element or a leaf), or anything else (an attribute).
 */
type Role = 'nodes' | 'block' | 'node' | 'other'

function isContainer(value: unknown): value is object {
  return typeof value === 'object' && value !== null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return isContainer(value) && !Array.isArray(value)
}

/**
 * Whether `body` is a value Plate can open: an array of elements, where an element is an object with
 * a non-empty `children` array of elements or leaves (an object with a string `text`), nested at most
 * `DRAFT_BODY_MAX_DEPTH` deep. Depth counts arrays and objects, the body's own array being level 1,
 * as the save counts it. Walks with a stack, so a deep body cannot overflow the call stack.
 */
export function isOpenableBody(body: unknown): boolean {
  const stack: [unknown, number, Role][] = [[body, 1, 'nodes']]

  for (let entry = stack.pop(); entry; entry = stack.pop()) {
    const [value, depth, role] = entry
    if (depth > DRAFT_BODY_MAX_DEPTH) return false

    if (role === 'nodes') {
      if (!Array.isArray(value)) return false
      const itemRole: Role = value === body ? 'block' : 'node'
      for (const item of value) stack.push([item, depth + 1, itemRole])
      continue
    }

    const isNode = role === 'block' || role === 'node'
    if (isNode) {
      if (!isRecord(value)) return false
      const leaf = role === 'node' && typeof value.text === 'string'
      const element = Array.isArray(value.children) && value.children.length > 0
      if (!leaf && !element) return false
    }

    if (!isContainer(value)) continue
    for (const [key, field] of Object.entries(value)) {
      if (!isContainer(field)) continue
      const childRole: Role = isNode && key === 'children' ? 'nodes' : 'other'
      stack.push([field, depth + 1, childRole])
    }
  }

  return true
}
