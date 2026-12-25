// Every way an image enters the article (pasted files, pasted HTML, a pasted fragment, an
// address, a drop) goes through the draft's session, and none keeps or loads an address.
import { DndPlugin } from '@platejs/dnd'
import type { Value } from 'platejs'
import { createPlateEditor } from 'platejs/react'

import { describe, expect, test, vi } from 'vitest'

import type { ImageRef, SessionImages } from '@/lib/uploads/images'

import { cancelUploadsLeft, uploadIdsIn } from './image-uploads-in'
import { DndKit } from './plugins/dnd-kit'
import { ImageKit } from './plugins/image-kit'
import { ImageSessionPlugin } from './plugins/image-session-kit'
import { insertImagesAfter } from './image-edit'
import { PASTE_NOTES, htmlWithoutImages } from './image-paste'

const add = vi.fn<SessionImages['add']>()
const cancel = vi.fn<SessionImages['cancel']>()

/** A session whose uploads are `up-<n>`, and which drops a pasted `foreign-…` upload */
function fakeImages(): SessionImages {
  let n = 0
  add.mockReset().mockImplementation(() => `up-${++n}`)
  cancel.mockReset()
  const unused = () => {
    throw new Error('not used here')
  }
  return {
    add,
    cancel,
    dropsOnPaste: (ref: ImageRef) => 'uploadId' in ref && ref.uploadId.startsWith('foreign-'),
    resolve: unused,
    savedRef: unused,
    retry: unused,
    imageLoaded: unused,
    setListing: unused,
    subscribe: () => () => undefined,
    version: () => 0,
    dispose: unused,
  }
}

const p = (text: string) => ({ type: 'p', children: [{ text }] })

function editorWith(canAdd = true) {
  const editor = createPlateEditor({
    plugins: [...ImageKit, ...DndKit],
    value: [p('one'), p('two')] as Value,
  })
  editor.setOption(ImageSessionPlugin, 'session', { images: fakeImages(), canAdd })
  editor.tf.select({ path: [0, 0], offset: 3 })
  return editor
}

function transfer(data: Record<string, string>, files: File[] = []): DataTransfer {
  return {
    types: [...Object.keys(data), ...(files.length ? ['Files'] : [])],
    files: files as unknown as FileList,
    items: [] as unknown as DataTransferItemList,
    getData: (type: string) => data[type] ?? '',
  } as unknown as DataTransfer
}

const photo = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], 'photo.jpg', { type: 'image/jpeg' })
const images = (value: Value) => value.filter((node) => node.type === 'img')

describe('a paste', () => {
  test('of image files uploads each and inserts its reference, with no address', () => {
    const editor = editorWith()
    editor.tf.insertData(transfer({}, [photo(), photo()]))

    expect(add).toHaveBeenCalledTimes(2)
    expect(images(editor.children)).toEqual([
      { type: 'img', uploadId: 'up-1', children: [{ text: '' }] },
      { type: 'img', uploadId: 'up-2', children: [{ text: '' }] },
    ])
  })

  test('of files into a draft that cannot take an image adds nothing', () => {
    const editor = editorWith(false)
    editor.tf.insertData(transfer({}, [photo()]))
    expect(add).not.toHaveBeenCalled()
    expect(images(editor.children)).toEqual([])
  })

  test('of HTML keeps its text, drops its <img>, and leaves the note', () => {
    const editor = editorWith()
    editor.tf.insertData(
      transfer({
        'text/html': '<p>Look <img src="https://elsewhere.test/a.png"> here</p>',
        'text/plain': 'Look  here',
      }),
    )

    expect(JSON.stringify(editor.children)).not.toMatch(/elsewhere\.test/)
    expect(images(editor.children)).toEqual([])
    expect(JSON.stringify(editor.children)).toMatch(/Look/)
    expect(editor.getOption(ImageSessionPlugin, 'note')).toBe(PASTE_NOTES.linked)
  })

  test('of an image address is text, not an image', () => {
    const editor = editorWith()
    editor.tf.insertData(transfer({ 'text/plain': 'https://elsewhere.test/a.png' }))
    expect(images(editor.children)).toEqual([])
  })

  test("of a fragment keeps a reference without its url, and drops what the session can't draw", () => {
    const editor = editorWith()
    editor.tf.insertFragment([
      p('before'),
      { type: 'img', assetId: 'A', url: 'https://elsewhere.test/a.png', children: [{ text: '' }] },
      { type: 'img', uploadId: 'foreign-1', children: [{ text: '' }] },
      { type: 'img', url: 'https://elsewhere.test/b.png', children: [{ text: '' }] },
      p('after'),
    ] as Value)

    expect(images(editor.children)).toEqual([
      { type: 'img', assetId: 'A', children: [{ text: '' }] },
    ])
    expect(JSON.stringify(editor.children)).not.toMatch(/elsewhere\.test/)
    expect(editor.getOption(ImageSessionPlugin, 'note')).toBe(PASTE_NOTES.foreign(2))
  })
})

