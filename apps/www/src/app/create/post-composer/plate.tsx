'use client'

import { type ComponentProps, type ReactNode, useCallback, useRef, useState } from 'react'

import { CodePlugin } from '@platejs/basic-nodes/react'

import { type Descendant } from 'platejs'
import { ParagraphPlugin, Plate, createPlatePlugin, usePlateEditor } from 'platejs/react'

import { LinkKit } from '@/components/editor/plugins/link-kit'
import { CodeLeaf } from '@/components/ui/code-node'
import { ParagraphElement } from '@/components/ui/paragraph-node'
import { useDraftEditorId, useTextEditor } from '@/compositions/editor/TextEditorProvider'

import {
  flattenPostFragment,
  postParagraphValue,
  serializePostBody,
  shownParagraphIndex,
} from './body'

const singleParagraphPlugin = createPlatePlugin({
  key: 'singleParagraph',
}).overrideEditor(({ tf: { insertFragment, insertText } }) => ({
  transforms: {
    insertBreak() {
      insertText('\n')
    },
    insertSoftBreak() {
      insertText('\n')
    },
    insertFragment(fragment) {
      insertFragment(flattenPostFragment(fragment as Descendant[]) as typeof fragment)
    },
  },
}))

const PostComposerKit = [
  ParagraphPlugin.withComponent(ParagraphElement),
  CodePlugin.configure({
    node: { component: CodeLeaf },
    shortcuts: { toggle: { keys: 'mod+e' } },
  }),
  ...LinkKit,
  singleParagraphPlugin,
]

interface PostComposerPlateProps {
  children: ReactNode
}

export function PostComposerPlate({ children }: PostComposerPlateProps) {
  const { draft, draftRef, setContent, state } = useTextEditor()
  // The value the editor starts with, the body node it edits, and the body it was read from, read
  // once from the draft on mount.
  const [initial] = useState(() => {
    const value = postParagraphValue(draft.body)
    const index = shownParagraphIndex(draft.body)
    return { value, index, baseline: serializePostBody(value, draft.body, index) }
  })
  // A body without a paragraph gets one first: from then on the composer edits node 0.
  const indexRef = useRef(initial.index)
  const editedRef = useRef(false)
  const previewing = state.mode === 'preview'

  const editorId = useDraftEditorId('post')
  const editor = usePlateEditor({
    id: editorId,
    value: initial.value,
    plugins: PostComposerKit,
  })

  const handleChange = useCallback<NonNullable<ComponentProps<typeof Plate>['onChange']>>(
    ({ value }) => {
      const next = serializePostBody(value, draftRef.current.body, indexRef.current)
      if (!editedRef.current) {
        if (next === initial.baseline) return
        editedRef.current = true
      }
      if (indexRef.current === -1) indexRef.current = 0
      setContent(next)
    },
    [draftRef, initial.baseline, setContent],
  )

  return (
    <Plate editor={editor} onChange={handleChange} readOnly={previewing}>
      {children}
    </Plate>
  )
}
