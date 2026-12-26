import { useState } from 'react'

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import * as AppDialog from './app-dialog'

// The real sheet, with `silk-dom` in place before Silk loads: Silk reads the reduced motion it
// reports once, as its module loads, and then never starts a travel.
vi.mock('@silk-hq/components', async (importOriginal) => {
  await import('../../../test/silk-dom')
  return importOriginal()
})
vi.mock('@/hooks/use-breakpoint', () => ({ useCurrentBreakpoint: () => 'base' }))
vi.mock('@/hooks/use-mounted', () => ({ useMounted: () => true }))

const describedBy = (dialog: HTMLElement) =>
  document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent

// Silk's own sheet, in each form a caller draws it: the Post confirmation and the navigation guard
// give a title and a description as text, the profile setup a title alone.
test.for([
  ['a title and a description given as text', 'Unsaved changes will be lost', 'Pick one.'],
  ['a title alone, as the profile setup gives', 'Setup Your Profile', undefined],
] as const)('the sheet with %s is a modal dialog named by it', async ([, title, description]) => {
  render(
    <AppDialog.Root
      type="swipe"
      open
      onOpenChange={vi.fn()}
      title={title}
      description={description}
    >
      <button type="button">Go</button>
    </AppDialog.Root>,
  )

  const dialog = await screen.findByRole('dialog', { name: title })
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  if (description) expect(describedBy(dialog)).toBe(description)
})

test('a title and a description given as elements name and describe the sheet too', async () => {
  render(
    <AppDialog.Root
      type="swipe"
      open
      onOpenChange={vi.fn()}
      title={<AppDialog.Title type="swipe">Made here</AppDialog.Title>}
      description={<AppDialog.Description type="swipe">And said here.</AppDialog.Description>}
    >
      <button type="button">Go</button>
    </AppDialog.Root>,
  )

  expect(describedBy(await screen.findByRole('dialog', { name: 'Made here' }))).toBe(
    'And said here.',
  )
})

test('the alert sheet is an alertdialog, and its footer sits outside the scrolling content', async () => {
  render(
    <AppDialog.Root
      type="swipe"
      alert
      open
      onOpenChange={vi.fn()}
      title="Choose one"
      Footer={<button type="button">Answer</button>}
    >
      <p>A long body.</p>
    </AppDialog.Root>,
  )

  const dialog = await screen.findByRole('alertdialog', { name: 'Choose one' })
  const scroll = dialog.querySelector('[data-component="scroll"]')
  const footer = dialog.querySelector('[data-component="footer"]')
  expect(scroll?.textContent).toContain('A long body.')
  expect(footer?.contains(screen.getByRole('button', { name: 'Answer' }))).toBe(true)
  expect(scroll?.contains(footer)).toBe(false)
})

test('the alert float dialog has no close button, and neither Escape nor a press outside closes it', async () => {
  const onOpenChange = vi.fn()
  render(
    <AppDialog.Root type="float" alert open onOpenChange={onOpenChange} title="Choose one">
      <button type="button">Answer</button>
    </AppDialog.Root>,
  )

  const dialog = await screen.findByRole('alertdialog', { name: 'Choose one' })
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
  fireEvent.keyDown(dialog, { key: 'Escape' })
  // jsdom does not deliver this press to Radix: app-dialog.alert.test.tsx checks the handlers.
  fireEvent.pointerDown(document.body)
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(screen.getByRole('alertdialog')).toBeTruthy()
})

test('onOpenAutoFocus can move the opening focus, in the float form', async () => {
  const handleOpenAutoFocus = (event: Event) => {
    event.preventDefault()
    document.getElementById('the-heading')?.focus()
  }
  render(
    <AppDialog.Root
      type="float"
      open
      onOpenChange={vi.fn()}
      onOpenAutoFocus={handleOpenAutoFocus}
      title="Choose one"
    >
      <h3 id="the-heading" tabIndex={-1}>
        Heading
      </h3>
      <button type="button">Answer</button>
    </AppDialog.Root>,
  )

  await screen.findByRole('dialog', { name: 'Choose one' })
  await waitFor(() => {
    expect(document.activeElement?.id).toBe('the-heading')
  })
})

test('an alert sheet given `open` alone is presented: Silk follows `open` only with a setter', async () => {
  render(
    <AppDialog.Root type="swipe" alert open title="Choose one">
      <button type="button">Answer</button>
    </AppDialog.Root>,
  )

  expect(await screen.findByRole('alertdialog', { name: 'Choose one' })).toBeTruthy()
})

test('each form takes only its own content props: none reaches the page as an attribute', async () => {
  const both = {
    FloatContentProps: { className: 'float-only' },
    SwipeContentProps: { className: 'swipe-only' },
  }
  const { rerender } = render(
    <AppDialog.Root type="swipe" alert open title="Choose one" {...both}>
      <button type="button">Answer</button>
    </AppDialog.Root>,
  )
  await screen.findByRole('alertdialog', { name: 'Choose one' })
  const leaked = () =>
    document.querySelector('[floatcontentprops], [swipecontentprops], .float-only')

  expect(leaked()).toBeNull()

  rerender(
    <AppDialog.Root type="float" alert open title="Choose one" {...both}>
      <button type="button">Answer</button>
    </AppDialog.Root>,
  )
  await screen.findByRole('alertdialog', { name: 'Choose one' })
  expect(document.querySelector('[floatcontentprops], [swipecontentprops], .swipe-only')).toBeNull()
})

test.for(['closed by its own button', 'closed with Escape'] as const)(
  'a float dialog opened by state, %s, gives focus back to what had it',
  async (how) => {
    function Opener() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open it
          </button>
          <AppDialog.Root type="float" open={open} onOpenChange={setOpen} title="Choose one">
            <button type="button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </AppDialog.Root>
        </>
      )
    }
    render(<Opener />)
    const opener = screen.getByRole('button', { name: 'Open it' })
    opener.focus()
    fireEvent.click(opener)
    const dialog = await screen.findByRole('dialog', { name: 'Choose one' })

    if (how === 'closed with Escape') fireEvent.keyDown(dialog, { key: 'Escape' })
    else fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(opener)
  },
)

test('a7: a float dialog with a trigger leaves the return of focus to Radix: the trigger gets it, though something else had focus as it opened', async () => {
  function WithTrigger() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Elsewhere
        </button>
        <AppDialog.Root
          type="float"
          open={open}
          onOpenChange={setOpen}
          title="Choose one"
          Trigger={<AppDialog.Trigger variant="float">The trigger</AppDialog.Trigger>}
        >
          <button type="button" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </AppDialog.Root>
      </>
    )
  }
  render(<WithTrigger />)
  const elsewhere = screen.getByRole('button', { name: 'Elsewhere' })
  elsewhere.focus()
  fireEvent.click(elsewhere)
  const dialog = await screen.findByRole('dialog', { name: 'Choose one' })

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'The trigger' }))
})
