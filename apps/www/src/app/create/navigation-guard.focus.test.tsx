import { act, fireEvent, render, screen } from '@testing-library/react'

import { useNavigationGuard } from 'next-navigation-guard'
import Link from 'next/link'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { LEAVE_DIALOG_COPY } from '@/compositions/editor/draft-save-copy'
import { SAVE_DELAY_MS } from '@/compositions/editor/draft-save-queue'

import { createFakeSaving } from '../../../test/draft-saving'
import { EditorTestProvider, createStoreProbe } from '../../../test/editor'
import { finishSheetTravel } from '../../../test/silk-sheet'
import { CreateNavigationGuard } from './navigation-guard'

const { StoreProbe, heldStore } = createStoreProbe()

const guardState = { active: false, accept: vi.fn(), reject: vi.fn() }
vi.mock('next-navigation-guard', () => ({ useNavigationGuard: vi.fn(() => guardState) }))

const breakpoint = vi.hoisted(() => ({ value: 'lg' }))
vi.mock('@/hooks/use-breakpoint', () => ({ useCurrentBreakpoint: () => breakpoint.value }))
vi.mock('@/hooks/use-mounted', () => ({ useMounted: () => true }))
// Silk's sheet never travels in jsdom: the stand-in keeps its focus rules (test/silk-sheet.tsx).
vi.mock('@silk-hq/components', () => import('../../../test/silk-sheet'))

const ID = '01JF0000000000000000000000'

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(useNavigationGuard).mockClear()
  guardState.active = false
  guardState.accept.mockReset()
  // As the package does: a rejected navigation ends the guard's prompt.
  guardState.reject.mockReset().mockImplementation(() => {
    guardState.active = false
  })
})

afterEach(() => {
  act(() => finishSheetTravel())
  vi.useRealTimers()
})

function Page() {
  return (
    <EditorTestProvider draftId={ID} draft={{ title: 'Stored' }}>
      <StoreProbe />
      <Link href="/elsewhere">Elsewhere</Link>
      <CreateNavigationGuard />
    </EditorTestProvider>
  )
}

/** A failed save, then the author follows a link out of /create: the prompt opens. */
async function promptFromLink() {
  const fake = createFakeSaving()
  const view = render(<Page />)
  const store = heldStore()
  store.enableSaving(fake.saving)
  store.get(ID)?.updateDraft({ title: 'Changed' })
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  await act(() => fake.calls[0]?.answer({ kind: 'retry' }) ?? Promise.resolve())

  const link = screen.getByRole('link', { name: 'Elsewhere' })
  link.focus()
  const enabled = vi.mocked(useNavigationGuard).mock.calls.at(-1)?.[0]?.enabled
  if (typeof enabled !== 'function') throw new Error('The guard decides per navigation')
  expect(enabled({ to: '/elsewhere', type: 'push' })).toBe(true)
  // In Chrome focus has left the link by the time the prompt draws (it was on <body> after Close).
  link.blur()

  guardState.active = true
  view.rerender(<Page />)
  const dialog = screen.getByRole('dialog', { name: LEAVE_DIALOG_COPY.title })
  return { link, dialog }
}

test.for(['lg', 'base'])(
  'at %s, Escape closes the leave prompt and gives focus back to the link followed',
  async (width) => {
    breakpoint.value = width
    const { link, dialog } = await promptFromLink()

    fireEvent.keyDown(dialog, { key: 'Escape' })
    act(() => finishSheetTravel())
    // Radix gives focus back on a timer of its own.
    await act(() => vi.advanceTimersByTimeAsync(0))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(guardState.reject).toHaveBeenCalled()
    expect(document.activeElement).toBe(link)
  },
)

test("at lg, the dialog's Close button does the same", async () => {
  breakpoint.value = 'lg'
  const { link } = await promptFromLink()

  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  await act(() => vi.advanceTimersByTimeAsync(0))

  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(link)
})
