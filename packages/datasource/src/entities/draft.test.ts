import { describe, expect, test } from 'vitest'

import { type DraftDict, ulid } from '../schema'
import { DraftEntityMapper } from './draft'

const at = new Date('2026-12-17T10:00:00Z')

function draftRow(overrides: Partial<DraftDict> = {}): DraftDict {
  return {
    id: ulid(),
    authorId: ulid(),
    type: 'article',
    title: 'Title',
    subtitle: '',
    body: [{ type: 'p', children: [{ text: 'Hi' }] }],
    bodyFormat: 1,
    spaceId: null,
    coverAssetId: ulid(),
    tags: ['git'],
    media: [],
    visibility: 'everyone',
    rewardsEnabled: true,
    revision: 3,
    lastSaveId: 'save-1',
    postId: null,
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
    ...overrides,
  }
}

describe('DraftEntityMapper', () => {
  test('maps a stored row and back without loss', () => {
    const row = draftRow()
    const entity = DraftEntityMapper.from(row)

    expect(entity).toEqual(row)
    expect(DraftEntityMapper.into(entity).toStruct()).toEqual(row)
  })

  test('refuses a row whose revision is not positive', () => {
    expect(() => DraftEntityMapper.from(draftRow({ revision: 0 }))).toThrow()
  })

  test('pinto keeps only the fields given, and never the author, revision, or save id', () => {
    expect(DraftEntityMapper.pinto({ title: 'New', spaceId: null })).toEqual({
      title: 'New',
      spaceId: null,
    })
    expect(DraftEntityMapper.pinto({ authorId: ulid(), revision: 9, lastSaveId: 'x' })).toEqual({})
  })
})
