import { inspect } from 'node:util'

import { type DatabaseSession, sql, ulid } from '@hux/datasource'
import { insertDraft, insertUser } from '@hux/datasource/testing'
import { getLogger } from '@hux/logger'
import { captureLogs } from '@hux/testing/logs'

import { describe, expect, onTestFinished } from 'vitest'

import { test } from '../../../../test/database'
import {
  createTestCaller,
  draftSave,
  fetchTRPC,
  readTRPCResponse,
  testSession,
  trpcBatchRequest,
} from '../../../testing'

// An author's words never reach a log line or an answer, however a save fails. The marker stands
// for what they typed: it is in the title, a tag and the body of every save below.

const MARKER = `MARKER-69-${Math.random().toString(36).slice(2, 10)}`

const markedChanges = {
  title: `${MARKER} title`,
  tags: [MARKER],
  body: [{ type: 'p', children: [{ text: `${MARKER} body` }], [MARKER]: MARKER }],
}

/** Driver and database text that must never leave the server. */
const DRIVER_TEXT = /Failed query|params:|Failing row|JSON data|Key \(|violates/

/** The thrown error as a client of the caller could inspect it; `cause` never leaves the server. */
function inspectedAnswer(error: unknown): string {
  if (typeof error !== 'object' || error === null) return String(error)
  const { cause: _cause, ...rest } = error as Record<string, unknown>
  const visible = { ...rest, message: (error as Error).message, stack: (error as Error).stack }
  return inspect(visible, { depth: Infinity, showHidden: true })
}

async function callerOf(db: DatabaseSession) {
  const user = await insertUser(db)
  const { caller, dispose } = await createTestCaller({ db, session: testSession(user) })
  onTestFinished(dispose)
  return { user, caller }
}

describe('draft.save keeps an author’s words out of logs and answers', () => {
  test.for(['title', 'body'] as const)(
    'when the database refuses the %s, as a server fault',
    async (column, { tx }) => {
      const { caller } = await callerOf(tx)
      // The real statement fails with 23514, and Postgres puts the whole row in `detail`.
      await tx.execute(
        sql.raw(
          `ALTER TABLE drafts ADD CONSTRAINT ck_test_marker CHECK (${column}::text NOT LIKE '%MARKER%')`,
        ),
      )
      const logs = captureLogs(getLogger())

      const error = await caller.draft.save(draftSave(ulid(), { changes: markedChanges })).then(
        () => undefined,
        (reason: unknown) => reason,
      )

      expect(error).toMatchObject({ code: 'INTERNAL_SERVER_ERROR', message: 'Unknown error' })
      expect(logs.levels.error).toHaveBeenCalledTimes(1)
      expect(logs.text()).toContain('ck_test_marker')
      for (const text of [logs.text(), inspectedAnswer(error)]) {
        expect(text).not.toContain(MARKER)
        expect(text).not.toMatch(DRIVER_TEXT)
      }
    },
  )

  test('when the input is refused, the id is malformed, or the save is stale', async ({ tx }) => {
    const { user, caller } = await callerOf(tx)
    const draft = await insertDraft(tx, user.id, { revision: 3 })
    const logs = captureLogs(getLogger())

    // One after the other: the caller's saves share the test transaction's connection.
    const errors: unknown[] = []
    for (const input of [
      draftSave(ulid(), { changes: { ...markedChanges, tags: [MARKER, 'b', 'c', 'd', 'e', 'f'] } }),
      draftSave(MARKER, { changes: markedChanges }),
    ]) {
      errors.push(
        await caller.draft.save(input).then(
          () => undefined,
          (reason: unknown) => reason,
        ),
      )
    }
    const conflict = await caller.draft.save(
      draftSave(draft.id, { baseRevision: 1, changes: markedChanges }),
    )

    expect(errors).toMatchObject([{ code: 'BAD_REQUEST' }, { code: 'BAD_REQUEST' }])
    expect(conflict.status).toBe('conflict')
    expect(logs.levels.warn).toHaveBeenCalledTimes(2)
    expect(logs.text()).not.toContain(MARKER)
    for (const error of errors) expect(inspectedAnswer(error)).not.toContain(MARKER)
  })

  test('over HTTP: an unknown space, refused input and a stale save', async ({ db }) => {
    const user = await insertUser(db)
    const draft = await insertDraft(db, user.id, { revision: 3 })
    const logs = captureLogs(getLogger())

    const read = await fetchTRPC(
      trpcBatchRequest([
        {
          path: 'draft.save',
          input: draftSave(ulid(), { changes: { ...markedChanges, spaceId: ulid() } }),
        },
        {
          path: 'draft.save',
          input: draftSave(ulid(), {
            changes: { ...markedChanges, title: MARKER.repeat(100) },
          }),
        },
        {
          path: 'draft.save',
          input: draftSave(draft.id, { baseRevision: 1, changes: markedChanges }),
        },
      ]),
      { db, session: testSession(user) },
    ).then(readTRPCResponse)

    expect(read.results).toMatchObject([
      { ok: false, error: { reason: 'draft-space-not-found' } },
      { ok: false, error: { code: 'BAD_REQUEST' } },
      { ok: true, data: { status: 'conflict' } },
    ])
    expect(logs.text()).not.toContain(MARKER)
    expect(logs.text()).not.toMatch(DRIVER_TEXT)
    // The conflict carries the stored copy, which holds no marker; the refusals none either.
    expect(read.text).not.toContain(MARKER)
    expect(read.text).not.toMatch(DRIVER_TEXT)
  })
})

describe('draft.save completes at debug', () => {
  test('a successful save writes no info line, and one debug line without content', async ({
    tx,
  }) => {
    const { caller } = await callerOf(tx)
    const logs = captureLogs(getLogger())

    await caller.draft.save(draftSave(ulid(), { changes: markedChanges }))

    const completions = (calls: unknown[][]) =>
      calls.filter(([message]) => message === 'tRPC procedure completed')
    expect(completions(logs.levels.info.mock.calls)).toEqual([])
    expect(completions(logs.levels.debug.mock.calls)).toHaveLength(1)
    expect(logs.text()).not.toContain(MARKER)
  })
})
