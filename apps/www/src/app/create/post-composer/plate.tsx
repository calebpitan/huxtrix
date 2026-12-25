'use client'

import { type ComponentProps, type ReactNode, useCallback, useEffect, useState } from 'react'

import { CodePlugin } from '@platejs/basic-nodes/react'

import { type Descendant } from 'platejs'
import { ParagraphPlugin, Plate, createPlatePlugin, usePlateEditor } from 'platejs/react'

import { LinkKit } from '@/components/editor/plugins/link-kit'
import { CodeLeaf } from '@/components/ui/code-node'
import { ParagraphElement } from '@/components/ui/paragraph-node'
import { useDraftEditorId, useTextEditor } from '@/compositions/editor'
import { useDraftReadOnly, usePublishLocks } from '@/compositions/editor/TextEditorProvider'

import { flattenPostFragment, postBodyNodes, postParagraphValue } from './body'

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
  const { draft, setContent, state, session } = useTextEditor()
  const locks = usePublishLocks()
  // The value the editor starts with, read once from the draft on mount.
  const [initial] = useState(() => postParagraphValue(draft.body))
  const previewing = state.mode === 'preview'
  // Published or deleted elsewhere: nothing typed here could be saved.
  const readOnly = useDraftReadOnly()

  const editorId = useDraftEditorId('post')
  const editor = usePlateEditor({
    id: editorId,
    value: initial,
    plugins: PostComposerKit,
  })

  // Publish saves what the composer shows: a body it has not written yet (an article switched to
  // Post, not typed in) is still the article's.
  useEffect(
    () => locks.registerComposer(session, () => postBodyNodes(editor.children)),
    [editor, locks, session],
  )

  // A change of the text only (a cursor move calls nothing): the paragraph's nodes, by reference.
  const handleValueChange = useCallback<NonNullable<ComponentProps<typeof Plate>['onValueChange']>>(
    ({ value }) => {
      setContent(postBodyNodes(value))
    },
    [setContent],
  )

  return (
    <Plate editor={editor} onValueChange={handleValueChange} readOnly={previewing || readOnly}>
      {children}
    </Plate>
  )
}
