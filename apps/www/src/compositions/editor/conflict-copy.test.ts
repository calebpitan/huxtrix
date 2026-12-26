import { TITLE_MAX_LENGTH } from '@hux/content'

import { describe, expect, test } from 'vitest'

import { savedCopy, storedBody } from '../../../test/draft-conflict'
import {
  type SavedCopy,
  confirmedOfCopy,
  copyMatches,
  copyTitle,
  fieldsOfCopy,
  keepBothOffer,
  readSavedCopy,
  withoutImages,
} from './conflict-copy'
import { DRAFT_SAVE_BODY_LIMITS } from './saved-body'
import { SAVED_FIELDS } from './saved-fields'

const ID = '01JF0000000000000000000000'
const img = (assetId: string) => ({ type: 'img', assetId, children: [{ text: '' }] })

describe('readSavedCopy', () => {
  test('reads a copy as the API answers it', () => {
    const copy = savedCopy(ID)
    expect(readSavedCopy(copy)).toBe(copy)
  })

  test.for([
    ['nothing', undefined],
    ['a string', 'copy'],
    ['no revision', { ...savedCopy(ID), revision: '5' }],
    ['a body that is not nodes', { ...savedCopy(ID), body: 'text' }],
    ['a time that is not a date', { ...savedCopy(ID), updatedAt: '2026-12-18' }],
    ['an unknown type', { ...savedCopy(ID), type: 'note' }],
  ] as const)('is null for %s', ([, value]) => {
    expect(readSavedCopy(value)).toBeNull()
  })
})

test('fieldsOfCopy reads every saved field but the body', () => {
  const fields = fieldsOfCopy(
    savedCopy(ID, { title: 'T', subtitle: 'S', spaceId: ID, tags: ['a'], rewardsEnabled: false }),
  )
  expect(Object.keys(fields).sort()).toEqual(SAVED_FIELDS.filter((n) => n !== 'body').sort())
  expect(fields).toMatchObject({ title: 'T', subtitle: 'S', spaceId: ID, tags: ['a'] })
})

test('confirmedOfCopy holds the body as a save compares it', () => {
  expect(confirmedOfCopy(savedCopy(ID), DRAFT_SAVE_BODY_LIMITS).body).toEqual(
    storedBody('Saved text'),
  )
})

describe('copyMatches', () => {
  const copy = savedCopy(ID, { title: 'Same', body: storedBody('One') })
  const fields = fieldsOfCopy(copy)

  test('the same fields and body match, with keys in another order', () => {
    const body = [{ children: [{ text: 'One' }], type: 'p' }]
    expect(copyMatches(fields, body, copy, DRAFT_SAVE_BODY_LIMITS)).toBe(true)
  })

  test('a field or the body that differs does not', () => {
    expect(
      copyMatches({ ...fields, title: 'Other' }, storedBody('One'), copy, DRAFT_SAVE_BODY_LIMITS),
    ).toBe(false)
    expect(copyMatches(fields, storedBody('Two'), copy, DRAFT_SAVE_BODY_LIMITS)).toBe(false)
    expect(copyMatches(fields, undefined, copy, DRAFT_SAVE_BODY_LIMITS)).toBe(false)
  })
})

describe('withoutImages', () => {
  test('drops images at every depth, and an element they alone filled', () => {
    const nodes = [
      ...storedBody('Before'),
      img('A'),
      { type: 'blockquote', children: [img('B')] },
      { type: 'blockquote', children: [...storedBody('Quoted'), img('C')] },
    ]
    expect(withoutImages(nodes)).toEqual({
      nodes: [...storedBody('Before'), { type: 'blockquote', children: storedBody('Quoted') }],
      dropped: true,
    })
  })

  test('a body with no image is the same nodes', () => {
    const nodes = storedBody('One', 'Two')
    expect(withoutImages(nodes)).toEqual({ nodes, dropped: false })
  })
})

describe('copyTitle', () => {
  test('an article with a title is "Copy of" it', () => {
    expect(copyTitle({ type: 'article', title: 'Notes' })).toBe('Copy of Notes')
  })

  test('cut to the title limit, by code point', () => {
    const title = copyTitle({ type: 'article', title: '😀'.repeat(TITLE_MAX_LENGTH) })
    expect([...title]).toHaveLength(TITLE_MAX_LENGTH)
    expect(title.startsWith('Copy of 😀')).toBe(true)
  })

  test('a short post, and an article with no title, keep theirs', () => {
    expect(copyTitle({ type: 'post', title: '' })).toBe('')
    // A short post's title is not shown: it is never "Copy of" anything.
    expect(copyTitle({ type: 'post', title: 'Kept from an article' })).toBe('Kept from an article')
    expect(copyTitle({ type: 'article', title: '  ' })).toBe('  ')
  })
})

describe('keepBothOffer', () => {
  test('offered with the text and options, and says when images are left out', () => {
    const offer = keepBothOffer(
      savedCopy(ID, { body: [...storedBody('Text'), img('A')], tags: ['t'] }),
    )
    expect(offer).toEqual({
      offered: true,
      fields: expect.objectContaining({
        title: 'Copy of Saved title',
        body: storedBody('Text'),
        tags: ['t'],
      }) as unknown,
      withoutImages: true,
    })
  })

  test('the new draft it offers has no cover and an empty gallery, whatever the copy holds', () => {
    const offer = keepBothOffer(savedCopy(ID, { coverAssetId: ID, media: [ID, ID] }))
    if (!offer.offered) throw new Error('Keep both is not offered')
    expect(offer.fields.coverAssetId).toBeNull()
    expect(offer.fields.media).toEqual([])
  })

  test.for<[string, Partial<SavedCopy>]>([
    ['a cover', { coverAssetId: ID }],
    ['a gallery', { media: [ID] }],
  ])('a copy with %s says its images are left out', ([, extra]) => {
    expect(keepBothOffer(savedCopy(ID, extra))).toMatchObject({ withoutImages: true })
  })

  test('not offered for a body this editor cannot open', () => {
    expect(keepBothOffer(savedCopy(ID, { bodyFormat: 99 }))).toEqual({
      offered: false,
      reason: 'unopenable',
    })
  })

  test('not offered when nothing but images would be kept', () => {
    expect(keepBothOffer(savedCopy(ID, { title: '', body: [img('A')] }))).toEqual({
      offered: false,
      reason: 'no-text',
    })
  })
})
