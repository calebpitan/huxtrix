import { AssetRepository, type DatabaseSession, sql } from '@hux/datasource'
import { insertAsset, insertUser } from '@hux/datasource/testing'
import { getLogger } from '@hux/logger'

import { describe, expect, vi } from 'vitest'

import { RACE_TIMEOUT, assetCaller, authorWithDraft, reasonOf, upload } from '../../../test/assets'
import { test } from '../../../test/database'
import { loadSharp } from '../../services/image/sharp'
import { createImageSlots, imageSlots } from '../../services/image/slots'
import type { Storage } from '../../services/storage/types'
import { unconfiguredStorage } from '../../services/storage/unconfigured'
import { HTML, SVG, solidPng } from '../../testing/images'
import { testSession } from '../../testing/session'
import { type MemoryStorage, createMemoryStorage } from '../../testing/storage'
import { confirmAsset } from './confirm'

const sharp = loadSharp()

const png = () => solidPng({ width: 4, height: 3 }, [10, 20, 30])
const webp = async () =>
  sharp(await png())
    .webp()
    .toBuffer()

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000)

/** An author, their draft, a caller, and an upload of `body` waiting to be confirmed */
async function uploaded(
  db: DatabaseSession,
  body: Uint8Array,
  contentType: string,
  storage: MemoryStorage = createMemoryStorage(),
  wrap: (memory: MemoryStorage) => Storage = (memory) => memory,
) {
  const author = await authorWithDraft(db)
  const caller = await assetCaller(db, author.session, wrap(storage))
  const created = await upload(caller, storage, author.draft.id, body, contentType)
  const row = () => new AssetRepository(db).findOwned(created.id, author.user.id)
  return { ...author, caller, storage, id: created.id, row }
}

/** The `asset confirm` lines written while `run` ran */
async function confirmLines(run: () => Promise<unknown>) {
  const info = vi.spyOn(getLogger(), 'info')
  try {
    await run()
  } catch {
    // The lines are what is checked.
  }
  const lines = info.mock.calls
    .filter(([message]) => message === 'asset confirm')
    .map(([, fields]) => fields as Record<string, unknown>)
  info.mockRestore()
  return lines
}

