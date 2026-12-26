import { describe, expect, test } from 'vitest'

import { type PostDict, ulid } from '../schema'
import { PostEntityMapper } from './post'

const at = new Date('2026-12-17T10:00:00Z')

function postRow(overrides: Partial<PostDict> = {}): PostDict {
  return {
    id: ulid(),
    authorId: ulid(),
    draftId: ulid(),
    type: 'article',
    title: 'Title',
    subtitle: 'Sub',
    body: [{ type: 'p', children: [{ text: 'Hi there' }] }],
    bodyFormat: 1,
    bodyText: 'Hi there',
    excerpt: 'Hi there',
    wordCount: 2,
    slug: 'title-ab12',
    spaceId: ulid(),
    coverAssetId: null,
    media: [ulid()],
    visibility: 'space',
    rewardsEnabled: false,
    publishedAt: at,
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
    ...overrides,
  }
}

describe('PostEntityMapper', () => {
  test('maps a stored row and back without loss', () => {
    const row = postRow()
    const entity = PostEntityMapper.from(row)

    expect(entity).toEqual(row)
    expect(PostEntityMapper.into(entity).toStruct()).toEqual(row)
  })

  test('maps a short post with no slug and no space', () => {
    const row = postRow({ type: 'post', slug: null, spaceId: null, visibility: 'everyone' })
    expect(PostEntityMapper.from(row)).toMatchObject({ type: 'post', slug: null, spaceId: null })
  })

  test('pinto keeps only the fields given, and never the author or the draft', () => {
    expect(PostEntityMapper.pinto({ excerpt: 'x', authorId: ulid(), draftId: ulid() })).toEqual({
      excerpt: 'x',
    })
  })
})
