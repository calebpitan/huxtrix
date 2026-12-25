import { AssetRepository, type DatabaseSession, DraftRepository, sql, ulid } from '@hux/datasource'

import { describe, expect } from 'vitest'

import { test } from '../../../../test/database'
import {
  articleDraft,
  callerFor,
  countRows,
  img,
  p,
  readyImage,
  refused,
  t,
} from '../../../../test/publish'
import { createMemoryStorage } from '../../../testing/storage'
import { cleanupAssets } from '../../../usecases/asset/cleanup'

/**
 * Rollback mode. Each test makes a trigger that raises at one step of publish, inside the test's
 * own transaction: the trigger is rolled back with it when the test ends, whatever its outcome, so
 * no other test or file ever sees it. Publish runs in a savepoint of that transaction; the raise
 * rolls the savepoint back, and the test then reads what publish left: nothing.
 */

const STEPS = [
  ['the post insert', 'BEFORE INSERT ON posts'],
  ['the tags insert', 'BEFORE INSERT ON tags'],
  ['the post_tags insert', 'BEFORE INSERT ON post_tags'],
  ['the image update', 'BEFORE UPDATE ON assets'],
  ['the draft delete', 'BEFORE DELETE ON drafts'],
] as const

async function failAt(tx: DatabaseSession, when: string) {
  const name = `test_publish_fail_${ulid().toLowerCase()}`
  await tx.execute(
    sql.raw(`
      CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'publish step refused by the test'; END $$;
      CREATE TRIGGER ${name} ${when} FOR EACH ROW EXECUTE FUNCTION ${name}();`),
  )
}

describe('post.publish is all or nothing', () => {
  test.for(STEPS)(
    'a failure at %s leaves no post, no new tag, and the draft and its images as they were',
    async ([, when], { tx }) => {
      const newTag = `zatomic-${ulid().toLowerCase()}`
      const { user, draft } = await articleDraft(tx, { tags: [newTag] })
      const cover = await readyImage(tx, user.id, draft.id)
      const inBody = await readyImage(tx, user.id, draft.id)
      await tx.execute(sql`
      UPDATE drafts SET cover_asset_id = ${cover.id},
        body = ${JSON.stringify([p(t('x')), img(inBody.id)])}::jsonb
      WHERE id = ${draft.id}`)
      const before = await new DraftRepository(tx).findOwned(draft.id, user.id)
      await failAt(tx, when)

      const answer = await refused(
        (await callerFor(tx, user)).post.publish({ draftId: draft.id, revision: 1 }),
      )

      expect(answer.code).toBe('INTERNAL_SERVER_ERROR')
      expect(await countRows(tx, 'posts', sql`draft_id = ${draft.id}`)).toBe(0)
      expect(await countRows(tx, 'tags', sql`slug = ${newTag}`)).toBe(0)
      expect(await new DraftRepository(tx).findOwned(draft.id, user.id)).toEqual(before)
      const assets = await tx.execute<{
        id: string
        post_id: string | null
        draft_id: string | null
      }>(sql`SELECT id, post_id, draft_id FROM assets WHERE id IN (${cover.id}, ${inBody.id})`)
      expect(assets).toHaveLength(2)
      for (const asset of assets) expect(asset).toMatchObject({ post_id: null, draft_id: draft.id })
    },
  )
})

describe('post.publish and the image cleanup', () => {
  test('an image taken out of the draft before publish loses its draft, and the cleanup removes it', async ({
    tx,
  }) => {
    const { user, draft } = await articleDraft(tx)
    const kept = await readyImage(tx, user.id, draft.id)
    const removed = await readyImage(tx, user.id, draft.id)
    await tx.execute(sql`
      UPDATE drafts SET body = ${JSON.stringify([p(t('x')), img(kept.id)])}::jsonb WHERE id = ${draft.id}`)
    // Old enough for the cleanup to look at.
    await tx.execute(
      sql`UPDATE assets SET created_at = now() - interval '30 days' WHERE id IN (${kept.id}, ${removed.id})`,
    )

    const answer = await (
      await callerFor(tx, user)
    ).post.publish({ draftId: draft.id, revision: 1 })

    const rows = await tx.execute<{ id: string; post_id: string | null; draft_id: string | null }>(
      sql`SELECT id, post_id, draft_id FROM assets WHERE id IN (${kept.id}, ${removed.id}) ORDER BY id`,
    )
    expect(Object.fromEntries(rows.map((row) => [row.id, row]))).toEqual({
      [kept.id]: { id: kept.id, post_id: answer.post.id, draft_id: null },
      [removed.id]: { id: removed.id, post_id: null, draft_id: null },
    })
    await cleanupAssets({ assets: new AssetRepository(tx), storage: createMemoryStorage() })
    const left = await tx.execute<{ id: string }>(
      sql`SELECT id FROM assets WHERE id IN (${kept.id}, ${removed.id})`,
    )
    expect(left.map((row) => row.id)).toEqual([kept.id])
  })
})
