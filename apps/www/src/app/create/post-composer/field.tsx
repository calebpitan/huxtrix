'use client'

import { useEditorRef } from 'platejs/react'

import { Editor, EditorContainer } from '@/components/ui/editor'
import { useTextEditor } from '@/compositions/editor'
import { useEditorFocusRequests } from '@/compositions/editor/editor-focus'

import { PublishFieldProblems } from '../publish/PublishFieldProblems'
import { usePublishField } from '../publish/request'

export function PostComposerField() {
  const { state } = useTextEditor()
  const previewing = state.mode === 'preview'
  const editor = useEditorRef()
  // The end of the text: `edge: 'end'` is the end of the selection, and a fresh editor has none.
  const { invalid, describedBy } = usePublishField('body', () =>
    editor.tf.focus({ edge: 'endEditor' }),
  )
  // The page focuses the composer after a conflict's choice (`requestEditorFocus`).
  useEditorFocusRequests(editor)

  return (
    <EditorContainer className="h-auto">
      <Editor
        variant="none"
        spellCheck={false}
        placeholder={previewing ? undefined : 'Write a post'}
        className="min-h-16 px-0 py-1 text-base leading-relaxed"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
      <PublishFieldProblems field="body" className="mt-1" />
    </EditorContainer>
  )
}
