import type { ReactNode } from 'react'

import type { DraftListItem } from '@/compositions/drafts/draft-list'
import { TextEditorProvider } from '@/compositions/editor/TextEditorProvider'
import type { DraftSession, DraftStore } from '@/compositions/editor/draft-store'

import { createFakeSaving } from './draft-saving'
import { createStoreProbe, draftCopy } from './editor'
import type { TestTRPC } from './trpc'

/**
 * The create layout's draft store, real, saving through the fake transport of #71's tests, under
 * the tRPC test client: what the draft lists' joins (`draft-joins.ts`) run against in a test.
 * Render with `wrapper`, then call `start()` once to get the store with saving on.
 */
export function createDraftsStore(trpc: TestTRPC) {
  const { StoreProbe, heldStore } = createStoreProbe()
  const fake = createFakeSaving()
  const TRPCWrapper = trpc.wrapper

  function wrapper({ children }: { children: ReactNode }) {
    return (
      <TRPCWrapper>
        <TextEditorProvider>
          <StoreProbe />
          {children}
        </TextEditorProvider>
      </TRPCWrapper>
    )
  }

  let started: DraftStore | undefined
  const held: DraftSession[] = []
  const start = (): DraftStore => {
    if (started) return started
    started = heldStore()
    started.enableSaving(fake.saving)
    return started
  }

  /**
   * A session of `draft` held by the store, as one the author opened earlier in the layout, at
   * `revision`. With `saving`, a change of it is on the wire, unanswered: `fake.calls` has it.
   */
  const hold = (draft: DraftListItem, { saving = false, revision = 1 } = {}): DraftSession => {
    const session = start().open(
      draft.id,
      draftCopy({ title: draft.title, type: draft.type }, revision),
    )
    held.push(session)
    if (saving) {
      session.updateDraft({ title: `${draft.title}, changed` })
      void session.flush()
    }
    return session
  }

  /**
   * Drops every queue the test left, so no retry outlives it. Not `disableSaving`: that hands
   * unsaved sessions to the tab's handover, where the next test's store would take them over.
   */
  const stop = () => {
    for (const session of held) session.disposeQueue()
  }

  return { wrapper, fake, start, hold, stop }
}
