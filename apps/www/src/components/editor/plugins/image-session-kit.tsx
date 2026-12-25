'use client'

import type { Descendant } from 'platejs'
import { createPlatePlugin } from 'platejs/react'

import { type ImageSession } from '@/components/images/image-session'

import { PASTE_NOTES, keepableFragment, transferWithoutHtmlImages } from '../image-paste'
import { insertImageUploads } from '../insert-image'

const NO_SESSION: ImageSession = { images: null, canAdd: false }

/**
 * The draft session's images, for the editor's own transforms (insert, drop, paste), which run
 * outside React. The article editor keeps `session` current; `note` is the line a paste or drop
 * that lost images leaves for the author.
 */
export const ImageSessionPlugin = createPlatePlugin({
  key: 'imageSession',
  options: { session: NO_SESSION, note: null as string | null },
}).overrideEditor(({ editor, getOption, setOption, tf: { insertData, insertFragment } }) => ({
  transforms: {
    insertData(data) {
      const fragment = data.types.includes('application/x-slate-fragment')
      const files = [...data.files]
      if (!fragment && files.length > 0) {
        // Pasted files upload, as a picked file does; a draft that cannot take one ignores them.
        insertImageUploads(editor, files)
        return
      }
      const { data: withoutImages, removed } = transferWithoutHtmlImages(data)
      if (removed) setOption('note', PASTE_NOTES.linked)
      insertData(withoutImages)
    },
    insertFragment(fragment, options) {
      const { images } = getOption('session')
      const kept = keepableFragment(fragment as Descendant[], images)
      if (kept.dropped > 0) setOption('note', PASTE_NOTES.foreign(kept.dropped))
      insertFragment(kept.fragment as typeof fragment, options)
    },
  },
}))
