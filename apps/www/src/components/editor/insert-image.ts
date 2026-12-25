import type { Path } from 'platejs'
import type { PlateEditor } from 'platejs/react'

import { IMAGE_ACCEPT } from '@/components/images/accept'

import { imageNodeOf } from './image-ref'
import { ImageSessionPlugin } from './plugins/image-session-kit'

const pending = new Set<HTMLInputElement>()

/** Opens the file picker for images; every chosen file reaches `onFiles`, which uploads it */
export function pickImageFiles(onFiles: (files: File[]) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = IMAGE_ACCEPT
  input.multiple = true
  pending.add(input)

  const release = () => pending.delete(input)
  input.addEventListener('cancel', release)
  input.addEventListener('change', () => {
    release()
    const files = input.files
    if (files && files.length > 0) onFiles([...files])
  })

  input.click()
}

/**
 * Uploads each file and inserts its image node, `{ type: 'img', uploadId }`, in order: at `at` and
 * after, or at the selection. Nothing when the draft cannot take an image. Returns the count.
 */
export function insertImageUploads(
  editor: PlateEditor,
  files: readonly File[],
  options: { at?: Path } = {},
): number {
  const { images, canAdd } = editor.getOption(ImageSessionPlugin, 'session')
  if (!images || !canAdd || files.length === 0) return 0

  const nodes = files.map((file) => imageNodeOf({ uploadId: images.add(file) }))
  const { at } = options
  if (at && at.length > 0) {
    const parent = at.slice(0, -1)
    const start = at[at.length - 1] ?? 0
    editor.tf.withoutNormalizing(() => {
      nodes.forEach((node, offset) => {
        editor.tf.insertNodes(node, { at: [...parent, start + offset], select: false })
      })
    })
  } else {
    editor.tf.insertNodes(nodes, { nextBlock: true, select: true })
  }
  return nodes.length
}

/** The toolbar's and the slash menu's Image: pick files, then upload them at the selection */
export function insertImageFiles(editor: PlateEditor) {
  if (!editor.getOption(ImageSessionPlugin, 'session').canAdd) return
  pickImageFiles((files) => {
    editor.tf.focus()
    insertImageUploads(editor, files)
  })
}
