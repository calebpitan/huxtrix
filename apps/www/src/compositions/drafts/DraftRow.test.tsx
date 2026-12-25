import { fireEvent, render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { DraftRow } from './DraftRow'
import type { DraftListItem } from './draft-list'

const draft: DraftListItem = {
  id: '01JF000000000000000000000A',
  type: 'article',
  title: 'On engines',
  updatedAt: new Date(Date.now() - 2 * 3_600_000),
}

function renderRow(props: Partial<Parameters<typeof DraftRow>[0]> = {}) {
  render(
    <ul>
      <DraftRow draft={draft} {...props} />
    </ul>,
  )
}

// The browser puts a space between the title and the time, which are blocks; jsdom does not.
test('a list item whose link names the draft and when it was edited', () => {
  renderRow()

  const link = screen.getByRole('link', { name: /^On engines,\s*Edited 2 hours ago$/ })
  expect(link.getAttribute('href')).toBe('/create/01JF000000000000000000000A')
  expect(link.closest('li')).toBeTruthy()
  expect(screen.getByText('Edited 2 hours ago').tagName).toBe('TIME')
})

test.for([
  ['an untitled article', { type: 'article', title: '  ' }, 'Untitled'],
  ['a short post', { type: 'post', title: '' }, 'Short post'],
] as const)('%s reads its label', ([, fields, label]) => {
  renderRow({ draft: { ...draft, ...fields } })

  expect(
    screen.getByRole('link', { name: new RegExp(`^${label},\\s*Edited 2 hours ago$`) }),
  ).toBeTruthy()
})

test('the delete button names the draft it deletes, and the panel has none', () => {
  const onDelete = vi.fn()
  renderRow({ onDelete })

  fireEvent.click(screen.getByRole('button', { name: 'Delete “On engines”' }))
  expect(onDelete).toHaveBeenCalledExactlyOnceWith(draft)
})

test('the delete button is a 44 px target below lg, and the 36 px icon button from lg', () => {
  renderRow({ onDelete: vi.fn() })

  const classes = screen.getByRole('button', { name: 'Delete “On engines”' }).className.split(' ')
  expect(classes).toEqual(expect.arrayContaining(['size-11', 'lg:size-9']))
})

test('without onDelete there is no delete button', () => {
  renderRow()

  expect(screen.queryByRole('button')).toBeNull()
})

test.for([
  ['an untitled article', { type: 'article', title: '' }, 'Delete this untitled draft'],
  ['a short post', { type: 'post', title: '' }, 'Delete this short post'],
] as const)('the delete button of %s names it', ([, fields, name]) => {
  renderRow({ draft: { ...draft, ...fields }, onDelete: vi.fn() })

  expect(screen.getByRole('button', { name })).toBeTruthy()
})

test('while deleting, the controls are off and the row says so; a failure is announced', () => {
  renderRow({ onDelete: vi.fn(), deleting: true, error: 'Couldn’t delete it.' })

  expect(screen.getByRole('button', { name: 'Delete “On engines”' })).toHaveProperty(
    'disabled',
    true,
  )
  expect(screen.getByText('Deleting…')).toBeTruthy()
  expect(screen.getByRole('alert').textContent).toBe('Couldn’t delete it.')
})

// jsdom lays nothing out, so these pin the classes that keep a long title inside its row at 375 px;
// the widths are checked in a browser.
test.for([
  ['300 characters', 'word '.repeat(60)],
  ['no spaces', 'x'.repeat(192)],
  ['right to left', 'טיוטה על מנועים'],
])(
  'a title of %s wraps inside its row (classes pinned: jsdom cannot measure layout)',
  ([, title]) => {
    renderRow({ draft: { ...draft, title } })

    const text = screen.getByText(title.trim())
    expect(text.getAttribute('dir')).toBe('auto')
    expect(text.className).toContain('[overflow-wrap:anywhere]')
    expect(text.className).toContain('min-w-0')
    expect(text.className).toContain('line-clamp-2')
    expect(screen.getByRole('link').className).toContain('min-w-0')
  },
)