describe('asset.confirm', () => {
  test('re-encodes the upload into the images bucket and marks the asset ready', async ({ tx }) => {
    const { caller, storage, id, row } = await uploaded(tx, await png(), 'image/png')

    const asset = await caller.asset.confirm({ id })

    const [key] = storage.keys('images')
    expect(key).toMatch(/^i\/[A-Za-z0-9_-]{22}\.png$/)
    const { byteSize, ...rest } = asset
    expect(rest).toEqual({
      id,
      url: `https://images.test/${key}`,
      contentType: 'image/png',
      width: 4,
      height: 3,
      animated: false,
    })
    expect(byteSize).toBeGreaterThan(0)
    expect(await storage.head('images', key ?? '')).toEqual({
      byteSize: asset.byteSize,
      contentType: 'image/png',
      cacheControl: 'public, max-age=31536000, immutable',
    })
    expect(storage.keys('uploads')).toEqual([])
    expect(await row()).toMatchObject({ status: 'ready', key, confirmingUntil: null })
  })

  test('confirmed again, answers the same asset without reading the upload again', async ({
    tx,
  }) => {
    const { caller, storage, id } = await uploaded(tx, await png(), 'image/png')
    const read = vi.spyOn(storage, 'read')

    const first = await caller.asset.confirm({ id })
    const second = await caller.asset.confirm({ id })

    expect(second).toEqual(first)
    expect(read).toHaveBeenCalledTimes(1)
    expect(storage.keys('images')).toHaveLength(1)
  })

  test('refuses bytes of another type than declared, keeps the refusal, deletes the upload', async ({
    tx,
  }) => {
    const { caller, storage, id, row } = await uploaded(tx, await webp(), 'image/jpeg')

    const first = caller.asset.confirm({ id })
    await expect(first).rejects.toMatchObject({
      code: 'UNPROCESSABLE_CONTENT',
      message:
        'This file is a WebP image, but it was added as a JPEG. Rename it to end in .webp and add it again.',
    })
    expect(await reasonOf(first)).toBe('asset-type-mismatch')
    expect(await row()).toMatchObject({
      status: 'refused',
      refusalReason: 'asset-type-mismatch',
      confirmingUntil: null,
    })
    expect(storage.keys('uploads')).toEqual([])
    expect(storage.keys('images')).toEqual([])

    // Repeated from the row, which keeps the reason but not the types
    await expect(caller.asset.confirm({ id })).rejects.toMatchObject({
      message: "This file's type doesn't match its name. Add it again with the right name.",
      cause: { reason: 'asset-type-mismatch' },
    })
  })

  test.for([
    ['an SVG declared as a PNG', SVG, 'image/png'],
    ['HTML declared as a JPEG', HTML, 'image/jpeg'],
  ] as const)('refuses %s as not an image', async ([, body, contentType], { tx }) => {
    const { caller, storage, id, row } = await uploaded(tx, body, contentType)

    expect(await reasonOf(caller.asset.confirm({ id }))).toBe('asset-not-an-image')
    expect((await row())?.status).toBe('refused')
    expect(storage.keys('uploads')).toEqual([])
  })

  test('refuses an object larger than the size declared', async ({ tx }) => {
    const { caller, storage, id, row } = await uploaded(tx, await png(), 'image/png')
    storage.seed('uploads', `u/${id}`, new Uint8Array(500), 'image/png')

    expect(await reasonOf(caller.asset.confirm({ id }))).toBe('asset-too-large')
    expect((await row())?.refusalReason).toBe('asset-too-large')
    expect(storage.keys('uploads')).toEqual([])
  })

  test('with no upload yet, answers asset-upload-missing and leaves the row to retry', async ({
    tx,
  }) => {
    const { user, draft, session } = await authorWithDraft(tx)
    const caller = await assetCaller(tx, session)
    const created = await caller.asset.createUpload({
      draftId: draft.id,
      contentType: 'image/png',
      byteSize: 10,
    })

    const call = caller.asset.confirm({ id: created.id })
    await expect(call).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' })
    expect(await reasonOf(call)).toBe('asset-upload-missing')
    expect(await new AssetRepository(tx).findOwned(created.id, user.id)).toMatchObject({
      status: 'pending',
      confirmingUntil: null,
    })
  })

  test('answers asset-upload-expired for a pending upload over an hour old', async ({ tx }) => {
    const { user, draft, session } = await authorWithDraft(tx)
    const asset = await insertAsset(tx, user.id, { draftId: draft.id, createdAt: hoursAgo(2) })
    const caller = await assetCaller(tx, session)

    expect(await reasonOf(caller.asset.confirm({ id: asset.id }))).toBe('asset-upload-expired')
  })

  test('answers asset-busy while another confirm holds the claim', async ({ tx }) => {
    const { user, draft, session } = await authorWithDraft(tx)
    const asset = await insertAsset(tx, user.id, {
      draftId: draft.id,
      confirmingUntil: new Date(Date.now() + 60_000),
    })
    const caller = await assetCaller(tx, session)

    const call = caller.asset.confirm({ id: asset.id })
    await expect(call).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await reasonOf(call)).toBe('asset-busy')
  })

  test('answers asset-busy at once when the slot is taken and four confirms wait', async ({
    tx,
  }) => {
    const { caller, id, row } = await uploaded(tx, await png(), 'image/png')
    const release = await imageSlots.acquire()
    const waiting = Array.from({ length: 4 }, () => imageSlots.acquire())

    try {
      expect(await reasonOf(caller.asset.confirm({ id }))).toBe('asset-busy')
      // Refused before the claim: the row was not touched.
      expect((await row())?.confirmingUntil).toBeNull()
    } finally {
      release()
      for (const next of waiting) (await next)()
    }
  })

  test("answers asset-not-found for another author's asset, and leaves it alone", async ({
    tx,
  }) => {
    const { storage, id, row } = await uploaded(tx, await png(), 'image/png')
    const other = await insertUser(tx)
    const theirs = await assetCaller(tx, testSession(other), storage)

    expect(await reasonOf(theirs.asset.confirm({ id }))).toBe('asset-not-found')
    expect(await row()).toMatchObject({ status: 'pending', confirmingUntil: null })
    expect(storage.keys('uploads')).toEqual([`u/${id}`])
  })

  test('answers storage-unavailable when the app has no storage', async ({ tx }) => {
    const { user, draft, session } = await authorWithDraft(tx)
    const asset = await insertAsset(tx, user.id, { draftId: draft.id })
    const caller = await assetCaller(tx, session, unconfiguredStorage)

    expect(await reasonOf(caller.asset.confirm({ id: asset.id }))).toBe('storage-unavailable')
  })
})

