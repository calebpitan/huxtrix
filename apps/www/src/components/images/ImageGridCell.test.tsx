// One cell of an image grid: an address that fails to draw is hidden and counts as settled, and
// the next address the cell is given is drawn.
import { fireEvent, render } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { ImageGridCell } from './ImageGridCell'

const cell = (url: string, onSettled: (index: number) => void) => (
  <ImageGridCell
    index={2}
    url={url}
    label="Image 3"
    size={200}
    dragging={false}
    dropTarget={false}
    onOpen={() => undefined}
    onSettled={onSettled}
  />
)

test('an image that fails to draw reports settled, with its index', () => {
  const settled = vi.fn()
  const { container } = render(cell('blob:http://localhost/not-an-image', settled))
  const img = container.querySelector('img')
  if (!img) throw new Error('expected the preview')
  fireEvent.error(img)
  expect(settled).toHaveBeenCalledExactlyOnceWith(2)
})

test('after a preview failed to draw, the stored image given next is drawn', () => {
  const settled = vi.fn()
  const { container, rerender } = render(cell('blob:http://localhost/not-an-image', settled))
  const img = container.querySelector('img')
  if (!img) throw new Error('expected the preview')
  fireEvent.error(img)
  expect(container.querySelector('img')).toBeNull()

  rerender(cell('https://images.test/i/a.webp', settled))
  expect(container.querySelector('img')?.getAttribute('src')).toBe('https://images.test/i/a.webp')
})
