// The ticket's main promise, as a property: whatever the author does with images (add, fail,
// retry, undo, remove, in the cover, the gallery and the body, before and after the first save),
// no request to `draft.save` holds a `blob:` address, a signed upload address, an upload id, an
// address of a node that was never uploaded, or the id of an asset that is not ready. Sequences
// are seeded, through the real save queue, the real upload session and the real draft gate.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { UploadCallError } from '@/lib/uploads/session'

import { bodyOf, createFakeSaving, settleTimers } from '../../../test/draft-saving'
import {
  controlledTransport,
  imageFile,
  storedImage,
  stubPreviews,
  textFile,
} from '../../../test/uploads'
import { draftBodyNodes } from './draft-body'
import { SAVE_DELAY_MS, type SaveRequest } from './draft-save-queue'
import {
  type Draft,
  type DraftCover,
  type DraftSession,
  DraftStore,
  initialDraft,
} from './draft-store'
import { sessionImagesFactory } from './session-images'

const SEED = 76_2026
const CASES = 40
const STEPS = 60

const ID = '01JF0000000000000000000000'
const STORED_COVER = '01JFSTOREDCOVER00000000000'
const STORED_MEDIA = '01JFSTOREDMEDIA00000000000'
const OLD_ADDRESS = 'https://elsewhere.test/old.png'

/** A small seeded generator (mulberry32), so a failure names its case and replays */
function generator(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
  const below = (n: number) => Math.floor(next() * n)
  const pick = <T>(list: readonly T[]): T | undefined => list[below(list.length)]
  return { next, below, pick }
}

let previews: ReturnType<typeof stubPreviews>

beforeEach(() => {
  previews = stubPreviews()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  previews.restore()
})

/** Every image node in a saved body, at any depth */
function imageNodesOf(body: unknown): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = []
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk)
      return
    }
    if (typeof node !== 'object' || node === null) return
    const record = node as Record<string, unknown>
    if (record.type === 'img') found.push(record)
    walk(record.children)
  }
  walk(body)
  return found
}

interface Run {
  session: DraftSession
  uploads: ReturnType<typeof controlledTransport>
  /** Asset ids the server holds as ready: stored ones, and each upload confirmed */
  ready: Set<string>
  /** Every upload id this run made */
  uploadIds: Set<string>
  /** Refs taken out of the draft, for undo */
  removed: { where: 'media' | 'body'; uploadId: string }[]
  nextNode: number
}

/** Takes an upload out of everything that shows it, as the editor does: its upload is canceled */
function cancelIfGone(run: Run, uploadId: string) {
  const draft = run.session.draftRef.current
  const inCover =
    draft.cover !== null && 'uploadId' in draft.cover && draft.cover.uploadId === uploadId
  const inMedia = draft.media.some((ref) => 'uploadId' in ref && ref.uploadId === uploadId)
  const inBody = imageNodesOf(draft.body).some((node) => node.uploadId === uploadId)
  if (!inCover && !inMedia && !inBody) run.session.images?.cancel(uploadId)
}

function bodyNodes(draft: Draft): unknown[] {
  return [...(draftBodyNodes(draft.body) ?? [])]
}

function newFile(random: ReturnType<typeof generator>): File {
  // One in five is no image: it fails at once, and stays shown until removed.
  return random.below(5) === 0 ? textFile() : imageFile()
}

type Step = (run: Run, random: ReturnType<typeof generator>) => void | Promise<void>

