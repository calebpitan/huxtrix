'use client'

import { type ComponentProps, type ReactNode, useCallback, useRef, useState } from 'react'

import { CodePlugin } from '@platejs/basic-nodes/react'

import { type Descendant } from 'platejs'
import { ParagraphPlugin, Plate, createPlatePlugin, usePlateEditor } from 'platejs/react'

import { LinkKit } from '@/components/editor/plugins/link-kit'
import { CodeLeaf } from '@/components/ui/code-node'
import { ParagraphElement } from '@/components/ui/paragraph-node'
import { useDraftEditorId, useTextEditor } from '@/compositions/editor'

import { flattenPostFragment, postParagraphValue, serializePostBody } from './body'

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
  const { draft, setContent, state } = useTextEditor()
  // The value the editor starts with and its serialized form, read once from the draft on mount.
  const [initial] = useState(() => {
    const value = postParagraphValue(draft.body)
    return { value, baseline: serializePostBody(value) }
  })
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
      const next = serializePostBody(value)
      if (!editedRef.current) {
        if (next === initial.baseline) return
        editedRef.current = true
      }
      setContent(next)
    },
    [initial.baseline, setContent],
  )

  return (
    <Plate editor={editor} onChange={handleChange} readOnly={previewing}>
      {children}
    </Plate>
  )
}
