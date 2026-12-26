import { sql, ulid } from '@hux/datasource'
import { insertDraft, insertUser } from '@hux/datasource/testing'
import { getLogger } from '@hux/logger'
import { captureLogs } from '@hux/testing/logs'

import { describe, expect } from 'vitest'

import { test } from '../../../../test/database'
import { articleDraft, callerFor, img, p, refused, t } from '../../../../test/publish'
import { fetchTRPC, readTRPCResponse, testSession, trpcBatchRequest } from '../../../testing'

// An author's words never reach a log line or an answer, however a publish ends. The marker
// stands for what they typed: it is in the title, a tag and the body.

const MARKER = `MARKER-78-${Math.random().toString(36).slice(2, 10)}`

/** The `post publish` lines' fields, in order. */
function publishLines(logs: ReturnType<typeof captureLogs>) {
  return logs.levels.info.mock.calls
    .filter(([message]) => message === 'post publish')
    .map(([, fields]) => fields as Record<string, unknown>)
}

describe('post.publish logs one line, and never an author’s words', () => {
  test('published, repeated, refused, conflict and not found', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx, {
      title: `${MARKER} title`,
      tags: [MARKER.toLowerCase()],
      body: [p(t(`${MARKER} body`))],
    })
    const empty = await insertDraft(tx, user.id, { type: 'article', title: MARKER })
    const later = await insertDraft(tx, user.id, { revision: 2, title: MARKER })
    const caller = await callerFor(tx, user)
    const logs = captureLogs(getLogger())

    const first = await caller.post.publish({ draftId: draft.id, revision: 1 })
    await caller.post.publish({ draftId: draft.id, revision: 1 })
    const answers = [
      await refused(caller.post.publish({ draftId: empty.id, revision: 1 })),
      await refused(caller.post.publish({ draftId: later.id, revision: 1 })),
      await refused(caller.post.publish({ draftId: ulid(), revision: 1 })),
    ]

    const lines = publishLines(logs)
    expect(lines).toEqual([
      {
        draftId: draft.id,
        postId: first.post.id,
        outcome: 'published',
        durationMs: expect.any(Number) as unknown,
      },
      {
        draftId: draft.id,
        postId: first.post.id,
        outcome: 'repeated',
        durationMs: expect.any(Number) as unknown,
      },
      {
        draftId: empty.id,
        outcome: 'refused',
        problems: { 'space-missing': 1, 'body-empty': 1 },
        durationMs: expect.any(Number) as unknown,
      },
      { draftId: later.id, outcome: 'conflict', durationMs: expect.any(Number) as unknown },
      {
        draftId: expect.any(String) as unknown,
        outcome: 'not-found',
        durationMs: expect.any(Number) as unknown,
      },
    ])
    expect(logs.text()).not.toContain(MARKER)
    expect(logs.text().toLowerCase()).not.toContain(MARKER.toLowerCase())
    expect(JSON.stringify([first, answers])).not.toContain(MARKER)
  })

  test('a refusal counts every problem, though the answer names each once', async ({ tx }) => {
    const { user, draft } = await articleDraft(tx, {
      body: [p(t('x')), img(ulid()), img(ulid()), img(ulid())],
    })
    const logs = captureLogs(getLogger())

    const answer = await refused(
      (await callerFor(tx, user)).post.publish({ draftId: draft.id, revision: 1 }),
    )

    expect(answer.problems).toHaveLength(3)
    expect(publishLines(logs)).toEqual([
      {
        draftId: draft.id,
        outcome: 'refused',
        problems: { 'image-not-usable': 3 },
        durationMs: expect.any(Number) as unknown,
      },
    ])
  })

  test('over HTTP: the problems are codes, each once, with the block they name', async ({ db }) => {
    const user = await insertUser(db)
    const draft = await insertDraft(db, user.id, {
      type: 'article',
      title: MARKER,
      body: [
        p(t(MARKER)),
        { type: 'toggle', children: [t(MARKER)] },
        { type: 'toggle', children: [t(MARKER)] },
        { type: 'callout', children: [t(MARKER)] },
      ],
    })
    const logs = captureLogs(getLogger())

    const read = await fetchTRPC(
      trpcBatchRequest([{ path: 'post.publish', input: { draftId: draft.id, revision: 1 } }]),
      { db, session: testSession(user) },
    ).then(readTRPCResponse)

    expect(read.status).toBe(422)
    expect(read.results).toEqual([
      {
        ok: false,
        error: expect.objectContaining({
          code: 'UNPROCESSABLE_CONTENT',
          reason: 'post-not-publishable',
          problems: [
            { field: 'space', reason: 'space-missing' },
            { field: 'body', reason: 'body-unsupported-block', block: 'toggle' },
            { field: 'body', reason: 'body-unsupported-block', block: 'callout' },
          ],
        }) as unknown,
      },
    ])
    expect(read.text).not.toContain(MARKER)
    expect(logs.text()).not.toContain(MARKER)
    const [row] = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM posts WHERE draft_id = ${draft.id}`,
    )
    expect(row?.n).toBe(0)
  })
})
