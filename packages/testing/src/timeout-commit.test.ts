// What a commit-mode test that times out before it starts leaves behind (#88). Its own file: the
// first test of a file is the one that pays for creating the file's database, and it must time out
// there.
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import { afterEach, expect } from 'vitest'

import { createDatabaseTest } from './fixtures'

const test = createDatabaseTest({
  open: (url) => drizzle(url),
  close: (db) => db.$client.end(),
})

// `test.fails` clears the errors of a test that failed as expected, after the test's hooks have
// run, so the error each test ended with is read here.
const errors = new Map<string, string | undefined>()
afterEach(({ task }) => {
  errors.set(task.name, task.result?.errors?.[0]?.name)
})

/** Whether the timed-out body ran. A body that runs after its test timed out is the defect. */
let ran = false

const G2 = 'g2: times out while the file database is created'

test.fails(G2, { timeout: 1 }, async ({ db }) => {
  ran = true
  await db.execute(
    sql`INSERT INTO users (id, email) VALUES ('01JZ00000000000000000000G2', 'g2@example.test')`,
  )
})

test(
  'g2: the late body never ran, and wrote no row',
  // It waits for the file's database like any test, so it gets room for a busy machine.
  { timeout: 30_000 },
  async ({ db }) => {
    expect(errors.get(G2)).toBe('TestTimeoutError')
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve))
    const [row] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM users`)

    expect(ran).toBe(false)
    expect(row?.n).toBe(0)
  },
)
