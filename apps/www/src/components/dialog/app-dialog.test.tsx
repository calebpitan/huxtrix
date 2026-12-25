import { render, screen } from '@testing-library/react'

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
