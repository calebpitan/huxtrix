import { describe, expect, test } from 'vitest'

import { type AssetDict, ulid } from '../schema'
import { AssetEntityMapper } from './asset'
import { PostTagEntityMapper } from './postTag'

const at = new Date('2026-12-17T10:00:00Z')

function assetRow(overrides: Partial<AssetDict> = {}): AssetDict {
  return {
    id: ulid(),
    ownerId: ulid(),
    key: null,
    contentType: 'image/png',
    byteSize: 1024,
    width: null,
    height: null,
    animated: false,
    status: 'pending',
    refusalReason: null,
    confirmingUntil: null,
    draftId: ulid(),
    postId: null,
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
    ...overrides,
  }
}

describe('AssetEntityMapper', () => {
  test('maps a pending row and back without loss', () => {
    const row = assetRow()
    expect(AssetEntityMapper.into(AssetEntityMapper.from(row)).toStruct()).toEqual(row)
  })

  test('maps a ready and a refused row', () => {
    const ready = assetRow({
      status: 'ready',
      key: 'i/abc.gif',
      width: 4,
      height: 3,
      animated: true,
    })
    const refused = assetRow({ status: 'refused', refusalReason: 'asset-too-large' })

    expect(AssetEntityMapper.from(ready)).toMatchObject({ key: 'i/abc.gif', animated: true })
    expect(AssetEntityMapper.from(refused)).toMatchObject({ refusalReason: 'asset-too-large' })
  })

  test('pinto keeps only the fields given, and never the owner', () => {
    expect(AssetEntityMapper.pinto({ postId: null, ownerId: ulid() })).toEqual({ postId: null })
  })
})

describe('PostTagEntityMapper', () => {
  test('maps a link and back', () => {
    const link = { postId: ulid(), tagId: ulid(), position: 2 }
    expect(PostTagEntityMapper.into(PostTagEntityMapper.from(link)).toStruct()).toEqual(link)
  })
})
