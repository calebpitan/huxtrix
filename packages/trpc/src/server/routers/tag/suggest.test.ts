import { insertTags } from '@hux/datasource/testing'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../../../test/database'
import { type TestDatabaseHandle, createTestCaller, fetchTRPC } from '../../../testing'
import { readTRPCResponse, trpcQueryRequest } from '../../../testing'

async function signedOutCaller(db: TestDatabaseHandle) {
  const { caller, dispose } = await createTestCaller({ db, session: null })
  onTestFinished(dispose)
  return caller
}

describe('tag.suggest', () => {
  test('signed out, suggests the catalog tags that start with the text, slug and name only', async ({
    tx,
  }) => {
    const caller = await signedOutCaller(tx)

    const tags = await caller.tag.suggest({ query: 'g' })

    expect(tags).toEqual([{ slug: 'git', name: 'git' }])
    expect(Object.keys(tags[0] ?? {}).sort()).toEqual(['name', 'slug'])
  })

  test('normalizes the text with the tag rule first', async ({ tx }) => {
    const caller = await signedOutCaller(tx)

    const spaced = await caller.tag.suggest({ query: '  GIT ' })
    expect(spaced).toEqual(await caller.tag.suggest({ query: 'git' }))
    expect(spaced).toEqual([{ slug: 'git', name: 'git' }])
    expect(await caller.tag.suggest({ query: '#Productiv' })).toEqual([
      { slug: 'productivity', name: 'productivity' },
    ])
  })

  test.for(['', '   ', '#', '%', '_', '...'])(
    'suggests nothing for %j, which holds no tag',
    async (query, { tx }) => {
      const caller = await signedOutCaller(tx)
      expect(await caller.tag.suggest({ query })).toEqual([])
    },
  )

  test('returns at most 10 tags', async ({ tx }) => {
    await insertTags(
      tx,
      Array.from({ length: 15 }, (_, i) => ({ slug: `zq${String(i).padStart(2, '0')}` })),
    )
    const caller = await signedOutCaller(tx)

    const tags = await caller.tag.suggest({ query: 'zq' })

    expect(tags.map((tag) => tag.slug)).toEqual(
      Array.from({ length: 10 }, (_, i) => `zq${String(i).padStart(2, '0')}`),
    )
  })

  test('accepts 64 characters of text', async ({ tx }) => {
    const caller = await signedOutCaller(tx)
    await expect(caller.tag.suggest({ query: 'g'.repeat(64) })).resolves.toEqual([])
  })

  test.for([
    ['a 65-character query', { query: 'g'.repeat(65) }],
    ['no query', {}],
    ['a numeric query', { query: 42 }],
    ['no input', undefined],
  ] as const)('refuses %s as BAD_REQUEST', async ([, input], { tx }) => {
    const caller = await signedOutCaller(tx)
    // The input is wrong on purpose; the procedure's schema is what refuses it.
    const call = caller.tag.suggest(input as unknown as { query: string })
    await expect(call).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  test('over HTTP, a signed-out GET answers 200', async ({ db }) => {
    const read = await readTRPCResponse(
      await fetchTRPC(trpcQueryRequest('tag.suggest', { query: 'vs' }), { db, session: null }),
    )

    expect(read.status).toBe(200)
    expect(read.results).toEqual([{ ok: true, data: [{ slug: 'vscode', name: 'vscode' }] }])
  })
})
