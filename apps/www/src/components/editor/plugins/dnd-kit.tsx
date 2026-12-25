'use client'

import { DndPlugin } from '@platejs/dnd'

import { DndProvider } from 'react-dnd'
import { HTML5Backend } from 'react-dnd-html5-backend'

import { insertImageUploads } from '@/components/editor/insert-image'
import { BlockDraggable } from '@/components/ui/block-draggable'

export const DndKit = [
  DndPlugin.configure({
    options: {
      enableScroller: true,
      // Files dropped on a block upload there, as picked files do. (This called Plate's
      // placeholder transform, from a plugin the editor never mounted: every drop threw.)
      onDropFiles: ({ dragItem, editor, target }) => {
        insertImageUploads(editor, [...dragItem.files], { at: target })
      },
    },
    render: {
      aboveNodes: BlockDraggable,
      aboveSlate: ({ children }) => <DndProvider backend={HTML5Backend}>{children}</DndProvider>,
    },
  }),
]
