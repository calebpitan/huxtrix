'use client'

import { createContext, use, useCallback, useState } from 'react'

import {
  type DraftKey,
  useActiveSessionRef,
  useTextEditor,
} from '@/compositions/editor/TextEditorProvider'
import { resolveChosenSpace } from '@/compositions/editor/chosen-space'
import { useSpaces } from '@/compositions/editor/use-spaces'

import { ConfirmPostDialog } from '../confirm-post-dialog'

interface PublishRequestContextType {
  /** The drafts a publish was asked for and refused, so each shows its own errors. */
  attemptedKeys: ReadonlySet<DraftKey>
  requestPublish: () => void
}

const PublishRequestContext = createContext<PublishRequestContextType | null>(null)

/** For a reader inside a `DraftScope`: whether its draft was refused, and the request. */
export function usePublishRequest() {
  const context = use(PublishRequestContext)
  const { scopeKey } = useTextEditor()
  if (!context) {
    throw new Error('usePublishRequest must be used within a <PublishRequestProvider />')
  }
  return { attempted: context.attemptedKeys.has(scopeKey), requestPublish: context.requestPublish }
}

interface PublishRequestProviderProps {
  children: React.ReactNode
}

export function PublishRequestProvider({ children }: PublishRequestProviderProps) {
  const activeRef = useActiveSessionRef()
  // Also warms the space list for every route under /create.
  const { spaces, state } = useSpaces()
  const [attemptedKeys, setAttemptedKeys] = useState<ReadonlySet<DraftKey>>(() => new Set())
  const [confirmOpen, setConfirmOpen] = useState(false)

  const requestPublish = useCallback(() => {
    const session = activeRef.current
    if (!session) return
    const draft = session.draftRef.current
    if (draft.type !== 'article') return
    const space = resolveChosenSpace(draft.spaceId, spaces, state)
    if (draft.title.trim().length === 0 || space.kind !== 'chosen') {
      const { key } = session
      setAttemptedKeys((current) => (current.has(key) ? current : new Set(current).add(key)))
      return
    }
    setConfirmOpen(true)
  }, [activeRef, spaces, state])

  return (
    <PublishRequestContext value={{ attemptedKeys, requestPublish }}>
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
