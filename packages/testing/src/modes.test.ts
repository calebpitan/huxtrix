import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { expect } from 'vitest'

import { withRollback } from './database'
import { createDatabaseTest } from './fixtures'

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

test('commit mode: writes commit, and truncate empties the tables', async ({ db, database }) => {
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
