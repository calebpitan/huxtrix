'use client'

import { type ComponentProps, type ReactNode, useCallback, useRef } from 'react'

import { CodePlugin } from '@platejs/basic-nodes/react'

import { type Descendant } from 'platejs'
import { ParagraphPlugin, Plate, createPlatePlugin, usePlateEditor } from 'platejs/react'

import { LinkKit } from '@/components/editor/plugins/link-kit'
import { CodeLeaf } from '@/components/ui/code-node'
import { ParagraphElement } from '@/components/ui/paragraph-node'
import { useTextEditor } from '@/compositions/editor'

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
  const { draft, setContent, state } = useTextEditor()
  const initialValueRef = useRef(postParagraphValue(draft.body))
  const baselineRef = useRef(serializePostBody(initialValueRef.current))
  const editedRef = useRef(false)
  const previewing = state.mode === 'preview'

  const editor = usePlateEditor({
    value: initialValueRef.current,
    plugins: PostComposerKit,
  })

  const handleChange = useCallback<NonNullable<ComponentProps<typeof Plate>['onChange']>>(
    ({ value }) => {
      const next = serializePostBody(value)
      if (!editedRef.current) {
        if (next === baselineRef.current) return
        editedRef.current = true
      }
      setContent(next)
    },
    [setContent],
  )

  return (
    <Plate editor={editor} onChange={handleChange} readOnly={previewing}>
      {children}
    </Plate>
  )
}
