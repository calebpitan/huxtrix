import { describe, expect } from 'vitest'

import { test } from '../../test/database'
import { CHECK_VIOLATION, UNIQUE_VIOLATION, expectRefused } from '../../test/errors'
import { insertSpace } from '../testing'
import { SpaceRepository } from './space'

describe('SpaceRepository.listAll', () => {
  test('lists spaces in id order', async ({ tx }) => {
    const second = await insertSpace(tx, { id: '01KCZZZZZZZZZZZZZZZZZZZZZ2', slug: 'second' })
    const first = await insertSpace(tx, { id: '01KCZZZZZZZZZZZZZZZZZZZZZ1', slug: 'first' })

    const ids = (await new SpaceRepository(tx).listAll({ limit: 100 })).map((space) => space.id)

    expect(ids).toEqual([...ids].sort())
    expect(ids.indexOf(first.id)).toBeLessThan(ids.indexOf(second.id))
  })

  test('omits a soft-deleted space', async ({ tx }) => {
    const kept = await insertSpace(tx)
    const deleted = await insertSpace(tx, { deletedAt: new Date('2026-01-01T00:00:00Z') })

    const ids = (await new SpaceRepository(tx).listAll({ limit: 100 })).map((space) => space.id)

    expect(ids).toContain(kept.id)
    expect(ids).not.toContain(deleted.id)
  })

  test('returns at most `limit` spaces', async ({ tx }) => {
    await insertSpace(tx)
    await insertSpace(tx)
    await insertSpace(tx)

    expect(await new SpaceRepository(tx).listAll({ limit: 2 })).toHaveLength(2)
  })

  test('maps a row to the entity', async ({ tx }) => {
    const row = await insertSpace(tx, { slug: 'woodwork', name: 'Woodwork', description: 'Wood.' })

    const [space] = (await new SpaceRepository(tx).listAll({ limit: 100 })).filter(
      (item) => item.id === row.id,
    )

    expect(space).toEqual({
      id: row.id,
      slug: 'woodwork',
      name: 'Woodwork',
      description: 'Wood.',
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: null,
    })
  })
})

describe('SpaceRepository.findBySlug', () => {
  test('finds a space by its slug', async ({ tx }) => {
    const row = await insertSpace(tx, { slug: 'woodwork' })

    expect((await new SpaceRepository(tx).findBySlug('woodwork'))?.id).toBe(row.id)
  })

  test('is undefined for a slug no space has', async ({ tx }) => {
    expect(await new SpaceRepository(tx).findBySlug('no-such-space')).toBeUndefined()
  })
})

describe('the spaces table refuses', () => {
  test('a second space with an existing slug', async ({ tx }) => {
    await insertSpace(tx, { slug: 'woodwork' })

    await expectRefused(
      tx.transaction((sp) => insertSpace(sp, { slug: 'woodwork' })),
      UNIQUE_VIOLATION,
      'uq_spaces_slug',
    )
  })

  test('an existing slug even when the first space is soft-deleted', async ({ tx }) => {
    await insertSpace(tx, { slug: 'woodwork', deletedAt: new Date('2026-01-01T00:00:00Z') })

    await expectRefused(
      tx.transaction((sp) => insertSpace(sp, { slug: 'woodwork' })),
      UNIQUE_VIOLATION,
      'uq_spaces_slug',
    )
  })

  test.for([
    'Tech',
    'a b',
    '-tech',
    'tech-',
    'tech--talk',
    'maths_and_science',
    '',
    'x'.repeat(65),
  ])('the slug %j, which is not a URL slug', async (slug, { tx }) => {
    await expectRefused(
      tx.transaction((sp) => insertSpace(sp, { slug })),
      CHECK_VIOLATION,
      'ck_spaces_slug_shape',
    )
  })

  test.for(['', '   ', 'x'.repeat(65)])('the name %j', async (name, { tx }) => {
    await expectRefused(
      tx.transaction((sp) => insertSpace(sp, { name })),
      CHECK_VIOLATION,
      'ck_spaces_name_length',
    )
  })

  test('a description over 500 characters', async ({ tx }) => {
    await expectRefused(
      tx.transaction((sp) => insertSpace(sp, { description: 'x'.repeat(501) })),
      CHECK_VIOLATION,
      'ck_spaces_description_length',
    )
  })
})
