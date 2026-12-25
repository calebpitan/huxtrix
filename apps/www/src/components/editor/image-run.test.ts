// The places of a value's images: what each image is named by ("Image 2", "Remove image 2").
import { expect, test } from 'vitest'

import { imagePlacesOf } from './image-run'
import { placedUploadsIn } from './image-uploads-in'

const image = (id: string) => ({ type: 'img', id, uploadId: `up-${id}`, children: [{ text: '' }] })

test('an image inside a quote, the block of this editor that holds blocks, is counted in document order', () => {
  const first = image('a')
  const quoted = image('b')
  const last = image('c')
  const value = [
    first,
    { type: 'blockquote', children: [{ type: 'p', children: [{ text: 'Said' }] }, quoted] },
    last,
  ]

  const places = imagePlacesOf(value)
  expect([places.get(first), places.get(quoted), places.get(last)]).toEqual([1, 2, 3])
  // The announcer counts them the same way.
  expect(placedUploadsIn(value).map(({ place }) => place)).toEqual([1, 2, 3])
})
