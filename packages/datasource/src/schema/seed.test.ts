import { readFile } from 'node:fs/promises'

import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { sql } from '../drizzle'
import { ID } from '../entities/base'
import { insertSpace } from '../testing'
import type { DatabaseSession } from '../type'

/** Product copy: the spaces an author chooses from, in the order the chooser shows them. */
const SEEDED_SPACES = [
  { slug: 'tech', name: 'Tech' },
  { slug: 'food', name: 'Food' },
  { slug: 'diy', name: 'DIY' },
  { slug: 'productivity', name: 'Productivity' },
  { slug: 'home', name: 'Home' },
  { slug: 'life', name: 'Life' },
  { slug: 'maths-and-science', name: 'Maths & Science' },
]

const STARTER_TAGS = [
  'cooking',
  'diy',
  'focus',
  'git',
  'keyboard',
  'maths',
  'productivity',
  'shortcuts',
  'terminal',
  'vscode',
]

const SEED_FILE = new URL('../../../../drizzle/0006_seed_spaces_and_tags.sql', import.meta.url)

/** Runs the seed migration's statements again, as the migrator would. */
async function runSeedAgain(db: DatabaseSession) {
  const text = await readFile(SEED_FILE, 'utf8')
  for (const statement of text.split('--> statement-breakpoint')) {
    await db.execute(sql.raw(statement))
  }
}

async function spaceRows(db: DatabaseSession) {
  return db.execute<{ id: string; slug: string; name: string; description: string }>(
    sql`SELECT id, slug, name, description FROM spaces ORDER BY id`,
  )
}

async function tagRows(db: DatabaseSession) {
  return db.execute<{ id: string; slug: string; name: string }>(
    sql`SELECT id, slug, name FROM tags ORDER BY slug`,
  )
}

describe('the seed migration', () => {
  test('leaves the seven spaces, in the chooser order, with empty descriptions', async ({ tx }) => {
    const rows = await spaceRows(tx)

    expect(rows.map(({ slug, name }) => ({ slug, name }))).toEqual(SEEDED_SPACES)
    expect(rows.every((row) => row.description === '')).toBe(true)
  })

  test('leaves the ten starter tags, each named as its slug', async ({ tx }) => {
    const rows = await tagRows(tx)

    expect(rows.map((row) => row.slug)).toEqual(STARTER_TAGS)
    expect(rows.every((row) => row.name === row.slug)).toBe(true)
  })

  test('gives every row an id the app accepts', async ({ tx }) => {
    const ids = [...(await spaceRows(tx)), ...(await tagRows(tx))].map((row) => row.id)

    expect(ids).toHaveLength(17)
    for (const id of ids) expect(ID.safeParse(id).success, id).toBe(true)
  })

  test('inserts nothing when it runs again', async ({ tx }) => {
    const spaces = await spaceRows(tx)
    const tags = await tagRows(tx)

    await runSeedAgain(tx)

    expect(await spaceRows(tx)).toEqual(spaces)
    expect(await tagRows(tx)).toEqual(tags)
  })

  test('keeps a row that already holds a seeded slug, and fills in what is missing', async ({
    tx,
  }) => {
    await tx.execute(sql`DELETE FROM spaces WHERE slug IN ('tech', 'food')`)
    const replacement = await insertSpace(tx, { slug: 'tech', name: 'Technology' })

    await runSeedAgain(tx)

    const rows = await spaceRows(tx)
    expect(rows).toHaveLength(7)
    expect(rows.find((row) => row.slug === 'tech')).toMatchObject({
      id: replacement.id,
      name: 'Technology',
    })
    expect(rows.find((row) => row.slug === 'food')).toMatchObject({ name: 'Food' })
  })
})
