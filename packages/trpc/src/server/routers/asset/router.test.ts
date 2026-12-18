import { insertAsset } from '@hux/datasource/testing'

import { describe, expect } from 'vitest'

import { authorWithDraft } from '../../../../test/assets'
import { test } from '../../../../test/database'
import { fetchTRPC, readTRPCResponse, trpcBatchRequest } from '../../../testing'

describe('the asset router over HTTP', () => {
  test('refuses asset.confirm in a batch, and runs it on its own', async ({ db }) => {
    const { user, draft, session } = await authorWithDraft(db)
    const a = await insertAsset(db, user.id, { draftId: draft.id })
    const b = await insertAsset(db, user.id, { draftId: draft.id })

    const batched = await readTRPCResponse(
      await fetchTRPC(
        trpcBatchRequest([
          { path: 'asset.confirm', input: { id: a.id } },
          { path: 'asset.confirm', input: { id: b.id } },
        ]),
        { db, session },
      ),
    )
    const refused = { ok: false, error: { code: 'BAD_REQUEST', reason: 'asset-confirm-batched' } }
    expect(batched.results).toMatchObject([refused, refused])

    // On its own it gets past the batch check: no upload yet.
    const alone = await readTRPCResponse(
      await fetchTRPC(trpcBatchRequest([{ path: 'asset.confirm', input: { id: a.id } }]), {
        db,
        session,
      }),
    )
    expect(alone.results).toMatchObject([{ ok: false, error: { reason: 'asset-upload-missing' } }])
  })

  test('answers createUpload signed out with 401, and a refusal with its code and reason', async ({
    db,
  }) => {
    const { draft, session } = await authorWithDraft(db)
    const call = (input: unknown, signedIn: boolean) =>
      fetchTRPC(trpcBatchRequest([{ path: 'asset.createUpload', input }]), {
        db,
        session: signedIn ? session : null,
      }).then(readTRPCResponse)

    const signedOut = await call(
      { draftId: draft.id, contentType: 'image/png', byteSize: 1 },
      false,
    )
    expect(signedOut.results[0]).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHORIZED', httpStatus: 401, reason: null },
    })

    const svg = await call({ draftId: draft.id, contentType: 'image/svg+xml', byteSize: 1 }, true)
    expect(svg.results[0]).toMatchObject({
      ok: false,
      error: {
        code: 'BAD_REQUEST',
        httpStatus: 400,
        reason: 'asset-type-not-allowed',
        message: "This file type isn't supported. Use a JPEG, PNG, WebP, or GIF image.",
      },
    })
  })
})
