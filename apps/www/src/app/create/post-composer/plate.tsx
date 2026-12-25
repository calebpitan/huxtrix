'use client'

import { type ComponentProps, type ReactNode, useCallback, useRef, useState } from 'react'

import { CodePlugin } from '@platejs/basic-nodes/react'

import { type Descendant } from 'platejs'
import { ParagraphPlugin, Plate, createPlatePlugin, usePlateEditor } from 'platejs/react'

import { LinkKit } from '@/components/editor/plugins/link-kit'
import { CodeLeaf } from '@/components/ui/code-node'
import { ParagraphElement } from '@/components/ui/paragraph-node'
import { useDraftEditorId, useTextEditor } from '@/compositions/editor'
import { useDraftReadOnly } from '@/compositions/editor/TextEditorProvider'

import { flattenPostFragment, postBodyNodes, postParagraphValue, shownParagraphIndex } from './body'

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

export const PostComposerKit = [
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
  // The value the editor starts with and the body node it edits, read once from the draft on mount.
  const [initial] = useState(() => ({
    value: postParagraphValue(draft.body),
    index: shownParagraphIndex(draft.body),
  }))
  // A body without a paragraph gets one first: from then on the composer edits node 0.
  const indexRef = useRef(initial.index)
  const previewing = state.mode === 'preview'
  // Published or deleted elsewhere: nothing typed here could be saved.
  const readOnly = useDraftReadOnly()

  const editorId = useDraftEditorId('post')
  const editor = usePlateEditor({
    id: editorId,
    value: initial.value,
    plugins: PostComposerKit,
  })

  // A change of the text only (a cursor move calls nothing): the body with the paragraph's nodes
  // in place, every other node kept, by reference.
  const handleValueChange = useCallback<NonNullable<ComponentProps<typeof Plate>['onValueChange']>>(
    ({ value }) => {
      const next = postBodyNodes(value, draftRef.current.body, indexRef.current)
      if (indexRef.current === -1) indexRef.current = 0
      setContent(next)
    },
    [draftRef, setContent],
  )

  return (
    <Plate editor={editor} onValueChange={handleValueChange} readOnly={previewing || readOnly}>
      {children}
    </Plate>
  )
}
