import { DRAFT_BODY_MAX_BYTES, DRAFT_BODY_MAX_DEPTH, TITLE_MAX_LENGTH } from '@hux/content'
import {
  AssetRepository,
  DRAFT_LIST_LIMIT,
  type DatabaseSession,
  DraftRepository,
  sql,
  ulid,
} from '@hux/datasource'
import {
  insertAsset,
  insertDraft,
  insertPost,
  insertSpace,
  insertUser,
} from '@hux/datasource/testing'

import { describe, expect, onTestFinished, vi } from 'vitest'

import { test } from '../../../../test/database'
import { type DraftSaveInput, createTestCaller, draftSave, testSession } from '../../../testing'
import { DraftChangesInput } from '../../../usecases/draft/input'

const EMOJI = '\u{1F600}'

async function setup(tx: DatabaseSession) {
  const user = await insertUser(tx)
  const { caller, dispose } = await createTestCaller({ db: tx, session: testSession(user) })
  onTestFinished(dispose)
  const drafts = new DraftRepository(tx)
  return {
    user,
    caller,
    save: (input: DraftSaveInput) => caller.draft.save(input),
    stored: (id: string) => drafts.findOwned(id, user.id),
  }
}

/** A ready image of `ownerId`, uploaded for `draftId` unless told otherwise. */
function readyAsset(
  tx: DatabaseSession,
  ownerId: string,
  draftId: string,
  overrides: Parameters<typeof insertAsset>[2] = {},
) {
  return insertAsset(tx, ownerId, {
    status: 'ready',
    key: `i/${ulid()}.png`,
    width: 4,
    height: 3,
    draftId,
    ...overrides,
  })
}

function refusal(code: string, reason: string) {
  return { code, cause: { reason } }
}

