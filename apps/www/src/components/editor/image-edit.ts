import { NodeApi, type Path } from 'platejs'
import type { PlateEditor } from 'platejs/react'

import { isImageNode } from './image-ref'
import { insertImageUploads } from './insert-image'

/**
 * Removes an image node: an ordinary, saved edit, so undo brings it back, showing whatever its
 * upload is then. The article editor cancels an upload once no node shows it.
 */
export function removeImage(editor: PlateEditor, path: Path) {
  if (!isImageNode(NodeApi.get(editor, path))) return
  editor.tf.removeNodes({ at: path, voids: true })
}

/** Uploads `files` and inserts their nodes right after the image at `after`, in picker order */
export function insertImagesAfter(editor: PlateEditor, after: Path, files: File[]) {
  if (after.length === 0) return
  const parent = after.slice(0, -1)
  const next = (after[after.length - 1] ?? 0) + 1
  insertImageUploads(editor, files, { at: [...parent, next] })
}

export function moveImage(editor: PlateEditor, from: Path, to: Path) {
  if (from.length !== to.length || from.every((step, index) => step === to[index])) return
  editor.tf.moveNodes({ at: from, to, voids: true })
}
