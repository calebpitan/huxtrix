// A single image's frame: a preview that cannot be drawn leaves the frame empty, not broken.
import { fireEvent, render } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { LandscapeImage } from './LandscapeImage'

test('a preview that cannot be drawn is hidden, and still counts as settled', () => {
  const settled = vi.fn()
  const { container, rerender } = render(
    <LandscapeImage src="blob:http://localhost/not-an-image" alt="" onSettled={settled} />,
  )
  const img = container.querySelector('img')
  if (!img) throw new Error('expected the preview')
  fireEvent.error(img)
  expect(container.querySelector('img')).toBeNull()
  expect(settled).toHaveBeenCalledTimes(1)

  // Another address is tried again.
  rerender(<LandscapeImage src="https://images.test/i/a.webp" alt="" onSettled={settled} />)
  expect(container.querySelector('img')?.getAttribute('src')).toBe('https://images.test/i/a.webp')
})
