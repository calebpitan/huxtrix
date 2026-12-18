import { describe, expect } from 'vitest'

import { test } from '../../../test/database'
import { CHECK_VIOLATION, UNIQUE_VIOLATION, expectRefused, refusalCode } from '../../../test/errors'
import { sql } from '../../drizzle'
import { insertAsset, insertDraft, insertUser } from '../../testing'
import { ASSET_KEY_MAX_LENGTH, REFUSAL_REASON_MAX_LENGTH } from '../limits'

const READY = { status: 'ready', key: 'i/abc.png', width: 10, height: 20 } as const

describe('assets', () => {
  test('a new asset is pending, with no key, no dimensions, and not animated', async ({ tx }) => {
    const user = await insertUser(tx)
    const asset = await insertAsset(tx, user.id)
    expect(asset).toMatchObject({
      status: 'pending',
      key: null,
      width: null,
      height: null,
      animated: false,
      refusalReason: null,
      confirmingUntil: null,
    })
  })

  test('two assets without a key coexist; a key is unique once recorded', async ({ tx }) => {
    const user = await insertUser(tx)
    await insertAsset(tx, user.id)
    await insertAsset(tx, user.id)
    await insertAsset(tx, user.id, { ...READY, key: 'i/one.png' })

    await expectRefused(
      tx.transaction((sp) => insertAsset(sp, user.id, { ...READY, key: 'i/one.png' })),
      UNIQUE_VIOLATION,
      'uq_assets_key',
    )
  })

  test('accepts a ready asset with its key and dimensions, and an animated one', async ({ tx }) => {
    const user = await insertUser(tx)
    const asset = await insertAsset(tx, user.id, {
      ...READY,
      contentType: 'image/gif',
      animated: true,
    })
    expect(asset).toMatchObject({ status: 'ready', animated: true, width: 10, height: 20 })
  })

  test('accepts a refused asset with its reason', async ({ tx }) => {
    const user = await insertUser(tx)
    const asset = await insertAsset(tx, user.id, {
      status: 'refused',
      refusalReason: 'asset-too-large',
    })
    expect(asset.refusalReason).toBe('asset-too-large')
  })

  test.for([
    ['ck_assets_ready_has_key', { status: 'ready', width: 1, height: 1 }],
    ['ck_assets_dimensions', { status: 'ready', key: 'i/k.png', width: 1 }],
    ['ck_assets_dimensions', { width: 0 }],
    ['ck_assets_refusal_reason', { status: 'refused' }],
    ['ck_assets_refusal_reason', { refusalReason: 'asset-too-large' }],
    ['ck_assets_refusal_reason_length', { status: 'refused', refusalReason: '' }],
    [
      'ck_assets_refusal_reason_length',
      { status: 'refused', refusalReason: 'x'.repeat(REFUSAL_REASON_MAX_LENGTH + 1) },
    ],
    ['ck_assets_status', { status: 'deleted' as 'pending' }],
    ['ck_assets_content_type', { contentType: 'image/svg+xml' as 'image/png' }],
    ['ck_assets_byte_size', { byteSize: 0 }],
    ['ck_assets_key', { key: '' }],
  ] as const)('refuses by %s', async ([constraint, overrides], { tx }) => {
    const user = await insertUser(tx)
    await expectRefused(
      tx.transaction((sp) => insertAsset(sp, user.id, overrides)),
      CHECK_VIOLATION,
      constraint,
    )
  })

  test('refuses a key longer than the column', async ({ tx }) => {
    const user = await insertUser(tx)
    expect(
      await refusalCode(
        tx.transaction((sp) =>
          insertAsset(sp, user.id, { key: `i/${'x'.repeat(ASSET_KEY_MAX_LENGTH)}` }),
        ),
      ),
    ).toBe('22001')
  })

  test('removing a draft detaches its assets; removing an asset clears a draft cover', async ({
    tx,
  }) => {
    const user = await insertUser(tx)
    const draft = await insertDraft(tx, user.id)
    const attached = await insertAsset(tx, user.id, { draftId: draft.id })
    const cover = await insertAsset(tx, user.id)
    const other = await insertDraft(tx, user.id, { coverAssetId: cover.id })

    await tx.execute(sql`DELETE FROM assets WHERE id = ${cover.id}`)
    await tx.execute(sql`DELETE FROM drafts WHERE id = ${draft.id}`)

    const [asset] = await tx.execute<{ draft_id: string | null }>(
      sql`SELECT draft_id FROM assets WHERE id = ${attached.id}`,
    )
    const [otherDraft] = await tx.execute<{ cover_asset_id: string | null }>(
      sql`SELECT cover_asset_id FROM drafts WHERE id = ${other.id}`,
    )
    expect(asset?.draft_id).toBeNull()
    expect(otherDraft?.cover_asset_id).toBeNull()
  })
})
