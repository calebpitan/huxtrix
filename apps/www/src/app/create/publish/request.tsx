'use client'

import { createContext, use, useCallback, useState } from 'react'

import { useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { resolveChosenSpace } from '@/compositions/editor/chosen-space'
import { useSpaces } from '@/compositions/editor/use-spaces'

import { ConfirmPostDialog } from '../confirm-post-dialog'

interface PublishRequestContextType {
  attempted: boolean
  requestPublish: () => void
}

const PublishRequestContext = createContext<PublishRequestContextType | null>(null)

export function usePublishRequest() {
  const context = use(PublishRequestContext)
  if (!context) {
    throw new Error('usePublishRequest must be used within a <PublishRequestProvider />')
  }
  return context
}

interface PublishRequestProviderProps {
  children: React.ReactNode
}

export function PublishRequestProvider({ children }: PublishRequestProviderProps) {
  const editor = useTextEditor()
  // Also warms the space list for every route under /create.
  const { spaces, state } = useSpaces()
  const [attempted, setAttempted] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const requestPublish = useCallback(() => {
    const draft = editor.draftRef.current
    if (draft.type !== 'article') return
    const space = resolveChosenSpace(draft.spaceId, spaces, state)
    if (draft.title.trim().length === 0 || space.kind !== 'chosen') {
      setAttempted(true)
      return
    }
    setConfirmOpen(true)
  }, [editor.draftRef, spaces, state])

  return (
    <PublishRequestContext value={{ attempted, requestPublish }}>
      {children}
      <ConfirmPostDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Publish this?"
        confirmLabel="Publish"
      />
    </PublishRequestContext>
  )
}
