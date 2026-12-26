import { render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { DeleteDraftDialog } from './DeleteDraftDialog'
import type { DraftListItem } from './draft-list'

// The real sheet, with `silk-dom` in place before Silk loads: Silk reads the reduced motion it
// reports once, as its module loads, and then never starts a travel.
vi.mock('@silk-hq/components', async (importOriginal) => {
  await import('../../../test/silk-dom')
  return importOriginal()
})
// A phone: the confirmation is Silk's bottom sheet, the real one.
vi.mock('@/hooks/use-breakpoint', () => ({ useCurrentBreakpoint: () => 'base' }))
vi.mock('@/hooks/use-mounted', () => ({ useMounted: () => true }))

const draft: DraftListItem = {
  id: '01JF0000000000000000000001',
  type: 'article',
  title: 'On engines',
  updatedAt: new Date('2026-12-17T19:00:00Z'),
}

test('the bottom sheet is a modal dialog named by its title and described by its description', async () => {
  render(<DeleteDraftDialog draft={draft} onCancel={vi.fn()} onConfirm={vi.fn()} />)

  const dialog = await screen.findByRole('dialog', { name: 'Delete “On engines”?' })
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  const description = document.getElementById(dialog.getAttribute('aria-describedby') ?? '')
  expect(description?.textContent).toBe('This can’t be undone.')
  expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy()
})
