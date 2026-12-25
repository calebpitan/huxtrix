import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { isGeneratedSlugShape } from '@hux/content'

import { describe, expect, test } from 'vitest'

// An article's address is `/<username>/<slug>`, and a page of the app under `/<username>/` would
// be served in place of a post whose slug spelled its name. Every generated slug ends in a hyphen
// and 8 suffix characters (`@hux/content`'s slug.ts), so no static segment here may end that way.

const app = join(dirname(fileURLToPath(import.meta.url)), '..')

const folders = (path: string) =>
  readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory())

/** A route group, `(name)`: a folder that adds no segment to the address. */
const isGroup = (name: string) => name.startsWith('(') && name.endsWith(')')

/** The `[username]` folders, found through route groups from the app's root. */
function usernameFolders(path: string): string[] {
  return folders(path).flatMap((entry) => {
    const next = join(path, entry.name)
    if (entry.name === '[username]') return [next]
    return isGroup(entry.name) ? usernameFolders(next) : []
  })
}

/** The static segments right under a folder, through its route groups. */
function staticSegments(path: string): string[] {
  return folders(path).flatMap((entry) => {
    const name = entry.name
    if (isGroup(name)) return staticSegments(join(path, name))
    // Dynamic segments, parallel route slots and private folders are not static segments.
    if (name.startsWith('[') || name.startsWith('@') || name.startsWith('_')) return []
    return [name]
  })
}

describe('no page of the app under /<username>/ can be a generated slug', () => {
  const roots = usernameFolders(app)
  const segments = roots.flatMap(staticSegments)

  test('the walk finds the profile folder and its pages', () => {
    expect(roots).toHaveLength(1)
    expect(segments).toContain('edit')
  })

  test.each(segments)('%s is not in the generated slug shape', (segment) => {
    expect(isGeneratedSlugShape(segment)).toBe(false)
  })
})