describe('asset.confirm: failures part way', () => {
  test('a storage failure is a fault; the row stays pending with its claim released', async ({
    tx,
  }) => {
    const { caller, storage, id, row } = await uploaded(tx, await png(), 'image/png')
    storage.failNext('head')

    const lines = await confirmLines(() => caller.asset.confirm({ id }))

    expect(await row()).toMatchObject({ status: 'pending', confirmingUntil: null })
    expect(lines).toEqual([
      expect.objectContaining({
        outcome: 'fault',
        storage: { operation: 'head', kind: 'status', status: 503, code: undefined },
      }),
    ])
    // The retry succeeds.
    expect((await caller.asset.confirm({ id })).width).toBe(4)
  })

  test('a failed image write leaves the key recorded, and the retry writes the same key', async ({
    tx,
  }) => {
    const { caller, storage, id, row } = await uploaded(tx, await png(), 'image/png')
    storage.failNext('write')

    expect(await reasonOf(caller.asset.confirm({ id }))).toBe(null)
    const recorded = (await row())?.key
    expect(recorded).toMatch(/^i\//)
    expect(await row()).toMatchObject({ status: 'pending', confirmingUntil: null })

    await caller.asset.confirm({ id })
    expect(storage.keys('images')).toEqual([recorded])
    expect((await row())?.key).toBe(recorded)
  })

  test('a failed delete of the upload still confirms, and says so in the line', async ({ tx }) => {
    const { caller, storage, id } = await uploaded(tx, await png(), 'image/png')
    storage.failNext('delete')

    const lines = await confirmLines(() => caller.asset.confirm({ id }))

    expect(lines).toEqual([
      expect.objectContaining({
        outcome: 'ready',
        uploadDelete: { operation: 'delete', kind: 'status', status: 503, code: undefined },
      }),
    ])
    expect(storage.keys('uploads')).toEqual([`u/${id}`])
  })

  test('the row deleted between the write and the commit: the image is deleted too', async ({
    tx,
  }) => {
    let id = ''
    const deleteRow = async () => {
      await tx.execute(sql`DELETE FROM assets WHERE id = ${id}`)
    }
    const setup = await uploaded(tx, await png(), 'image/png', createMemoryStorage(), (memory) => ({
      ...memory,
      async write(...args) {
        await memory.write(...args)
        await deleteRow()
      },
    }))
    id = setup.id

    expect(await reasonOf(setup.caller.asset.confirm({ id }))).toBe('asset-not-found')
    expect(setup.storage.keys('images')).toEqual([])
  })

  test('the row made ready by another confirm in between: its answer, nothing deleted', async ({
    tx,
  }) => {
    let id = ''
    const finishElsewhere = async () => {
      await tx.execute(
        sql`UPDATE assets SET status = 'ready', width = 4, height = 3 WHERE id = ${id}`,
      )
    }
    const setup = await uploaded(tx, await png(), 'image/png', createMemoryStorage(), (memory) => ({
      ...memory,
      async write(...args) {
        await memory.write(...args)
        await finishElsewhere()
      },
    }))
    id = setup.id

    const asset = await setup.caller.asset.confirm({ id })

    expect(asset.id).toBe(id)
    expect(setup.storage.keys('images')).toHaveLength(1)
    expect(asset.url).toBe(`https://images.test/${setup.storage.keys('images')[0]}`)
  })
})

describe('asset.confirm: a refusal the row could not record', () => {
  test('is answered, keeps the upload, and the retry refuses again', async ({ tx }) => {
    const { user, storage, id, row } = await uploaded(tx, await webp(), 'image/jpeg')
    const assets = new AssetRepository(tx)
    vi.spyOn(assets, 'markRefused').mockRejectedValueOnce(new Error('connection lost'))
    const deps = {
      assets,
      storage,
      slots: createImageSlots({ slots: 1, maxWaiting: 4, maxWaitMs: 15_000 }),
    }

    await expect(confirmAsset({ id }, user.id, deps)).rejects.toMatchObject({
      reason: 'asset-type-mismatch',
    })
    expect(await row()).toMatchObject({ status: 'pending', confirmingUntil: null })
    expect(storage.keys('uploads')).toEqual([`u/${id}`])

    await expect(confirmAsset({ id }, user.id, deps)).rejects.toMatchObject({
      reason: 'asset-type-mismatch',
    })
    expect((await row())?.status).toBe('refused')
    expect(storage.keys('uploads')).toEqual([])
  })
})

describe('asset.confirm: the log line', () => {
  test('one line per confirm, with counts and codes and never an id, key, or URL', async ({
    tx,
  }) => {
    const { caller, storage, id, draft } = await uploaded(tx, await png(), 'image/png')
    const svg = await upload(caller, storage, draft.id, SVG, 'image/png')
    const log = getLogger()
    const spies = (['debug', 'info', 'warn', 'error'] as const).map((level) => vi.spyOn(log, level))

    const ready = await caller.asset.confirm({ id })
    await reasonOf(caller.asset.confirm({ id: svg.id }))

    const written = JSON.stringify(spies.flatMap((spy) => spy.mock.calls))
    for (const secret of [id, svg.id, ready.url, storage.keys('images')[0] ?? '', 'signature']) {
      expect(written).not.toContain(secret)
    }
    const lines = spies[1]?.mock.calls.filter(([message]) => message === 'asset confirm')
    const fields = lines?.map(([, line]) => {
      const { durationMs, ...rest } = line as Record<string, unknown>
      expect(durationMs).toBeTypeOf('number')
      return rest
    })
    expect(fields).toEqual([
      {
        outcome: 'ready',
        inputBytes: (await png()).byteLength,
        outputBytes: ready.byteSize,
        pixels: 12,
        frames: 1,
        format: 'image/png',
      },
      {
        outcome: 'refused',
        inputBytes: SVG.byteLength,
        reason: 'asset-not-an-image',
        check: 'sniff',
        operation: undefined,
      },
    ])
    for (const spy of spies) spy.mockRestore()
  })
})

describe('asset.confirm: two confirms on one instance', { timeout: RACE_TIMEOUT }, () => {
  test('share the one slot and run one after the other: both answer the same asset, and the image is written once', async ({
    db,
  }) => {
    const { caller, storage, id } = await uploaded(db, await png(), 'image/png')
    const write = vi.spyOn(storage, 'write')

    const [a, b] = await Promise.all([caller.asset.confirm({ id }), caller.asset.confirm({ id })])

    expect(a).toEqual(b)
    expect(write).toHaveBeenCalledTimes(1)
  })
})

describe('asset.confirm: two confirms on two instances', { timeout: RACE_TIMEOUT }, () => {
  test('the claim lets one through: one ready, one asset-busy, and one image written', async ({
    db,
  }) => {
    const { user, storage, id, row } = await uploaded(db, await png(), 'image/png')
    const read = storage.read.bind(storage)
    let entered!: () => void
    const inRead = new Promise<void>((resolve) => (entered = resolve))
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    vi.spyOn(storage, 'read').mockImplementationOnce(async (...args) => {
      entered()
      await held
      return read(...args)
    })
    const write = vi.spyOn(storage, 'write')
    // Each instance has its own slots, as two serverless instances would.
    const instance = () => ({
      assets: new AssetRepository(db),
      storage,
      slots: createImageSlots({ slots: 1, maxWaiting: 4, maxWaitMs: 15_000 }),
    })

    const first = confirmAsset({ id }, user.id, instance())
    await inRead
    const second = await confirmAsset({ id }, user.id, instance()).then(
      () => 'answered',
      (error: unknown) => (error as { reason?: string }).reason,
    )
    release()

    expect(second).toBe('asset-busy')
    expect(await first).toMatchObject({ id })
    expect((await row())?.status).toBe('ready')
    expect(write).toHaveBeenCalledTimes(1)
  })
})
