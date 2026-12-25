import { NodeApi, type Path, type TElement, type TNode } from 'platejs'
import type { PlateEditor } from 'platejs/react'

import { isImageNode } from './image-ref'

/** The image nodes that sit next to each other around one, drawn as one frame */
export interface ImageRun {
  nodes: TElement[]
  paths: Path[]
  /** Where the node asked about sits in the run; only the first draws the frame */
  index: number
}

export function imageRunAt(editor: PlateEditor, element: TElement): ImageRun {
  const path = editor.api.findPath(element)
  if (!path) return { nodes: [element], paths: [], index: 0 }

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
