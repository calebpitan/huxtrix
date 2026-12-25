// A grid of images where some cannot be drawn: those cells are not controls, and a click opens
// the viewer on the image that was clicked.
import { fireEvent, render, screen } from '@testing-library/react'

import { afterEach, beforeEach, expect, test } from 'vitest'

import { stubElementSize } from '../../../test/uploads'
import { ImageGrid } from './ImageGrid'

let restoreSize: () => void
beforeEach(() => {
  restoreSize = stubElementSize()
})
afterEach(() => restoreSize())

const urls = [null, 'https://images.test/i/B.webp', null, 'https://images.test/i/D.webp']

test('a cell with no image to draw is not a button, and offers nothing to open', () => {
  render(<ImageGrid urls={urls} alt="" />)

  expect(screen.queryByRole('button', { name: 'Image 1' })).toBeNull()
  expect(screen.getByRole('img', { name: 'Image 1' }).tabIndex).toBe(-1)
  expect(screen.getByRole('button', { name: 'Image 2' })).toBeTruthy()
})

test('a click opens the viewer on the image clicked, not the one at that place among the cells', () => {
  render(<ImageGrid urls={urls} alt="" />)

  // Cell 2 is the first image that draws: the viewer's first, not its second.
  fireEvent.click(screen.getByRole('button', { name: 'Image 2' }))

  const shown = [...screen.getByRole('dialog').querySelectorAll('img')].map((img) =>
    img.getAttribute('src'),
  )
  expect(shown).toEqual(['https://images.test/i/B.webp'])
})

test('a preview that cannot be drawn is hidden, not shown as a broken image; the cell stays', () => {
  const { container } = render(<ImageGrid urls={['blob:http://localhost/not-an-image']} alt="" />)
  const img = container.querySelector('img')
  if (!img) throw new Error('expected the preview')
  fireEvent.error(img)
  expect(container.querySelector('img')).toBeNull()
  expect(screen.getByRole('button', { name: 'Image 1' })).toBeTruthy()
})

test('a grid given a first place names its cells from that place', () => {
  render(<ImageGrid urls={urls} alt="" firstPlace={3} onRemove={() => undefined} />)

  expect(screen.getByRole('img', { name: 'Image 3' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Image 4' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Remove image 6' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Image 2' })).toBeNull()
})
