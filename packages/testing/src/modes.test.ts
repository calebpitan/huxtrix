import { randomUUID } from 'node:crypto'

import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { expect } from 'vitest'

import { withRollback } from './database'
import { createDatabaseTest } from './fixtures'
import { SeedRestoreError, restoreSeedRows } from './seed'

const test = createDatabaseTest({
  open: (url) => drizzle(url),
  close: (db) => db.$client.end(),
})

type Executor = Pick<ReturnType<typeof drizzle>, 'execute'>

const ID = '01JZ0000000000000000000001'

async function insertUser(db: Executor) {
  await db.execute(sql`INSERT INTO users (id, email) VALUES (${ID}, 'mode@example.test')`)
}

async function countUsers(db: Executor) {
  const [row] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM users`)
  return row?.n
}

test('rollback mode: writes are visible inside the transaction and gone after it', async ({
  database,
}) => {
  const inside = await withRollback(database.db, async (tx) => {
    await insertUser(tx)
    return countUsers(tx)
  })

  expect(inside).toBe(1)
  expect(await countUsers(database.db)).toBe(0)
})

test('rollback mode: the tx fixture is not seen from another connection', async ({
  tx,
  database,
}) => {
  await insertUser(tx)

  expect(await countUsers(tx)).toBe(1)
  expect(await countUsers(database.db)).toBe(0)
})

test('commit mode: writes commit, and truncate removes them', async ({ db, database }) => {
  await insertUser(db)

  const other = postgres(database.handle.url, { max: 1 })
  try {
    const [row] = await other<{ n: number }[]>`SELECT count(*)::int AS n FROM users`
    expect(row?.n).toBe(1)
  } finally {
    await other.end()
  }

  await database.handle.truncate()
  expect(await countUsers(db)).toBe(0)
})

async function seededSpaceSlugs(db: Executor) {
  const rows = await db.execute<{ slug: string }>(sql`SELECT slug FROM spaces ORDER BY id`)
  return rows.map((row) => row.slug)
}

test('commit mode: truncate puts back the rows the migrations seeded', async ({ db, database }) => {
  const seeded = await seededSpaceSlugs(db)
  expect(seeded).toHaveLength(7)

  await db.execute(sql`DELETE FROM spaces WHERE slug = 'tech'`)
  await db.execute(sql`UPDATE spaces SET name = 'Changed' WHERE slug = 'food'`)
  await insertUser(db)

  await database.handle.truncate()

  expect(await seededSpaceSlugs(db)).toEqual(seeded)
  const [food] = await db.execute<{ name: string }>(
    sql`SELECT name FROM spaces WHERE slug = 'food'`,
  )
  expect(food?.name).toBe('Food')
  expect(await countUsers(db)).toBe(0)
})

test('commit mode: the next test starts from the seeded rows', async ({ db }) => {
  expect(await seededSpaceSlugs(db)).toHaveLength(7)
  const [tags] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM tags`)
  expect(tags?.n).toBe(10)
})

test('the restore names the cause when the database user is not a superuser', async ({
  database,
}) => {
  const role = `hux_limited_${randomUUID().replaceAll('-', '')}`
  await database.db.execute(sql.raw(`CREATE ROLE ${role} LOGIN PASSWORD 'limited'`))
  const url = new URL(database.handle.url)
  url.username = role
  url.password = 'limited'
  const limited = postgres(url.toString(), { max: 1, onnotice: () => undefined })

  try {
    const failure: unknown = await limited
      .begin((tx) => restoreSeedRows(tx, ['spaces']))
      .then(
        () => undefined,
        (reason: unknown) => reason,
      )
    expect(failure).toBeInstanceOf(SeedRestoreError)
    expect(String(failure)).toContain('needs a superuser')
  } finally {
    await limited.end()
    await database.db.execute(sql.raw(`DROP ROLE ${role}`))
  }
})
