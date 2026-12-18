import { act, render, screen } from '@testing-library/react'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { DraftScope } from '@/compositions/editor/DraftScope'
import { TextEditorProvider, useSaveStatus } from '@/compositions/editor/TextEditorProvider'
import {
  OPEN_POST_LABEL,
  SIGN_IN_LABEL,
  STOP_REASON_COPY,
  TRY_AGAIN_LABEL,
} from '@/compositions/editor/draft-save-copy'
import { RETRY_MAX_MS, SAVE_DELAY_MS } from '@/compositions/editor/draft-save-queue'

import { bodyOf, createFakeSaving, settleTimers } from '../../../test/draft-saving'
import { createStoreProbe, draftCopy } from '../../../test/editor'
import { SaveAlert } from './SaveAlert'
import { DraftStatus } from './draft-status'
import { PublishHeader } from './publish/header'
import { useDraftPaths } from './use-draft-paths'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('./publish/request', () => ({ usePublishRequest: () => ({ requestPublish: vi.fn() }) }))

const ID = '01JF0000000000000000000000'

function PathsProbe() {
  const paths = useDraftPaths()
  return <output data-testid="paths">{paths.publish}</output>
}

function StatusProbe() {
  const status = useSaveStatus()
  return <output data-testid="status">{status ? status.phase : 'none'}</output>
}

/** One draft's header pieces under a store that saves through a fake transport. */
function renderHeader({
  draftId = null,
  copy,
  online = true,
}: {
  draftId?: string | null
  copy?: ReturnType<typeof draftCopy>
  online?: boolean
} = {}) {
  const fake = createFakeSaving({ online })
  const { StoreProbe, heldStore } = createStoreProbe()
  render(
    <TextEditorProvider>
      <StoreProbe />
      <DraftScope draftId={draftId} initial={copy} page>
        <DraftStatus />
        <SaveAlert />
        <PathsProbe />
        <StatusProbe />
      </DraftScope>
    </TextEditorProvider>,
  )
  const store = heldStore()
  store.enableSaving(fake.saving)
  const session = store.get(draftId)
  if (!session) throw new Error('expected the scope to open its session')
  return { ...fake, store, session }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the header status', () => {
  test('a stored draft says Saved; an edit says Saving… while its request is out, then Saved', async () => {
    const { session, calls, applied } = renderHeader({
      draftId: ID,
      copy: draftCopy({ title: 'Stored' }, 2),
    })
    expect(screen.getByText(/^Saved · /)).toBeTruthy()

    act(() => {
      session.updateDraft({ title: 'Edited' })
    })
    expect(screen.queryByText(/^Saved/)).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    expect(screen.getByText(/^Saving… · /)).toBeTruthy()

    const [call] = calls
    if (!call) throw new Error('expected a save')
    await act(() => call.answer(applied(call.request)))
    expect(screen.getByText(/^Saved · /)).toBeTruthy()
  })

  test('a new, empty draft says no status word', () => {
    renderHeader()
    expect(screen.getByText('0 words')).toBeTruthy()
  })

  test('a failed save says Could not save; below lg the alert offers Try again', async () => {
    const { session, calls } = renderHeader({ draftId: ID, copy: draftCopy({}, 2) })
    act(() => {
      session.updateDraft({ title: 'Edited' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    await act(() => calls[0]?.answer({ kind: 'retry' }) ?? settleTimers())

    expect(screen.getByText(/^Could not save · /)).toBeTruthy()
    const alert = screen.getByRole('alert')
    expect(alert.className).toContain('lg:hidden')
    act(() => {
      screen.getByRole('button', { name: TRY_AGAIN_LABEL }).click()
    })
    await act(() => settleTimers())
    expect(calls).toHaveLength(2)
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS))
  })
})

describe('the alert when saving stopped', () => {
  async function stopWith(reason: 'draft-published' | 'signed-out') {
    const view = renderHeader({ draftId: ID, copy: draftCopy({}, 2) })
    act(() => {
      view.session.updateDraft({ title: 'Edited' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    await act(() => view.calls[0]?.answer({ kind: 'refused', reason }) ?? settleTimers())
    return view
  }

  test('published: the message at every width, and a link to the post through its address', async () => {
    await stopWith('draft-published')
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(STOP_REASON_COPY['draft-published'].message)
    expect(alert.className).not.toContain('lg:hidden')
    const link = screen.getByRole('link', { name: OPEN_POST_LABEL })
    expect(link.getAttribute('href')).toBe(`/create/${ID}`)
    expect(screen.queryByRole('button', { name: TRY_AGAIN_LABEL })).toBeNull()
  })

  test('signed out: sign in in a new tab, then Try again sends again', async () => {
    const { calls } = await stopWith('signed-out')
    const signIn = screen.getByRole('link', { name: SIGN_IN_LABEL })
    expect(signIn.getAttribute('target')).toBe('_blank')
    expect(signIn.getAttribute('href')).toContain(encodeURIComponent(`/create/${ID}`))

    act(() => {
      screen.getByRole('button', { name: TRY_AGAIN_LABEL }).click()
    })
    await act(() => settleTimers())
    expect(calls).toHaveLength(2)
  })
})

test('a draft the page cannot open has no save status and no alert', () => {
  const { session } = renderHeader({
    draftId: ID,
    copy: draftCopy({ title: 'Stored' }, 2, 'unreadable'),
  })
  act(() => {
    session.updateDraft({ title: 'Edited' })
  })
  expect(screen.getByTestId('status').textContent).toBe('none')
  expect(screen.queryByText(/^Saved/)).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

test("the new draft's routes are its own address once its first save is answered", async () => {
  const { session, calls, applied } = renderHeader()
  expect(screen.getByTestId('paths').textContent).toBe('/create/publish')

  act(() => {
    session.setContent(bodyOf('First words'))
  })
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  const [call] = calls
  if (!call) throw new Error('expected the first save')
  await act(() => call.answer(applied(call.request)))

  expect(screen.getByTestId('paths').textContent).toBe(`/create/${call.request.id}/publish`)
})

test('the publish header shows the status without counts', () => {
  const fake = createFakeSaving()
  const { StoreProbe, heldStore } = createStoreProbe()
  render(
    <TextEditorProvider>
      <StoreProbe />
      <DraftScope draftId={ID} initial={draftCopy({ title: 'Stored' }, 2)} page>
        <PublishHeader />
      </DraftScope>
    </TextEditorProvider>,
  )
  heldStore().enableSaving(fake.saving)
  expect(screen.getByText('Draft saved')).toBeTruthy()
})
