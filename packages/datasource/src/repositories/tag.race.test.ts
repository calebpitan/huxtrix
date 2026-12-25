import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { sql } from '../drizzle'
import { ulid } from '../schema'
import type { Database } from '../type'
import { TagRepository } from './tag'

/**
 * Commit mode: each `db.transaction` runs on its own pooled connection, so they race for real, and
 * what they write stays. Each test makes its own slugs from a fresh ULID, so no other test reads
 * or blocks on them.
 */

const RACE_TIMEOUT = 15_000

async function backendPid(session: Pick<Database, 'execute'>) {
  const [row] = await session.execute<{ pid: number }>(sql`SELECT pg_backend_pid() AS pid`)
  if (!row) throw new Error('no backend pid')
  return row.pid
}

/** Resolves once a session is blocked by `holder`, polling every 5 ms, up to 1,000 times. */
async function untilBlockedBy(db: Database, holder: Pick<Database, 'execute'>) {
  const pid = await backendPid(holder)
  for (let attempt = 0; attempt < 1_000; attempt++) {
    const [row] = await db.execute<{ blocked: number }>(sql`
      SELECT count(*)::int AS blocked FROM pg_stat_activity
      WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`)
    if ((row?.blocked ?? 0) > 0) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`no session became blocked by ${pid}`)
}

async function tagCount(db: Database, slugs: string[]) {
  const [row] = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM tags WHERE slug IN (${sql.join(
      slugs.map((slug) => sql`${slug}`),
      sql`, `,
    )})`,
  )
  return row?.n ?? 0
}

describe('TagRepository.ensure: concurrent publishes', { timeout: RACE_TIMEOUT }, () => {
  test('takes the slugs in byte order: waiting on the first, it holds none of the rest', async ({
    db,
  }) => {
    const key = ulid().toLowerCase()
    const [first, last] = [`za-${key}`, `zb-${key}`]
    let waiting: Promise<unknown> | undefined

    await db.transaction(async (a) => {
      await new TagRepository(a).ensure([first])
      // Typed last first: sorted, it asks for `first`, which `a` holds, and waits there.
      waiting = db.transaction((b) => new TagRepository(b).ensure([last, first]))
      await untilBlockedBy(db, a)

      // So `last` is free: a third publish takes it at once. Unsorted, the waiting one would hold
      // it, and this one would wait out its lock timeout and fail.
      await db.transaction(async (c) => {
        await c.execute(sql`SET LOCAL lock_timeout = '2s'`)
        await new TagRepository(c).ensure([last])
      })
    })

    const tags = (await waiting) as { slug: string }[]
    expect(tags.map((tag) => tag.slug)).toEqual([last, first])
    expect(await tagCount(db, [first, last])).toBe(2)
  })

  test('two publishes of the same new tags, typed in opposite orders: both finish, one row each', async ({
    db,
  }) => {
    const key = ulid().toLowerCase()
    const slugs = [`zc-${key}`, `zd-${key}`, `ze-${key}`]
    let second: Promise<{ id: string; slug: string }[]> | undefined

    const first = await db.transaction(async (a) => {
      const tags = await new TagRepository(a).ensure(slugs)
      second = db.transaction((b) => new TagRepository(b).ensure([...slugs].reverse()))
      await untilBlockedBy(db, a)
      return tags
    })

    const other = await second!
    expect(other.map((tag) => tag.slug)).toEqual([...slugs].reverse())
    expect(new Set(other.map((tag) => tag.id))).toEqual(new Set(first.map((tag) => tag.id)))
    expect(await tagCount(db, slugs)).toBe(3)
  })
})
