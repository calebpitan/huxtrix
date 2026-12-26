// The body as a save writes it: image nodes projected onto asset ids, and what they leave empty.
import { expect, test } from 'vitest'

import { type ImageSaver, savedBodyNodes, savedCoverOf, savedMediaOf } from './saved-images'

/** Images where only `up-ready` is ready, as `asset-ready` */
const images: ImageSaver = {
  savedRef: (ref) => {
    if ('assetId' in ref) return ref
    return ref.uploadId === 'up-ready' ? { assetId: 'asset-ready' } : null
  },
}

const p = (text: string) => ({ type: 'p', children: [{ text }] })
const pending = { type: 'img', id: 'n1', uploadId: 'up-pending', children: [{ text: '' }] }

test('an element left with no children once its pending images are out is left out, and its siblings stay in place', () => {
  const quote = { type: 'blockquote', children: [pending] }
  expect(savedBodyNodes([p('before'), quote, p('after')], images)).toEqual([
    p('before'),
    p('after'),
  ])
})

test('an element that keeps a child keeps its place, with only what is saved', () => {
  const ready = { type: 'img', id: 'n2', uploadId: 'up-ready', children: [{ text: '' }] }
  const group = { type: 'column', children: [pending, ready] }
  expect(savedBodyNodes([p('before'), group, p('after')], images)).toEqual([
    p('before'),
    {
      type: 'column',
      children: [{ type: 'img', id: 'n2', assetId: 'asset-ready', children: [{ text: '' }] }],
    },
    p('after'),
  ])
})

test('a stored id is written as it is, never asked of the images, even one they call missing', () => {
  // As a session answers for an id its complete listing lacks: nothing to save.
  const missing: ImageSaver = {
    savedRef: (ref) => ('assetId' in ref && ref.assetId === 'gone' ? null : images.savedRef(ref)),
  }
  expect(savedCoverOf({ assetId: 'gone' }, missing)).toBe('gone')
  expect(savedMediaOf([{ assetId: 'gone' }, { uploadId: 'up-ready' }], missing)).toEqual([
    'gone',
    'asset-ready',
  ])
  const node = { type: 'img', id: 'n3', assetId: 'gone', children: [{ text: '' }] }
  expect(savedBodyNodes([node], missing)).toEqual([node])
})
