import { KEYS, NodeApi, type Path, type TImageElement } from 'platejs'
import type { PlateEditor } from 'platejs/react'

import { createPreview, releasePreview } from '@/components/images/previews'

function imageUrl(editor: PlateEditor, path: Path) {
  const node = NodeApi.get(editor, path)
  if (!node || !('url' in node) || typeof node.url !== 'string') return null
  return node.url
}

export function removeImage(editor: PlateEditor, path: Path) {
  const url = imageUrl(editor, path)
  if (url === null) return
  editor.tf.removeNodes({ at: path, voids: true })
  releasePreview(url)
}

export function insertImagesAfter(editor: PlateEditor, after: Path, files: File[]) {
  const images = files.filter((file) => file.type.startsWith('image/'))
  if (images.length === 0 || after.length === 0) return

  const parent = after.slice(0, -1)
  const start = (after[after.length - 1] ?? 0) + 1

  editor.tf.withoutNormalizing(() => {
    images.forEach((file, offset) => {
      const node: TImageElement = {
        type: KEYS.img,
        url: createPreview(file).url,
        children: [{ text: '' }],
      }
      editor.tf.insertNodes(node, { at: [...parent, start + offset], select: false })
    })
  })
}

export function moveImage(editor: PlateEditor, from: Path, to: Path) {
  if (from.length !== to.length || from.every((step, index) => step === to[index])) return
  editor.tf.moveNodes({ at: from, to, voids: true })
}
