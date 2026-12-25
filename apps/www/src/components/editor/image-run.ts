import { NodeApi, type Path, type TElement, type TNode } from 'platejs'
import type { PlateEditor } from 'platejs/react'

import { isImageNode } from './image-ref'

/** The image nodes that sit next to each other around one, drawn as one frame */
export interface ImageRun {
  nodes: TElement[]
  paths: Path[]
  /** Where the node asked about sits in the run; only the first draws the frame */
  index: number
  /**
   * The run's first image's place among all the body's image nodes, in document order, counted
   * from 1: the name a person reads it by, "Image 2", as the announcer says it.
   */
  place: number
}

/** How many walks of a value `imagePlacesOf` has made: one per value, however many images ask */
export const imagePlaceWalks = { count: 0 }

/** Each value's image places, built once: Plate makes a new `children` array on every change */
const placesByValue = new WeakMap<readonly unknown[], Map<unknown, number>>()

/**
 * Every image node of the value, by object, to its place among the body's image nodes in document
 * order, counted from 1 (as `placedUploadsIn` counts them for the announcer). Walked once per value.
 */
export function imagePlacesOf(children: readonly unknown[]): Map<unknown, number> {
  const known = placesByValue.get(children)
  if (known) return known
  imagePlaceWalks.count += 1
  const places = new Map<unknown, number>()
  const walk = (nodes: readonly unknown[]) => {
    for (const node of nodes) {
      if (isImageNode(node)) places.set(node, places.size + 1)
      if (typeof node === 'object' && node !== null && 'children' in node) {
        const inner = (node as { children: unknown }).children
        if (Array.isArray(inner)) walk(inner)
      }
    }
  }
  walk(children)
  placesByValue.set(children, places)
  return places
}

export function imageRunAt(editor: PlateEditor, element: TElement): ImageRun {
  const path = editor.api.findPath(element)
  if (!path) return { nodes: [element], paths: [], index: 0, place: 1 }
  const run = runAround(editor, element, path)
  const first = run.nodes[0]
  const place = first ? imagePlacesOf(editor.children).get(first) : undefined
  return { ...run, place: place ?? 1 }
}

function runAround(editor: PlateEditor, element: TElement, path: Path): Omit<ImageRun, 'place'> {
  const parent = NodeApi.parent(editor, path)
  if (!parent) return { nodes: [element], paths: [path], index: 0 }

  const index = path[path.length - 1] ?? 0
  const parentPath = path.slice(0, -1)
  let start = index
  while (start > 0 && isImageNode(parent.children[start - 1])) start -= 1
  let end = index
  while (end + 1 < parent.children.length && isImageNode(parent.children[end + 1])) end += 1

  const nodes: TElement[] = []
  const paths: Path[] = []
  for (let cursor = start; cursor <= end; cursor++) {
    const child = parent.children[cursor]
    if (!isImageNode(child)) continue
    nodes.push(child)
    paths.push([...parentPath, cursor])
  }

  if (nodes.length === 0) return { nodes: [element], paths: [path], index: 0 }
  return { nodes, paths, index: index - start }
}

export function isTrailingImage(editor: TNode, element: TElement, path: Path): boolean {
  if (!isImageNode(element) || path.length === 0) return false
  const index = path[path.length - 1] ?? 0
  if (index === 0) return false
  const parent = NodeApi.parent(editor, path)
  return isImageNode(parent?.children[index - 1])
}