test('a drop of files on a block uploads them there (it threw before: no placeholder plugin)', () => {
  const editor = editorWith()
  const onDropFiles = editor.getOptions(DndPlugin).onDropFiles!
  const files = [photo()] as unknown as FileList

  expect(() =>
    onDropFiles({
      id: 'x',
      dragItem: { files, dataTransfer: [], items: [] as unknown as DataTransferItemList },
      editor,
      monitor: {} as never,
      nodeRef: null,
      target: [1],
    }),
  ).not.toThrow()

  expect(editor.children[1]).toEqual({ type: 'img', uploadId: 'up-1', children: [{ text: '' }] })
  expect(editor.children[2]).toEqual(p('two'))
})

test('an upload whose last node leaves the document is canceled; one still shown is not', () => {
  const session = fakeImages()
  const before = uploadIdsIn([
    { type: 'img', uploadId: 'u1', children: [] },
    { type: 'img', uploadId: 'u2', children: [] },
    { type: 'img', uploadId: 'u2', children: [] },
    { type: 'img', assetId: 'A', children: [] },
  ])
  const after = uploadIdsIn([{ type: 'img', uploadId: 'u2', children: [] }])

  cancelUploadsLeft(before, after, session)

  expect(cancel.mock.calls).toEqual([['u1']])
})

test('an upload inside a list item or a quote counts as shown, and is canceled when it leaves', () => {
  const session = fakeImages()
  const nested = (uploadId: string, wrapper: 'ul' | 'blockquote') =>
    wrapper === 'ul'
      ? {
          type: 'ul',
          children: [{ type: 'li', children: [{ type: 'img', uploadId, children: [{ text: '' }] }] }],
        }
      : { type: 'blockquote', children: [{ type: 'img', uploadId, children: [{ text: '' }] }] }
  const before = uploadIdsIn([nested('in-list', 'ul'), nested('in-quote', 'blockquote')])
  expect([...before]).toEqual(['in-list', 'in-quote'])

  cancelUploadsLeft(before, uploadIdsIn([nested('in-quote', 'blockquote')]), session)

  expect(cancel.mock.calls).toEqual([['in-list']])
})

test("the frame's Add puts the picked files right after the run, in picker order", () => {
  const editor = createPlateEditor({
    plugins: [...ImageKit],
    value: [
      p('one'),
      { type: 'img', assetId: 'A', children: [{ text: '' }] },
      p('two'),
    ] as Value,
  })
  editor.setOption(ImageSessionPlugin, 'session', { images: fakeImages(), canAdd: true })

  insertImagesAfter(editor, [1], [photo(), photo(), photo()])

  expect(editor.children.map((node) => node.uploadId ?? node.assetId ?? node.type)).toEqual([
    'p',
    'A',
    'up-1',
    'up-2',
    'up-3',
    'p',
  ])
})

describe('pasted HTML loses every image element, read by the parser', () => {
  test.for([
    ['an attribute holding >', '<p>a<img alt=">" src="https://evil.test/11.png">b</p>'],
    ['an <image> tag', '<p>a<image src="https://evil.test/12.png">b</p>'],
    ['a picture and its sources', '<p>a<picture><source srcset="https://evil.test/13.webp"><img src="https://evil.test/13.png"></picture>b</p>'],
    ['srcset', '<p>a<img srcset="https://evil.test/14.png 2x">b</p>'],
    ['an SVG image', '<p>a<svg><image href="https://evil.test/15.png"></image></svg>b</p>'],
    ['an image button', '<p>a<input type="image" src="https://evil.test/16.png">b</p>'],
  ] as const)('%s', ([, html]) => {
    const result = htmlWithoutImages(html)
    expect(result.removed).toBe(true)
    expect(result.html).not.toMatch(/evil\.test/)
    expect(new DOMParser().parseFromString(result.html, 'text/html').body.textContent).toBe('ab')
  })

  test('HTML with no image is passed on as it came', () => {
    const html = '<p>Look <a href="https://example.test">here</a></p>'
    expect(htmlWithoutImages(html)).toEqual({ html, removed: false })
  })

  test('an <image> tag gets the note for links, not the one for other drafts', () => {
    const editor = editorWith()
    editor.tf.insertData(
      transfer({ 'text/html': '<p>Look <image src="https://evil.test/12.png"> here</p>' }),
    )
    expect(images(editor.children)).toEqual([])
    expect(editor.getOption(ImageSessionPlugin, 'note')).toBe(PASTE_NOTES.linked)
    expect(JSON.stringify(editor.children)).not.toMatch(/evil\.test/)
  })
})
