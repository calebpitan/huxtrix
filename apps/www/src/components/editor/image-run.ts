import { KEYS, NodeApi, type Path, type TElement, type TImageElement, type TNode } from 'platejs'
import type { PlateEditor } from 'platejs/react'

export interface ImageRun {
  urls: string[]
  paths: Path[]
  index: number
}

function isImageElement(node: unknown): node is TImageElement {
  return (
    typeof node === 'object' &&
    node !== null &&
    'type' in node &&
    node.type === KEYS.img &&
    'url' in node &&
    typeof node.url === 'string'
  )
}

export function imageRunAt(editor: PlateEditor, element: TElement): ImageRun {
  const ownUrl = isImageElement(element) ? element.url : ''
  const path = editor.api.findPath(element)
  if (!path) return { urls: [ownUrl], paths: [], index: 0 }

  const parent = NodeApi.parent(editor, path)
  if (!parent) return { urls: [ownUrl], paths: [path], index: 0 }

  const index = path[path.length - 1] ?? 0
  const parentPath = path.slice(0, -1)
  let start = index
  while (start > 0 && isImageElement(parent.children[start - 1])) start -= 1
  let end = index
  while (end + 1 < parent.children.length && isImageElement(parent.children[end + 1])) end += 1

  const urls: string[] = []
  const paths: Path[] = []
  for (let cursor = start; cursor <= end; cursor++) {
    const child = parent.children[cursor]
    if (!isImageElement(child)) continue
    urls.push(child.url)
    paths.push([...parentPath, cursor])
  }

  if (urls.length === 0) return { urls: [ownUrl], paths: [path], index: 0 }
  return { urls, paths, index: index - start }
}

export function isTrailingImage(editor: TNode, element: TElement, path: Path): boolean {
  if (!isImageElement(element) || path.length === 0) return false
  const index = path[path.length - 1] ?? 0
  if (index === 0) return false
  const parent = NodeApi.parent(editor, path)
  return isImageElement(parent?.children[index - 1])
}
