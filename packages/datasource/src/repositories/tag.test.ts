import { TAG_MAX_LENGTH, normalizeTag } from '@hux/content'

import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { CHECK_VIOLATION, UNIQUE_VIOLATION, expectRefused } from '../../test/errors'
import { sql } from '../drizzle'
import { TAG_SLUG_MAX_LENGTH, TagModel, ulid } from '../schema'
import { insertTag, insertTags } from '../testing'
import { TagRepository } from './tag'

const slugsOf = (tags: ReadonlyArray<{ slug: string }>) => tags.map((tag) => tag.slug)

describe('TagRepository.suggest', () => {
  test('returns the tags whose slug starts with the prefix', async ({ tx }) => {
    await insertTags(tx, [
      { slug: 'zgit' },
      { slug: 'zgithub' },
      { slug: 'zgo' },
      { slug: 'xzgit' },
    ])

    expect(slugsOf(await new TagRepository(tx).suggest('zgi', 10))).toEqual(['zgit', 'zgithub'])
  })

  test('orders by byte order and stops at the limit', async ({ tx }) => {
    const slugs = Array.from({ length: 15 }, (_, i) => `zga${String(i).padStart(2, '0')}`)
    await insertTags(
      tx,
      [...slugs].reverse().map((slug) => ({ slug })),
    )

    expect(slugsOf(await new TagRepository(tx).suggest('zga', 10))).toEqual(slugs.slice(0, 10))
  })

  test('puts the exact match first', async ({ tx }) => {
    await insertTag(tx, { slug: 'zreact-native' })
    await insertTag(tx, { slug: 'zreact' })
    await insertTag(tx, { slug: 'zreact.js' })

    expect(slugsOf(await new TagRepository(tx).suggest('zreact', 10))).toEqual([
      'zreact',
      'zreact-native',
      'zreact.js',
    ])
  })

  test('omits a soft-deleted tag', async ({ tx }) => {
    await insertTag(tx, { slug: 'zkept' })
    await insertTag(tx, { slug: 'zkeptgone', deletedAt: new Date('2026-01-01T00:00:00Z') })

    expect(slugsOf(await new TagRepository(tx).suggest('zkept', 10))).toEqual(['zkept'])
  })

  test('treats % and _ as plain characters', async ({ tx }) => {
    await insertTag(tx, { slug: 'zgat' })
    await insertTag(tx, { slug: 'zg_t' })

    expect(slugsOf(await new TagRepository(tx).suggest('zg_', 10))).toEqual(['zg_t'])
    expect(await new TagRepository(tx).suggest('z%', 10)).toEqual([])
  })

  test('matches a prefix outside ASCII', async ({ tx }) => {
    await insertTag(tx, { slug: 'zcafé' })
    await insertTag(tx, { slug: 'zcafe' })

    expect(slugsOf(await new TagRepository(tx).suggest('zcafé', 10))).toEqual(['zcafé'])
  })
})

describe('TagRepository.findBySlug', () => {
  test('finds a tag by its slug, and is undefined for an unknown one', async ({ tx }) => {
    const row = await insertTag(tx, { slug: 'zfound' })
    const repo = new TagRepository(tx)

    expect((await repo.findBySlug('zfound'))?.id).toBe(row.id)
    expect(await repo.findBySlug('znot-found')).toBeUndefined()
  })
})

describe('the tags table', () => {
  test('refuses a second tag with an existing slug', async ({ tx }) => {
    await insertTag(tx, { slug: 'zdup' })

    await expectRefused(
      tx.transaction((sp) => insertTag(sp, { slug: 'zdup' })),
      UNIQUE_VIOLATION,
      'uq_tags_slug',
    )
  })

  test('upserts by slug with ON CONFLICT (slug), which #78 relies on', async ({ tx }) => {
    const first = await insertTag(tx, { slug: 'zupsert' })

    const rows = await tx
      .insert(TagModel.table)
      .values({ id: '01KCZZZZZZZZZZZZZZZZZZZZZ9', slug: 'zupsert', name: 'zupsert' })
      .onConflictDoUpdate({ target: TagModel.table.slug, set: { updatedAt: sql`now()` } })
      .returning({ id: TagModel.table.id })

    expect(rows).toEqual([{ id: first.id }])
  })

  test.for(['Git', 'vs code', 'tab\there', 'x'.repeat(TAG_SLUG_MAX_LENGTH + 1), ''])(
    'refuses the slug %j',
    async (slug, { tx }) => {
      await expectRefused(
        tx.transaction((sp) => insertTag(sp, { slug, name: 'name' })),
        CHECK_VIOLATION,
        'ck_tags_slug_shape',
      )
    },
  )

  test('stores what normalizeTag makes: non-ASCII, outside the BMP, and the longest', async ({
    tx,
  }) => {
    const samples = [
      'Café',
      'ΣΟΦΙΑ',
      'İstanbul',
      'Straße',
      '\u{10300}\u{10301}',
      `${'a'.repeat(TAG_MAX_LENGTH - 1)}\u{10300}`,
      'b'.repeat(TAG_MAX_LENGTH + 5),
      '#C#',
      'Ｃ＋＋',
    ].map(normalizeTag)

    expect(samples).not.toContain('')
    await insertTags(
      tx,
      samples.map((slug) => ({ slug })),
    )

    const stored = await tx.execute<{ slug: string; length: number }>(
      sql`SELECT slug, char_length(slug) AS length FROM tags WHERE slug IN ${samples}`,
    )
    expect(stored.map((row) => row.slug).sort()).toEqual([...samples].sort())
    expect(Math.max(...stored.map((row) => row.length))).toBe(TAG_MAX_LENGTH)
  })

  test('allows the slug length @hux/content allows', () => {
    expect(TAG_SLUG_MAX_LENGTH).toBe(TAG_MAX_LENGTH)
  })
})