const steps: Record<string, Step> = {
  coverAdd(run, random) {
    const images = run.session.images!
    const uploadId = images.add(newFile(random))
    run.uploadIds.add(uploadId)
    const current = run.session.draftRef.current.cover
    let replaces: string | null = null
    if (current && 'assetId' in current) replaces = current.assetId
    else if (current) replaces = current.replaces
    const cover: DraftCover = { uploadId, replaces }
    run.session.updateDraft({ cover })
    if (current && 'uploadId' in current) cancelIfGone(run, current.uploadId)
  },
  coverRemove(run) {
    const current = run.session.draftRef.current.cover
    run.session.updateDraft({ cover: null })
    if (current && 'uploadId' in current) cancelIfGone(run, current.uploadId)
  },
  galleryAdd(run, random) {
    const uploadId = run.session.images!.add(newFile(random))
    run.uploadIds.add(uploadId)
    run.session.updateDraft({ media: [...run.session.draftRef.current.media, { uploadId }] })
  },
  galleryRemove(run, random) {
    const media = run.session.draftRef.current.media
    if (media.length === 0) return
    const at = random.below(media.length)
    const ref = media[at]
    run.session.updateDraft({ media: media.filter((_, index) => index !== at) })
    if ('uploadId' in ref) {
      run.removed.push({ where: 'media', uploadId: ref.uploadId })
      cancelIfGone(run, ref.uploadId)
    }
  },
  bodyAdd(run, random) {
    const uploadId = run.session.images!.add(newFile(random))
    run.uploadIds.add(uploadId)
    const node = {
      type: 'img',
      id: `node-${run.nextNode++}`,
      uploadId,
      url: 'blob:http://localhost/preview',
      children: [{ text: '' }],
    }
    run.session.setContent([...bodyNodes(run.session.draftRef.current), node])
  },
  bodyAddAddressOnly(run) {
    const node = {
      type: 'img',
      id: `node-${run.nextNode++}`,
      url: OLD_ADDRESS,
      children: [{ text: '' }],
    }
    run.session.setContent([...bodyNodes(run.session.draftRef.current), node])
  },
  bodyType(run, random) {
    const text = { type: 'p', children: [{ text: `words ${random.below(1000)}` }] }
    run.session.setContent([...bodyNodes(run.session.draftRef.current), text])
  },
  bodyRemove(run, random) {
    const nodes = bodyNodes(run.session.draftRef.current)
    const images = nodes
      .map((node, index) => ({ node: node as Record<string, unknown>, index }))
      .filter(({ node }) => node.type === 'img')
    const chosen = random.pick(images)
    if (!chosen) return
    run.session.setContent(nodes.filter((_, index) => index !== chosen.index))
    if (typeof chosen.node.uploadId === 'string') {
      run.removed.push({ where: 'body', uploadId: chosen.node.uploadId })
      cancelIfGone(run, chosen.node.uploadId)
    }
  },
  undo(run, random) {
    const at = random.below(run.removed.length)
    const back = run.removed.splice(at, 1)[0]
    if (!back) return
    if (back.where === 'media') {
      run.session.updateDraft({
        media: [...run.session.draftRef.current.media, { uploadId: back.uploadId }],
      })
    } else {
      const node = {
        type: 'img',
        id: `node-${run.nextNode++}`,
        uploadId: back.uploadId,
        children: [{ text: '' }],
      }
      run.session.setContent([...bodyNodes(run.session.draftRef.current), node])
    }
  },
  retry(run, random) {
    const id = random.pick([...run.uploadIds])
    if (id) run.session.images?.retry(id)
  },
  title(run, random) {
    run.session.updateDraft({ title: `Title ${random.below(1000)}` })
  },
  finishPut(run, random) {
    const put = random.pick(run.uploads.calls.put.mock.calls)
    if (put) run.uploads.finishPut(Number(put[0].id.slice('asset-'.length)))
  },
  confirm(run, random) {
    const asked = random.pick(run.uploads.calls.confirm.mock.calls)
    if (!asked) return
    run.ready.add(asked[0])
    run.uploads.confirm(Number(asked[0].slice('asset-'.length)))
  },
  refuse(run, random) {
    const asked = random.pick(run.uploads.calls.confirm.mock.calls)
    if (!asked) return
    run.uploads.refuse(
      Number(asked[0].slice('asset-'.length)),
      new UploadCallError({ kind: 'refused', reason: 'asset-too-many-pixels', status: 422 }),
    )
  },
  async wait() {
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
  },
}

// The network answers as often as the author acts, so uploads reach ready, fail and are retried.
const NAMES = [
  ...Object.keys(steps),
  ...['finishPut', 'confirm', 'wait'],
  ...['finishPut', 'confirm', 'wait'],
  ...['finishPut', 'confirm', 'wait'],
  ...['bodyAdd', 'bodyAdd', 'bodyType'],
]

