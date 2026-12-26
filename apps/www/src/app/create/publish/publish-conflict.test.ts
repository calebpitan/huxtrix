// After a publish conflict, the saved copy is shown in place only when nothing here is unsaved.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { DraftStore, initialDraft } from '@/compositions/editor/draft-store'

import { savedCopy } from '../../../../test/draft-conflict'
import { bodyOf, createFakeSaving } from '../../../../test/draft-saving'
import { showLatestAfterPublishConflict } from './publish-conflict'

const ID = '01JF0000000000000000000000'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

test('x2: with something unsaved, the saved copy is not read, and nothing is shown', async () => {
  const fake = createFakeSaving()
  const store = new DraftStore()
  store.enableSaving(fake.saving)
  const session = store.open(ID, {
    draft: { ...initialDraft, title: 'Mine', body: bodyOf('My text') },
    revision: 4,
    stored: { coverAssetId: null, media: [] },
    bodyIssue: null,
    images: null,
  })
  session.updateDraft({ title: 'Typed since' })
  expect(session.hasUnsavedChanges).toBe(true)

  const readDraft = vi.fn(() => Promise.resolve({ status: 'draft', draft: savedCopy(ID) }))
  const readImages = vi.fn(() => Promise.resolve(null))
  await expect(showLatestAfterPublishConflict(session, readDraft, readImages)).resolves.toBe(false)

  expect(readDraft).not.toHaveBeenCalled()
  expect(readImages).not.toHaveBeenCalled()
  expect(session.getSnapshot().draft.title).toBe('Typed since')
})
