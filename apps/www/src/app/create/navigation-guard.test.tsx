import { act, fireEvent, render, screen } from '@testing-library/react'

import { useNavigationGuard } from 'next-navigation-guard'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import {
  LEAVE_DIALOG_COPY,
  LEAVE_ON_DEVICE_DIALOG_COPY,
} from '@/compositions/editor/draft-save-copy'
import { SAVE_DELAY_MS } from '@/compositions/editor/draft-save-queue'
import { initialDraft } from '@/compositions/editor/draft-store'

import { bodyOf, createFakeSaving } from '../../../test/draft-saving'
import { EditorTestProvider, createStoreProbe } from '../../../test/editor'
import { CreateNavigationGuard } from './navigation-guard'

const { StoreProbe, heldStore } = createStoreProbe()

const guardState = { active: false, accept: vi.fn(), reject: vi.fn() }

// The package decides when to call `enabled`; the test reads the guard's answer from it directly.
vi.mock('next-navigation-guard', () => ({
  useNavigationGuard: vi.fn(() => guardState),
}))

const ID = '01JF0000000000000000000000'
const OTHER = '01JF0000000000000000000001'

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(useNavigationGuard).mockClear()
  guardState.active = false
  guardState.accept.mockReset()
  guardState.reject.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

type GuardOptions = NonNullable<Parameters<typeof useNavigationGuard>[0]>
type NavigationType = Parameters<Extract<GuardOptions['enabled'], CallableFunction>>[0]['type']
type Asks = (to: string, type?: NavigationType) => boolean

/** Renders the guard over a saving store with the page's draft, and returns it and its decision. */
function renderGuard() {
  const fake = createFakeSaving({ keepaliveMaxBytes: 65_536 })
  const view = render(
    <EditorTestProvider draftId={ID} draft={{ title: 'Stored' }}>
      <StoreProbe />
      <CreateNavigationGuard />
    </EditorTestProvider>,
  )
  const held = heldStore()
  held.enableSaving(fake.saving)
  const asks: Asks = (to, type = 'push') => {
    const enabled = vi.mocked(useNavigationGuard).mock.calls.at(-1)?.[0]?.enabled
    if (typeof enabled !== 'function') throw new Error('The guard decides per navigation')
    return enabled({ to, type })
  }
  return { ...fake, store: held, asks, view }
}

/** Sends the page draft's change and answers it with no answer: the save failed. */
async function failASave(context: ReturnType<typeof renderGuard>) {
  context.store.get(ID)?.updateDraft({ title: 'Changed' })
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
  await context.calls[0]?.answer({ kind: 'retry' })
}

test('nothing unsaved: it never asks', () => {
  const { asks } = renderGuard()
  expect(asks('/')).toBe(false)
  expect(asks('/', 'beforeunload')).toBe(false)
})

test('unsaved but sendable: it lets the author go, inside /create or out', () => {
  const { asks, store: held } = renderGuard()
  held.get(ID)?.updateDraft({ title: 'Changed' })

  expect(asks('/')).toBe(false)
  expect(asks('/create/publish')).toBe(false)
  expect(asks('/', 'beforeunload')).toBe(false)
})

test('a failed save, to a destination outside /create: it asks', async () => {
  const context = renderGuard()
  await failASave(context)

  expect(context.asks('/')).toBe(true)
  expect(context.asks('/ada', 'popstate')).toBe(true)
  expect(context.asks('https://example.test/elsewhere', 'replace')).toBe(true)
  // A path that only starts with the same letters is outside.
  expect(context.asks('/created')).toBe(true)
  // Closing the tab: the browser's own prompt.
  expect(context.asks('/', 'beforeunload')).toBe(true)
})

test('a failed save, to a destination inside /create: it does not ask', async () => {
  const context = renderGuard()
  await failASave(context)

  expect(context.asks('/create')).toBe(false)
  expect(context.asks(`/create/${ID}/publish?step=1#top`)).toBe(false)
})

test('the prompt covers every draft, not only the page’s', async () => {
  const context = renderGuard()
  context.store.open(OTHER).updateDraft({ title: 'Another draft' })
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
  await context.calls[0]?.answer({ kind: 'refused', reason: 'draft-space-not-found' })

  expect(context.asks('/')).toBe(true)
})

test('closing the tab with two drafts over the shared keepalive budget: the browser asks', () => {
  const context = renderGuard()
  context.store.get(ID)?.setContent(bodyOf('x'.repeat(40_000)))
  context.store.open(OTHER).setContent(bodyOf('y'.repeat(40_000)))

  expect(context.asks('/', 'beforeunload')).toBe(true)
  expect(context.asks('/')).toBe(false)
})

test('the dialog: Try again saves every draft, then lets the author go', async () => {
  const context = renderGuard()
  await failASave(context)
  context.store.open(OTHER).updateDraft({ title: 'Another draft' })
  guardState.active = true
  context.view.rerender(
    <EditorTestProvider draftId={ID} draft={{ title: 'Stored' }}>
      <StoreProbe />
      <CreateNavigationGuard />
    </EditorTestProvider>,
  )
  expect(screen.getByText(LEAVE_DIALOG_COPY.description)).toBeDefined()

  fireEvent.click(screen.getByRole('button', { name: LEAVE_DIALOG_COPY.tryAgain }))
  await act(() => vi.advanceTimersByTimeAsync(0))
  const sent = context.calls.slice(1)
  expect(sent.map((call) => call.request.id).sort()).toEqual([ID, OTHER])
  expect(guardState.accept).not.toHaveBeenCalled()

  for (const call of sent) await act(() => call.answer(context.applied(call.request)))
  expect(guardState.accept).toHaveBeenCalledOnce()
})