describe('draft.save: the protocol', () => {
  test('a first save creates the draft at revision 1', async ({ tx }) => {
    const { save, stored } = await setup(tx)
    const id = ulid()

    const result = await save(draftSave(id, { changes: { title: 'Hello', type: 'post' } }))

    expect(result).toMatchObject({ status: 'saved', id, revision: 1 })
    if (result.status !== 'saved') throw new Error('expected saved')
    expect(result.savedAt).toBeInstanceOf(Date)
    expect(await stored(id)).toMatchObject({ title: 'Hello', type: 'post', revision: 1 })
  })

  test('a save id is looked at only when the base is stale: reused on the current base, it applies', async ({
    tx,
  }) => {
    const { user, save, stored } = await setup(tx)
    const draft = await insertDraft(tx, user.id)
    const saveId = ulid()

    await save(draftSave(draft.id, { baseRevision: 1, saveId, changes: { title: 'First' } }))
    const again = await save(
      draftSave(draft.id, { baseRevision: 2, saveId, changes: { title: 'Second' } }),
    )

    expect(again).toMatchObject({ status: 'saved', revision: 3 })
    expect(await stored(draft.id)).toMatchObject({ title: 'Second', revision: 3 })
  })

  test('an empty first save creates an empty draft with the defaults', async ({ tx }) => {
    const { save, stored } = await setup(tx)
    const id = ulid()

    await save(draftSave(id))

    expect(await stored(id)).toMatchObject({
      type: 'article',
      title: '',
      subtitle: '',
      body: [],
      tags: [],
      media: [],
      spaceId: null,
      coverAssetId: null,
      visibility: 'everyone',
      rewardsEnabled: true,
    })
  })

  test('a save on the current revision applies its change, keeps the rest, returns the next revision', async ({
    tx,
  }) => {
    const { user, save, stored } = await setup(tx)
    const body = [{ type: 'p', children: [{ text: 'kept' }] }]
    const draft = await insertDraft(tx, user.id, {
      title: 'Old',
      subtitle: 'Sub',
      body,
      tags: ['a'],
    })

    const result = await save(draftSave(draft.id, { baseRevision: 1, changes: { title: 'New' } }))

    expect(result).toMatchObject({ status: 'saved', revision: 2 })
    expect(await stored(draft.id)).toMatchObject({
      title: 'New',
      subtitle: 'Sub',
      body,
      tags: ['a'],
      revision: 2,
    })
  })

  test("a save on an older revision changes nothing and answers with the server's copy", async ({
    tx,
  }) => {
    const { user, save, stored } = await setup(tx)
    const draft = await insertDraft(tx, user.id, { title: 'Server', revision: 3 })

    const result = await save(draftSave(draft.id, { baseRevision: 2, changes: { title: 'Mine' } }))

    expect(result).toMatchObject({
      status: 'conflict',
      draft: { id: draft.id, title: 'Server', revision: 3 },
    })
    if (result.status !== 'conflict') throw new Error('expected a conflict')
    expect(result.draft).not.toHaveProperty('lastSaveId')
    expect((await stored(draft.id))?.title).toBe('Server')
  })

  test('a repeated first save answers the first result and creates one row', async ({ tx }) => {
    const { save } = await setup(tx)
    const input = draftSave(ulid(), { changes: { title: 'Once' } })

    const first = await save(input)
    const again = await save(input)

    expect(again).toEqual(first)
    const [row] = await tx.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM drafts WHERE id = ${input.id}`,
    )
    expect(row?.n).toBe(1)
  })

  test('a repeated later save answers the first result and raises the revision once', async ({
    tx,
  }) => {
    const { user, save, stored } = await setup(tx)
    const draft = await insertDraft(tx, user.id)
    const input = draftSave(draft.id, { baseRevision: 1, changes: { title: 'Twice' } })

    const first = await save(input)
    const again = await save(input)

    expect(again).toEqual(first)
    expect((await stored(draft.id))?.revision).toBe(2)
  })

  test('the type can change on any later save', async ({ tx }) => {
    const { save, stored } = await setup(tx)
    const id = ulid()
    await save(draftSave(id, { changes: { type: 'post' } }))
    await save(draftSave(id, { baseRevision: 1, changes: { type: 'article' } }))
    expect((await stored(id))?.type).toBe('article')
    await save(draftSave(id, { baseRevision: 2, changes: { type: 'post' } }))
    expect((await stored(id))?.type).toBe('post')
  })

  test('body_format is the current format when a body is saved, untouched otherwise', async ({
    tx,
  }) => {
    const { user, save, stored } = await setup(tx)
    const draft = await insertDraft(tx, user.id, { bodyFormat: 3 })

    await save(draftSave(draft.id, { baseRevision: 1, changes: { title: 'x' } }))
    expect((await stored(draft.id))?.bodyFormat).toBe(3)

    await save(draftSave(draft.id, { baseRevision: 2, changes: { body: [] } }))
    expect((await stored(draft.id))?.bodyFormat).toBe(1)
  })

  test.for([0, 1])(
    'a save at base %i on a draft the caller published answers draft-published',
    async (baseRevision, { tx }) => {
      const { user, save, stored } = await setup(tx)
      const id = ulid()
      await insertPost(tx, user.id, { draftId: id })

      await expect(save(draftSave(id, { baseRevision }))).rejects.toMatchObject(
        refusal('NOT_FOUND', 'draft-published'),
      )
      expect(await stored(id)).toBeUndefined()
    },
  )

  test('a later save on a draft that no longer exists answers draft-not-found', async ({ tx }) => {
    const { save } = await setup(tx)
    await expect(save(draftSave(ulid(), { baseRevision: 4 }))).rejects.toMatchObject(
      refusal('NOT_FOUND', 'draft-not-found'),
    )
  })
})

describe('draft.save: every key of changes', () => {
  type Changes = Required<NonNullable<DraftSaveInput['changes']>>

  test('each key the input allows is written and read back; a later save of one key keeps the rest', async ({
    tx,
  }) => {
    const { user, caller, save } = await setup(tx)
    const draft = await insertDraft(tx, user.id)
    const space = await insertSpace(tx)
    const cover = await readyAsset(tx, user.id, draft.id)
    const photo = await readyAsset(tx, user.id, draft.id)
    const before = await caller.draft.get({ id: draft.id })
    if (before.status !== 'draft') throw new Error('expected the draft')

    // Typed as every key, so a key added to the schema must be added here to compile.
    const changes: Changes = {
      type: 'post',
      title: 'Every key',
      subtitle: 'All of them',
      body: [{ type: 'p', children: [{ text: 'Hello' }] }],
      spaceId: space.id,
      coverAssetId: cover.id,
      media: [photo.id],
      tags: ['one', 'two'],
      visibility: 'space',
      rewardsEnabled: !before.draft.rewardsEnabled,
    }
    // And checked at run time against the schema itself.
    expect(Object.keys(changes).sort()).toEqual(Object.keys(DraftChangesInput.shape).sort())
    for (const key of Object.keys(changes) as (keyof Changes)[]) {
      expect(before.draft[key], `${key} must differ from the stored value`).not.toEqual(
        changes[key],
      )
    }

    await save(draftSave(draft.id, { baseRevision: 1, changes }))
    const after = await caller.draft.get({ id: draft.id })
    if (after.status !== 'draft') throw new Error('expected the draft')
    for (const key of Object.keys(changes) as (keyof Changes)[]) {
      expect(after.draft[key], key).toEqual(changes[key])
    }

    await save(draftSave(draft.id, { baseRevision: 2, changes: { title: 'Only the title' } }))
    const later = await caller.draft.get({ id: draft.id })
    if (later.status !== 'draft') throw new Error('expected the draft')
    expect(later.draft).toEqual({
      ...after.draft,
      title: 'Only the title',
      revision: 3,
      updatedAt: later.draft.updatedAt,
    })
  })
})

describe('draft.save: text is stored clean', () => {
  test('a NUL in a title, subtitle, tag, body string and body key is saved without it', async ({
    tx,
  }) => {
    const { save, stored } = await setup(tx)
    const id = ulid()

    await save(
      draftSave(id, {
        changes: {
          title: 'Ti\u0000tle',
          subtitle: 'Sub\u0000',
          tags: ['n\u0000ode'],
          body: [{ type: 'p', ['te\u0000xt']: 'a\u0000b' }],
        },
      }),
    )

    expect(await stored(id)).toMatchObject({
      title: 'Title',
      subtitle: 'Sub',
      tags: ['node'],
      body: [{ type: 'p', text: 'ab' }],
    })
  })

  test(`a title of ${TITLE_MAX_LENGTH} emoji is accepted and counted as ${TITLE_MAX_LENGTH}`, async ({
    tx,
  }) => {
    const { save } = await setup(tx)
    const id = ulid()

    await save(draftSave(id, { changes: { title: EMOJI.repeat(TITLE_MAX_LENGTH) } }))

    const [row] = await tx.execute<{ n: number }>(
      sql`SELECT char_length(title)::int AS n FROM drafts WHERE id = ${id}`,
    )
    expect(row?.n).toBe(TITLE_MAX_LENGTH)
  })

  test('a lone surrogate is stored as U+FFFD, and counts as one', async ({ tx }) => {
    const { save, stored } = await setup(tx)
    const id = ulid()
    const title = `${EMOJI.repeat(TITLE_MAX_LENGTH - 1)}\uD83D`

    await save(draftSave(id, { changes: { title, body: [{ text: 'x\uDE00' }] } }))

    expect(await stored(id)).toMatchObject({
      title: `${EMOJI.repeat(TITLE_MAX_LENGTH - 1)}\uFFFD`,
      body: [{ text: 'x\uFFFD' }],
    })
  })

  test('tags are normalized, emptied ones dropped and repeats removed, in order', async ({
    tx,
  }) => {
    const { save, stored } = await setup(tx)
    const id = ulid()

    await save(draftSave(id, { changes: { tags: [' GIT ', 'git', '#', 'Node.js'] } }))

    expect((await stored(id))?.tags).toEqual(['git', 'node.js'])
  })

  test('a __proto__ key in the body is dropped at depth 1 and deeper', async ({ tx }) => {
    const { save, stored } = await setup(tx)
    const id = ulid()
    const body = JSON.parse(
      '[{"__proto__":{"x":1},"type":"p","children":[{"__proto__":{"y":1},"text":"t"}]}]',
    ) as DraftSaveInput['changes']['body']

    await save(draftSave(id, { changes: { body } }))

    const draft = await stored(id)
    expect(draft?.body).toEqual([{ type: 'p', children: [{ text: 't' }] }])
    expect(Object.getPrototypeOf(draft?.body[0])).toBe(Object.prototype)
    expect(Object.prototype).not.toHaveProperty('x')
    expect(Object.prototype).not.toHaveProperty('y')
  })
})

describe('draft.save: refusals', () => {
  const sixTags = ['a', 'b', 'c', 'd', 'e', 'f']

  test.for([
    ['six tags', { changes: { tags: sixTags } }],
    ['an unknown type', { changes: { type: 'poem' } }],
    ['an unknown key in changes', { changes: { revision: 9 } }],
    ['a body format', { changes: { bodyFormat: 2 } }],
    ['an author id', { authorId: ulid() }],
    ['a base of -1', { baseRevision: -1 }],
    ['a base of 2^31', { baseRevision: 2 ** 31 }],
    ['a fractional base', { baseRevision: 1.5 }],
    ['a save id that is not a ULID', { saveId: 'retry-1' }],
    ['eleven images', { changes: { media: Array.from({ length: 11 }, () => ulid()) } }],
    [
      'an image twice',
      { changes: { media: ['01KCZZZZZZZZZZZZZZZZZZZZZZ', '01KCZZZZZZZZZZZZZZZZZZZZZZ'] } },
    ],
    ['a title one code point too long', { changes: { title: EMOJI.repeat(TITLE_MAX_LENGTH + 1) } }],
    ['a body that is not an array of objects', { changes: { body: ['text'] } }],
  ] as const)('refuses %s as BAD_REQUEST', async ([, overrides], { tx }) => {
    const { save } = await setup(tx)
    await expect(save({ ...draftSave(ulid()), ...overrides } as never)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
  })

  test('refuses an id that is not a ULID as BAD_REQUEST', async ({ tx }) => {
    const { save } = await setup(tx)
    await expect(save(draftSave('not-a-ulid'))).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  test("refuses the author's own id spelled in lower case as BAD_REQUEST, and writes nothing", async ({
    tx,
  }) => {
    const { user, save, stored } = await setup(tx)
    const draft = await insertDraft(tx, user.id, { title: 'Real' })
    const lower = draft.id.toLowerCase()

    await expect(save(draftSave(lower))).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(await stored(lower)).toBeUndefined()
  })

  test(`a body of exactly ${DRAFT_BODY_MAX_BYTES} bytes saves; one byte more is draft-too-large`, async ({
    tx,
  }) => {
    const { save, stored } = await setup(tx)
    // `[{"t":""}]` is 10 bytes.
    const body = (bytes: number) => [{ t: 'a'.repeat(bytes - 10) }]
    const id = ulid()

    await save(draftSave(id, { changes: { body: body(DRAFT_BODY_MAX_BYTES) } }))
    await expect(
      save(draftSave(id, { baseRevision: 1, changes: { body: body(DRAFT_BODY_MAX_BYTES + 1) } })),
    ).rejects.toMatchObject(refusal('PAYLOAD_TOO_LARGE', 'draft-too-large'))
    expect((await stored(id))?.revision).toBe(1)
  })

  test(`a body ${DRAFT_BODY_MAX_DEPTH} deep saves; one level more is draft-body-too-deep`, async ({
    tx,
  }) => {
    const { save } = await setup(tx)
    const nested = (depth: number) => {
      let value: Record<string, unknown> = {}
      for (let level = 2; level < depth; level++) value = { c: value }
      return [value]
    }

    await save(draftSave(ulid(), { changes: { body: nested(DRAFT_BODY_MAX_DEPTH) } }))
    await expect(
      save(draftSave(ulid(), { changes: { body: nested(DRAFT_BODY_MAX_DEPTH + 1) } })),
    ).rejects.toMatchObject(refusal('UNPROCESSABLE_CONTENT', 'draft-body-too-deep'))
    await expect(
      save(draftSave(ulid(), { changes: { body: nested(10_000) } })),
    ).rejects.toMatchObject(refusal('UNPROCESSABLE_CONTENT', 'draft-body-too-deep'))
  })

  test('a body holding a Date is draft-body-invalid', async ({ tx }) => {
    const { save } = await setup(tx)
    await expect(
      save(draftSave(ulid(), { changes: { body: [{ at: new Date() }] } })),
    ).rejects.toMatchObject(refusal('UNPROCESSABLE_CONTENT', 'draft-body-invalid'))
  })
})

describe('draft.save: the space', () => {
  test('a space is saved, a soft-deleted one too, and null clears it', async ({ tx }) => {
    const { save, stored } = await setup(tx)
    const space = await insertSpace(tx)
    const gone = await insertSpace(tx, { deletedAt: new Date() })
    const id = ulid()

    await save(draftSave(id, { changes: { spaceId: space.id } }))
    expect((await stored(id))?.spaceId).toBe(space.id)
    await save(draftSave(id, { baseRevision: 1, changes: { spaceId: gone.id } }))
    expect((await stored(id))?.spaceId).toBe(gone.id)
    await save(draftSave(id, { baseRevision: 2, changes: { spaceId: null } }))
    expect((await stored(id))?.spaceId).toBeNull()
  })

  test.for([0, 1])(
    'an unknown space at base %i is draft-space-not-found, and nothing is written',
    async (baseRevision, { tx }) => {
      const { user, save, stored } = await setup(tx)
      const id = baseRevision === 0 ? ulid() : (await insertDraft(tx, user.id)).id

      await expect(
        save(draftSave(id, { baseRevision, changes: { spaceId: ulid(), title: 'No' } })),
      ).rejects.toMatchObject(refusal('UNPROCESSABLE_CONTENT', 'draft-space-not-found'))

      // The test transaction is still usable, and the save left nothing behind.
      expect((await stored(id))?.title ?? 'none').toBe(baseRevision === 0 ? 'none' : '')
    },
  )
})

describe('draft.save: images', () => {
  async function withDraft(tx: DatabaseSession) {
    const context = await setup(tx)
    const draft = await insertDraft(tx, context.user.id)
    return { ...context, draft }
  }

  test("the caller's ready images of this draft are saved as cover and gallery; null clears", async ({
    tx,
  }) => {
    const { user, draft, save, stored } = await withDraft(tx)
    const cover = await readyAsset(tx, user.id, draft.id)
    const photo = await readyAsset(tx, user.id, draft.id)

    await save(
      draftSave(draft.id, {
        baseRevision: 1,
        changes: { coverAssetId: cover.id, media: [photo.id, cover.id] },
      }),
    )
    expect(await stored(draft.id)).toMatchObject({
      coverAssetId: cover.id,
      media: [photo.id, cover.id],
    })

    await save(draftSave(draft.id, { baseRevision: 2, changes: { coverAssetId: null, media: [] } }))
    expect(await stored(draft.id)).toMatchObject({ coverAssetId: null, media: [] })
  })

  test.for([
    "another author's",
    'a pending',
    'a refused',
    "another draft's",
    "a post's",
    'an unknown',
  ] as const)(
    'refuses %s image as cover and in the gallery, and rolls the save back',
    async (kind, { tx }) => {
      const { user, draft, save, stored } = await withDraft(tx)
      const other = await insertUser(tx)
      const otherDraft = await insertDraft(tx, user.id)
      const post = await insertPost(tx, user.id)
      const ids: Record<typeof kind, () => Promise<string>> = {
        "another author's": async () => (await readyAsset(tx, other.id, draft.id)).id,
        'a pending': async () => (await insertAsset(tx, user.id, { draftId: draft.id })).id,
        'a refused': async () =>
          (
            await insertAsset(tx, user.id, {
              draftId: draft.id,
              status: 'refused',
              refusalReason: 'asset-too-large',
            })
          ).id,
        "another draft's": async () => (await readyAsset(tx, user.id, otherDraft.id)).id,
        "a post's": async () => (await readyAsset(tx, user.id, draft.id, { postId: post.id })).id,
        'an unknown': () => Promise.resolve(ulid()),
      }
      const id = await ids[kind]()

      for (const changes of [{ coverAssetId: id }, { media: [id] }]) {
        await expect(
          save(draftSave(draft.id, { baseRevision: 1, changes: { ...changes, title: 'No' } })),
        ).rejects.toMatchObject(refusal('UNPROCESSABLE_CONTENT', 'draft-image-not-usable'))
      }
      expect(await stored(draft.id)).toMatchObject({ revision: 1, title: '', coverAssetId: null })
    },
  )

  test('a usable image beside an unusable one is refused, and the save rolled back', async ({
    tx,
  }) => {
    const { user, draft, save, stored } = await withDraft(tx)
    const good = await readyAsset(tx, user.id, draft.id)
    const bad = await insertAsset(tx, user.id, { draftId: draft.id })

    for (const changes of [
      { coverAssetId: good.id, media: [bad.id] },
      { coverAssetId: bad.id, media: [good.id] },
      { media: [good.id, bad.id] },
    ]) {
      await expect(
        save(draftSave(draft.id, { baseRevision: 1, changes: { ...changes, title: 'No' } })),
      ).rejects.toMatchObject(refusal('UNPROCESSABLE_CONTENT', 'draft-image-not-usable'))
    }
    expect(await stored(draft.id)).toMatchObject({
      revision: 1,
      title: '',
      coverAssetId: null,
      media: [],
    })
  })

  test('a first save carrying an image is refused before any query', async ({ tx }) => {
    const { save } = await setup(tx)
    const spies = [
      vi.spyOn(DraftRepository.prototype, 'countByAuthor'),
      vi.spyOn(DraftRepository.prototype, 'save'),
      vi.spyOn(AssetRepository.prototype, 'lockUsableForDraft'),
    ]
    onTestFinished(() => {
      for (const spy of spies) spy.mockRestore()
    })

    await expect(
      save(draftSave(ulid(), { changes: { coverAssetId: ulid() } })),
    ).rejects.toMatchObject(refusal('UNPROCESSABLE_CONTENT', 'draft-image-not-usable'))
    await expect(save(draftSave(ulid(), { changes: { media: [ulid()] } }))).rejects.toMatchObject(
      refusal('UNPROCESSABLE_CONTENT', 'draft-image-not-usable'),
    )

    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})

describe(`draft.save: at most ${DRAFT_LIST_LIMIT} drafts per author`, () => {
  async function atTheCap(tx: DatabaseSession) {
    const context = await setup(tx)
    // One statement for all the rows.
    await tx.execute(sql`
      INSERT INTO drafts (id, author_id)
      SELECT left(${context.user.id}, 20) || lpad(i::text, 6, '0'), ${context.user.id}
      FROM generate_series(1, ${DRAFT_LIST_LIMIT}) AS i`)
    const [kept] = await new DraftRepository(tx).listByAuthor(context.user.id, { limit: 1 })
    if (!kept) throw new Error('expected a draft')
    return { ...context, kept }
  }

  test('a first save of a new draft is draft-limit-reached', async ({ tx }) => {
    const { save } = await atTheCap(tx)
    await expect(save(draftSave(ulid()))).rejects.toMatchObject(
      refusal('UNPROCESSABLE_CONTENT', 'draft-limit-reached'),
    )
  })

  test('a later save of a draft the author has still works', async ({ tx }) => {
    const { save, kept } = await atTheCap(tx)
    expect(await save(draftSave(kept.id, { baseRevision: 1 }))).toMatchObject({
      status: 'saved',
      revision: 2,
    })
  })

  test('a first save on an id the author already has is answered, not refused', async ({ tx }) => {
    const { save, kept } = await atTheCap(tx)
    expect(await save(draftSave(kept.id))).toMatchObject({ status: 'conflict' })
  })

  test("a first save on the author's published id is draft-published, as below the cap", async ({
    tx,
  }) => {
    const { user, save } = await atTheCap(tx)
    const post = await insertPost(tx, user.id)
    await expect(save(draftSave(post.draftId))).rejects.toMatchObject(
      refusal('NOT_FOUND', 'draft-published'),
    )
  })

  test("a first save on another author's id is draft-not-found, as below the cap", async ({
    tx,
  }) => {
    const { save } = await atTheCap(tx)
    const other = await insertUser(tx)
    const draft = await insertDraft(tx, other.id)
    const post = await insertPost(tx, other.id)
    for (const id of [draft.id, post.draftId]) {
      await expect(save(draftSave(id))).rejects.toMatchObject(
        refusal('NOT_FOUND', 'draft-not-found'),
      )
    }
  })
})