/** What every request must hold to, read at the moment it was sent */
function expectClean(request: SaveRequest, run: Run, label: string) {
  const text = JSON.stringify(request)
  expect(text, label).not.toContain('blob:')
  expect(text, label).not.toContain('X-Amz-Signature')
  expect(text, label).not.toContain('uploads.test')
  expect(text, label).not.toContain(OLD_ADDRESS)
  for (const uploadId of run.uploadIds) expect(text, label).not.toContain(uploadId)

  const { changes } = request
  if (request.baseRevision === 0) {
    expect(changes.coverAssetId ?? null, label).toBeNull()
    expect(changes.media ?? [], label).toEqual([])
  }
  const named: string[] = []
  if (typeof changes.coverAssetId === 'string') named.push(changes.coverAssetId)
  if (changes.media) named.push(...changes.media)
  for (const node of imageNodesOf(changes.body)) {
    expect(Object.keys(node).sort(), label).toEqual(
      node.id === undefined
        ? ['assetId', 'children', 'type']
        : ['assetId', 'children', 'id', 'type'],
    )
    named.push(node.assetId as string)
    if (String(node.assetId).startsWith('asset-')) reached.bodyUploadsSaved += 1
  }
  for (const assetId of named) {
    expect(run.ready.has(assetId), `${label}: ${assetId}`).toBe(true)
    if (assetId.startsWith('asset-')) reached.uploadsSaved += 1
  }
  if (request.baseRevision === 0) reached.firstSaves += 1
}

/** What the sequences reached, so the property is not met by saving nothing */
const reached = { uploadsSaved: 0, bodyUploadsSaved: 0, firstSaves: 0, failures: 0 }

test.each(Array.from({ length: CASES }, (_, index) => index))(
  'case %i: no save holds an address, an upload id or an asset that is not ready',
  async (index) => {
    const random = generator(SEED + index)
    const uploads = controlledTransport()
    const fake = createFakeSaving()
    const store = new DraftStore({ images: sessionImagesFactory(() => uploads.deps()) })
    store.enableSaving(fake.saving)

    // Half start as a new draft (the first save is in the mix), half as a stored one with images.
    const fresh = random.below(2) === 0
    const session = fresh
      ? store.open(null)
      : store.open(ID, {
          draft: {
            ...initialDraft,
            title: 'Stored',
            body: bodyOf('Stored words'),
            cover: { assetId: STORED_COVER },
            media: [{ assetId: STORED_MEDIA }],
          },
          revision: 3,
          stored: { coverAssetId: STORED_COVER, media: [STORED_MEDIA] },
          bodyIssue: null,
          images: {
            images: [storedImage(STORED_COVER), storedImage(STORED_MEDIA)],
            complete: true,
          },
        })
    const run: Run = {
      session,
      uploads,
      ready: new Set([STORED_COVER, STORED_MEDIA]),
      uploadIds: new Set(),
      removed: [],
      nextNode: 1,
    }

    let checked = 0
    let answered = 0
    const trail: string[] = []
    for (let step = 0; step < STEPS; step++) {
      const name = random.pick(NAMES)!
      trail.push(name)
      await steps[name](run, random)
      await settleTimers()
      // Answer what was sent, now and then, as the server would.
      while (answered < fake.calls.length && random.below(3) !== 0) {
        const call = fake.calls[answered++]
        await call.answer(fake.applied(call.request))
      }
      for (; checked < fake.calls.length; checked++) {
        expectClean(fake.calls[checked].request, run, `case ${index}, ${trail.join(' ')}`)
      }
    }
    for (const uploadId of run.uploadIds) {
      const view = session.images?.resolve({ uploadId })
      if (view?.phase === 'upload' && view.upload.phase === 'failed') reached.failures += 1
    }
    store.dispose()
  },
)

test('the sequences saved uploads, made first saves and failed uploads', () => {
  expect(reached.uploadsSaved).toBeGreaterThan(10)
  expect(reached.bodyUploadsSaved).toBeGreaterThan(5)
  expect(reached.firstSaves).toBeGreaterThan(5)
  expect(reached.failures).toBeGreaterThan(5)
})
