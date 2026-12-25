'use client'

import { useEffect } from 'react'

import { useEditorRef } from 'platejs/react'

import { Editor, EditorContainer } from '@/components/ui/editor'
import { useTextEditor } from '@/compositions/editor'

import { PublishFieldProblems } from '../publish/PublishFieldProblems'
import { usePublishField } from '../publish/request'
import { FOCUS_COMPOSER_END } from './focus-end'

export function PostComposerField() {
  const { state } = useTextEditor()
  const previewing = state.mode === 'preview'
  const editor = useEditorRef()
  const { invalid, describedBy } = usePublishField('body', () => editor.tf.focus({ edge: 'end' }))

  // The page asks for the caret after the text (`focusComposerEnd`).
  useEffect(() => {
    const handleFocusEnd = (event: Event) => {
      event.preventDefault()
      editor.tf.focus({ edge: 'end' })
    }
    window.addEventListener(FOCUS_COMPOSER_END, handleFocusEnd)
    return () => {
      window.removeEventListener(FOCUS_COMPOSER_END, handleFocusEnd)
    }
  }, [editor])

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
