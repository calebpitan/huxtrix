// The Post confirmation hands its close's focus return to its caller: publish keeps focus on a
// problem an outcome focused while the dialog was closing.
import { useState } from 'react'

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { ConfirmPostDialog } from './confirm-post-dialog'

// The float form: the swipe form's close never runs in jsdom (Silk starts no travel here);
// app-dialog honours a prevented `onCloseAutoFocus` in both forms.
vi.mock('@/hooks/use-breakpoint', () => ({ useCurrentBreakpoint: () => 'lg' }))
vi.mock('@/hooks/use-mounted', () => ({ useMounted: () => true }))

test('a caller that prevents the close’s focus return keeps focus where it put it', async () => {
  const keep = vi.fn((event: Event) => {
    screen.getByRole('button', { name: 'Replace' }).focus()
    event.preventDefault()
  })
  function Opener() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Open it
        </button>
        <button type="button">Replace</button>
        <ConfirmPostDialog
          open={open}
          onOpenChange={setOpen}
          onConfirm={() => undefined}
          onCloseAutoFocus={keep}
        />
      </>
    )
  }
  render(<Opener />)
  const opener = screen.getByRole('button', { name: 'Open it' })
  opener.focus()
  fireEvent.click(opener)
  const dialog = await screen.findByRole('dialog', { name: 'Post this?' })

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(keep).toHaveBeenCalledTimes(1)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Replace' }))
})
