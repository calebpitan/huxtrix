import { StrictMode } from 'react'

import { render } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { createFakeSaving } from '../../../test/draft-saving'
import { createStoreProbe, draftCopy } from '../../../test/editor'
import { DraftScope } from './DraftScope'
import { TextEditorProvider } from './TextEditorProvider'
import { getTabHandover } from './draft-handover'

const ID = '01JF00000000000000000000HA'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  getTabHandover().clear()
  vi.useRealTimers()
})

function renderLayout() {
  const { StoreProbe, heldStore } = createStoreProbe()
  const view = render(
    <StrictMode>
      <TextEditorProvider>
        <StoreProbe />
        <DraftScope draftId={ID} initial={draftCopy({ title: 'Stored' }, 3)} page>
          <span />
        </DraftScope>
      </TextEditorProvider>
    </StrictMode>,
  )
  return { view, store: heldStore() }
}

test('under StrictMode, a layout coming back takes the handed-over session once, and nothing is orphaned', async () => {
  const fake = createFakeSaving({ online: false })
  // The first layout: an edit offline, then the author leaves (the layout's cleanup).
  const first = renderLayout()
  first.store.enableSaving(fake.saving)
  const session = first.store.get(ID)
  if (!session) throw new Error('expected the session')
  session.updateDraft({ title: 'Typed offline' })
  first.store.disableSaving(60_000)
  first.view.unmount()
  expect(getTabHandover().get(ID)?.session).toBe(session)

  // Back within the minute: StrictMode renders twice and runs the effects twice.
  const second = renderLayout()
  second.store.enableSaving(fake.saving)
  expect(second.store.get(ID)).toBe(session)
  // The committed scope claimed it: out of the handover, the old window cancelled.
  expect(getTabHandover().size).toBe(0)

  await vi.advanceTimersByTimeAsync(60_000)
  // Past the old window: the session is still the new store's and still saves.
  expect(session.saveQueue).not.toBeNull()
  expect(session.draftRef.current.title).toBe('Typed offline')
  await fake.goOnline()
  expect(fake.calls).toHaveLength(1)
  second.view.unmount()
})
