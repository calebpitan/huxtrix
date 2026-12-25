import { describe, expect, test } from 'vitest'

import {
  NEW_DRAFT_FIELDS,
  SAVED_FIELDS,
  type SaveChanges,
  type SavedFields,
  type SavedFieldsWithoutBody,
  allFieldsWithoutBody,
  applyChanges,
  diffFieldsWithoutBody,
  holdsContent,
} from './saved-fields'

const { body: _body, ...base } = NEW_DRAFT_FIELDS

test('the saved fields are exactly these ten', () => {
  expect(SAVED_FIELDS).toEqual([
    'type',
    'title',
    'subtitle',
    'body',
    'spaceId',
    'tags',
    'visibility',
    'rewardsEnabled',
    'coverAssetId',
    'media',
  ])
})

test('the changes type has the cover and the gallery as asset ids, and no schedule', () => {
  const changes: SaveChanges = {}
  changes.coverAssetId = 'x'
  changes.media = ['y']
  // @ts-expect-error the schedule is never sent by a draft save
  changes.scheduledAt = null
  expect(changes).toBeDefined()
})

describe('diffFieldsWithoutBody', () => {
  test('equal fields have no changes', () => {
    expect(diffFieldsWithoutBody({ ...base, tags: ['a'] }, { ...base, tags: ['a'] })).toEqual({})
  })

  test.each([
    ['type', { type: 'post' }],
    ['title', { title: 'T' }],
    ['subtitle', { subtitle: 'S' }],
    ['spaceId', { spaceId: 'space-1' }],
    ['visibility', { visibility: 'space' }],
    ['rewardsEnabled', { rewardsEnabled: false }],
    ['tags by element', { tags: ['b'] }],
    ['coverAssetId', { coverAssetId: 'cover-1' }],
    ['media by element', { media: ['m-2'] }],
  ] satisfies Array<[string, Partial<SavedFieldsWithoutBody>]>)(
    '%s alone is the one change',
    (_name, change) => {
      const confirmed = { ...base, tags: ['a'] }
      expect(diffFieldsWithoutBody({ ...confirmed, ...change }, confirmed)).toEqual(change)
    },
  )

  test('tags of another length differ', () => {
    expect(diffFieldsWithoutBody({ ...base, tags: ['a', 'b'] }, { ...base, tags: ['a'] })).toEqual({
      tags: ['a', 'b'],
    })
  })

  test('the tags and the gallery sent are copies', () => {
    const current = { ...base, tags: ['a'], media: ['m'] }
    const changes = diffFieldsWithoutBody(current, base)
    expect(changes.tags).not.toBe(current.tags)
    expect(changes.media).not.toBe(current.media)
    expect(changes.media).toEqual(['m'])
  })

  test('a gallery of another length differs, an equal one does not', () => {
    expect(
      diffFieldsWithoutBody({ ...base, media: ['a', 'b'] }, { ...base, media: ['a'] }),
    ).toEqual({
      media: ['a', 'b'],
    })
    expect(diffFieldsWithoutBody({ ...base, media: ['a'] }, { ...base, media: ['a'] })).toEqual({})
  })

  test('no value is ever undefined', () => {
    const changes = diffFieldsWithoutBody({ ...base, title: 'x' }, base)
    expect(Object.values(changes).every((value) => value !== undefined)).toBe(true)
  })
})

test('a first save has every field but the body', () => {
  expect(Object.keys(allFieldsWithoutBody(base)).sort()).toEqual(
    SAVED_FIELDS.filter((name) => name !== 'body').sort(),
  )
})

describe('holdsContent', () => {
  test('a title, a subtitle, a tag or a body is content', () => {
    expect(holdsContent({ ...base, title: 'T' }, true)).toBe(true)
    expect(holdsContent({ ...base, subtitle: 'S' }, true)).toBe(true)
    expect(holdsContent({ ...base, tags: ['a'] }, true)).toBe(true)
    expect(holdsContent(base, false)).toBe(true)
  })

  test('a type, a space, a visibility, rewards, or blank text alone is not', () => {
    expect(
      holdsContent(
        {
          ...base,
          type: 'post',
          spaceId: 'space-1',
          visibility: 'space',
          rewardsEnabled: false,
          title: '   ',
        },
        true,
      ),
    ).toBe(false)
  })
})

test('applyChanges writes only the keys sent', () => {
  const confirmed: SavedFields = { ...NEW_DRAFT_FIELDS, title: 'old', subtitle: 'kept' }
  expect(applyChanges(confirmed, { title: 'new', body: [{ text: 'x' }] })).toEqual({
    ...confirmed,
    title: 'new',
    body: [{ text: 'x' }],
  })
  expect(confirmed.title).toBe('old')
})