interface PlanRow {
  'QUERY PLAN': string
}

// 5,000 rows: a smaller table is the harder case for the index, since a sequential scan and a sort
// get cheaper. At 100 rows Postgres picks Seq Scan and Sort, and this test fails; at 1,000 and up
// it picks the index. The doc's plan output is from a one-off run on 50,000.
describe('the suggest query on 5,000 tags', () => {
  // Commit mode: the plan is read on a connection of its own, which must see the rows.
  test('reads uq_tags_slug in order, with the prefix bound, in the custom and the generic plan', async ({
    db,
  }) => {
    await db.execute(sql`
      INSERT INTO tags (id, slug, name)
      SELECT lpad(i::text, 26, '0'), md5(i::text), md5(i::text) FROM generate_series(1, 5000) AS i
    `)
    await db.execute(sql`ANALYZE tags`)

    const query = new TagRepository(db).suggestQuery('ab', 10).toSQL()
    expect(query.params[0]).toBe('ab')

    const connection = await db.$client.reserve()
    try {
      // As the repository sends it: the same text, the prefix and its range end as parameters.
      const custom = await connection.unsafe<PlanRow[]>(
        `EXPLAIN (ANALYZE, BUFFERS) ${query.sql}`,
        query.params as Parameters<typeof connection.unsafe>[1],
      )
      // The plan Postgres caches for the statement once it stops planning per call: $1 unknown.
      const generic = await connection.unsafe<PlanRow[]>(`EXPLAIN (GENERIC_PLAN) ${query.sql}`)

      for (const rows of [custom, generic]) {
        const plan = rows.map((row) => row['QUERY PLAN']).join('\n')
        expect(plan).toContain('Index Scan using uq_tags_slug on tags')
        expect(plan).toMatch(/Index Cond: \(\(slug ~>=~ .*\) AND \(slug ~<~ .*\)\)/)
        expect(plan).not.toContain('Sort')
        expect(plan).not.toContain('Seq Scan')
      }
    } finally {
      connection.release()
    }
  })
})

describe('TagRepository.ensure', () => {
  const fresh = () => `zensure-${ulid().toLowerCase()}`

  test('makes the missing tags and answers every one in the order given', async ({ tx }) => {
    const [kept] = await insertTags(tx, [{ slug: fresh() }])
    const [a, b] = [fresh(), fresh()]
    const repo = new TagRepository(tx)

    const tags = await repo.ensure([b, kept!.slug, a])

    expect(slugsOf(tags)).toEqual([b, kept!.slug, a])
    expect(tags[1]!.id).toBe(kept!.id)
    expect(tags.map((tag) => tag.name)).toEqual([b, kept!.slug, a])
    expect(slugsOf(await repo.ensure([a, b]))).toEqual([a, b])
    const [row] = await tx.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM tags WHERE slug IN (${a}, ${b})`,
    )
    expect(row?.n).toBe(2)
  })

  test('reuses a soft-deleted tag as it is', async ({ tx }) => {
    const deletedAt = new Date('2026-01-01T00:00:00Z')
    const [gone] = await insertTags(tx, [{ slug: fresh(), deletedAt }])

    const [tag] = await new TagRepository(tx).ensure([gone!.slug])

    expect(tag).toMatchObject({ id: gone!.id, slug: gone!.slug })
    const [row] = await tx.execute<{ deleted: boolean }>(
      sql`SELECT deleted_at = ${deletedAt.toISOString()}::timestamptz AS deleted FROM tags WHERE id = ${gone!.id}`,
    )
    expect(row?.deleted).toBe(true)
  })

  test('a repeated slug is one tag, and no slugs is no statement', async ({ tx }) => {
    const a = fresh()
    expect(slugsOf(await new TagRepository(tx).ensure([a, a]))).toEqual([a])
    expect(await new TagRepository(tx).ensure([])).toEqual([])
  })
})