test('the dialog: when Try again fails it says so and stays; Leave anyway lets go', async () => {
  const context = renderGuard()
  await failASave(context)
  guardState.active = true
  context.view.rerender(
    <EditorTestProvider draftId={ID} draft={{ title: 'Stored' }}>
      <StoreProbe />
      <CreateNavigationGuard />
    </EditorTestProvider>,
  )

  fireEvent.click(screen.getByRole('button', { name: LEAVE_DIALOG_COPY.tryAgain }))
  await act(() => vi.advanceTimersByTimeAsync(0))
  await act(() => context.calls[1]?.answer({ kind: 'retry' }) ?? Promise.resolve())

  expect(screen.getByRole('alert').textContent).toBe(LEAVE_DIALOG_COPY.stillFailing)
  expect(guardState.accept).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: LEAVE_DIALOG_COPY.leave }))
  expect(guardState.accept).toHaveBeenCalledOnce()
})

/** Opens the prompt, as the package does once the guard has asked. */
function present(context: ReturnType<typeof renderGuard>) {
  guardState.active = true
  context.view.rerender(
    <EditorTestProvider draftId={ID} draft={{ title: 'Stored' }}>
      <StoreProbe />
      <CreateNavigationGuard />
    </EditorTestProvider>,
  )
  return screen.getByRole('dialog')
}

test('the dialog, every draft at risk copied on this device (#73): it says so, and Leave lets go', async () => {
  const context = renderGuard()
  await failASave(context)
  act(() => {
    context.store.get(ID)?.setOnDevice(true)
  })
  expect(context.asks('/')).toBe(true)

  const dialog = present(context)
  expect(screen.getByRole('dialog', { name: LEAVE_ON_DEVICE_DIALOG_COPY.title })).toBe(dialog)
  expect(LEAVE_ON_DEVICE_DIALOG_COPY.title).toBe('Saved on this device only')
  expect(dialog.textContent).toContain(LEAVE_ON_DEVICE_DIALOG_COPY.description)
  expect(dialog.textContent).not.toContain(LEAVE_DIALOG_COPY.description)
  expect(screen.getByRole('button', { name: LEAVE_ON_DEVICE_DIALOG_COPY.tryAgain })).toBeDefined()
  expect(screen.queryByRole('button', { name: LEAVE_DIALOG_COPY.leave })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: LEAVE_ON_DEVICE_DIALOG_COPY.leave }))
  expect(guardState.accept).toHaveBeenCalledOnce()
})

test('the dialog, the draft at risk not copied: the words it had', async () => {
  const context = renderGuard()
  await failASave(context)
  const dialog = present(context)
  expect(screen.getByRole('dialog', { name: LEAVE_DIALOG_COPY.title })).toBe(dialog)
  expect(dialog.textContent).toContain(LEAVE_DIALOG_COPY.description)
  expect(screen.getByRole('button', { name: LEAVE_DIALOG_COPY.leave })).toBeDefined()
})

test('the dialog, two drafts at risk and only one copied: the words it had', async () => {
  const context = renderGuard()
  await failASave(context)
  context.store.open(OTHER).updateDraft({ title: 'Another draft' })
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
  const other = context.calls.find((call) => call.request.id === OTHER)
  if (!other) throw new Error('expected the other draft’s save')
  await other.answer({ kind: 'refused', reason: 'draft-space-not-found' })
  expect(context.store.get(OTHER)?.leaveRisk('navigate')).toBe(true)
  act(() => {
    context.store.get(ID)?.setOnDevice(true)
  })

  const dialog = present(context)
  expect(screen.getByRole('dialog', { name: LEAVE_DIALOG_COPY.title })).toBe(dialog)
  expect(dialog.textContent).toContain(LEAVE_DIALOG_COPY.description)
})

test('the dialog, one draft saved and clean and another failing with its copy written: "Saved on this device only"', async () => {
  const context = renderGuard()
  // The other draft is saved and holds nothing unsaved: it is not at risk, and has no copy.
  const other = context.store.open(OTHER, {
    revision: 2,
    read: () => ({
      draft: { ...initialDraft, title: 'Saved and clean', body: bodyOf('Saved') },
      revision: 2,
      stored: { coverAssetId: null, media: [] },
      bodyIssue: null,
      images: null,
    }),
  })
  expect(other.leaveRisk('navigate')).toBe(false)
  expect(other.getSnapshot().onDevice).toBe(false)
  await failASave(context)
  act(() => {
    context.store.get(ID)?.setOnDevice(true)
  })

  const dialog = present(context)
  expect(screen.getByRole('dialog', { name: LEAVE_ON_DEVICE_DIALOG_COPY.title })).toBe(dialog)
})

test('nothing at risk: the store does not answer that every draft at risk is copied', () => {
  const context = renderGuard()
  // A session copied on this device but not at risk (its save is on its way) does not make the
  // answer true: "Saved on this device only" speaks of a draft whose save could not get through.
  act(() => {
    context.store.get(ID)?.setOnDevice(true)
  })
  expect(context.store.saveLeaveRisk('navigate')).toBe(false)
  expect(context.store.leaveRiskOnDevice()).toBe(false)
})
