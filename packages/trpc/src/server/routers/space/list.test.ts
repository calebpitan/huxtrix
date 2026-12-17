import { sql } from '@hux/datasource'
import { insertSpace, insertUser } from '@hux/datasource/testing'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../../../test/database'
import {
  createTestCaller,
  fetchTRPC,
  readTRPCResponse,
  testSession,
  trpcQueryRequest,
} from '../../../testing'

/** Product copy: the spaces an author chooses from, in the order the chooser shows them. */
const SEEDED = [
  { slug: 'tech', name: 'Tech' },
  { slug: 'food', name: 'Food' },
  { slug: 'diy', name: 'DIY' },
  { slug: 'productivity', name: 'Productivity' },
  { slug: 'home', name: 'Home' },
  { slug: 'life', name: 'Life' },
  { slug: 'maths-and-science', name: 'Maths & Science' },
]

describe('space.list', () => {
  test('signed out, lists the seven spaces in order, each with four keys', async ({ tx }) => {
    const { caller, dispose } = await createTestCaller({ db: tx, session: null })
    onTestFinished(dispose)

    const spaces = await caller.space.list()

    expect(spaces.map(({ slug, name }) => ({ slug, name }))).toEqual(SEEDED)
    for (const space of spaces) {
      expect(Object.keys(space).sort()).toEqual(['description', 'id', 'name', 'slug'])
    }
  })

  test('signed in, lists the same spaces', async ({ tx }) => {
    const user = await insertUser(tx)
    const { caller, dispose } = await createTestCaller({ db: tx, session: testSession(user) })
    onTestFinished(dispose)

    expect((await caller.space.list()).map((space) => space.slug)).toEqual(
      SEEDED.map((space) => space.slug),
    )
  })

  test('leaves out a soft-deleted space', async ({ tx }) => {
    await tx.execute(sql`UPDATE spaces SET deleted_at = now() WHERE slug = 'home'`)
    const { caller, dispose } = await createTestCaller({ db: tx, session: null })
    onTestFinished(dispose)

    expect((await caller.space.list()).map((space) => space.slug)).not.toContain('home')
  })

  test('returns at most 100 spaces', async ({ tx }) => {
    for (let i = 0; i < 120; i++) await insertSpace(tx)
    const { caller, dispose } = await createTestCaller({ db: tx, session: null })
    onTestFinished(dispose)

    const spaces = await caller.space.list()

    expect(spaces).toHaveLength(100)
    expect(spaces.slice(0, 7).map((space) => space.slug)).toEqual(SEEDED.map((s) => s.slug))
  })

  test('over HTTP, a signed-out GET answers 200 with only the four keys', async ({ db }) => {
    const read = await readTRPCResponse(
      await fetchTRPC(trpcQueryRequest('space.list'), { db, session: null }),
    )

    expect(read.status).toBe(200)
    const [result] = read.results
    expect(result?.ok).toBe(true)
    if (!result?.ok) return
    expect(result.data).toHaveLength(7)
    expect(read.text).not.toContain('createdAt')
    expect(read.text).not.toContain('deletedAt')
  })
})
