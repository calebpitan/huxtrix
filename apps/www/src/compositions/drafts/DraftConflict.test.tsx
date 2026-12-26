// The conflict dialog (#72) on a real store and queue, with the fake transport and the float form.
import { useEffect } from 'react'

import { BODY_FORMAT } from '@hux/content'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

import { SaveAlert } from '@/app/create/SaveAlert'
import { DraftScope } from '@/compositions/editor/DraftScope'
import {
  TextEditorProvider,
  useTextEditor,
  useTextEditorProvider,
} from '@/compositions/editor/TextEditorProvider'
import type { SavedCopy } from '@/compositions/editor/conflict-copy'
import {
  CONFLICT_COPY,
  SIGN_IN_LABEL,
  STOP_REASON_COPY,
} from '@/compositions/editor/draft-save-copy'
import {
  REQUEST_TIMEOUT_MS,
  RETRY_MAX_MS,
  SAVE_DELAY_MS,
} from '@/compositions/editor/draft-save-queue'
import type { DraftSession } from '@/compositions/editor/draft-store'
import type { PublishLocks } from '@/compositions/editor/publish-lock'

import { conflictWith, savedCopy, storedBody } from '../../../test/draft-conflict'
import { createFakeSaving, settleTimers } from '../../../test/draft-saving'
import { DraftProbe, createStoreProbe, draftCopy, readDraft } from '../../../test/editor'
import { mockNextNavigation } from '../../../test/next-navigation'
import { swipeSheetAway } from '../../../test/silk-sheet'
import { SERVER_SPACES, TECH_ID } from '../../../test/spaces'
import { createTestTRPC } from '../../../test/trpc'
import { controlledTransport, imageFile, stubPreviews } from '../../../test/uploads'
import { DraftConflict } from './DraftConflict'
import { loadConflictDialog, wantConflictDialog } from './conflict-dialog-loader'

vi.mock('next/navigation', () => mockNextNavigation())
const width = vi.hoisted(() => ({ breakpoint: 'md' }))
vi.mock('@/hooks/use-breakpoint', () => ({ useCurrentBreakpoint: () => width.breakpoint }))
// Silk's sheet never travels in jsdom: the stand-in keeps its rules (test/silk-sheet.tsx).
vi.mock('@silk-hq/components', () => import('../../../test/silk-sheet'))
vi.mock('@/hooks/use-mounted', () => ({ useMounted: () => true }))
const chunk = vi.hoisted(() => ({ failures: 0 }))
vi.mock('./conflict-dialog-loader', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./conflict-dialog-loader')>()
  return {
    ...actual,
    loadConflictDialog: () => {
      if (chunk.failures === 0) return actual.loadConflictDialog()
      chunk.failures -= 1
      return Promise.reject(new Error('Loading chunk failed'))
    },
  }
})

// The dialog's code is a chunk of its own (`loadConflictDialog`). Fetched here, before any test,
// so no test waits on how fast that import is: the first conflict of the file used to pay for it
// inside a find's one second, on a slow runner. The hook gets a minute, not its default ten
// seconds: on that runner the test that paid for the import once ran past its five.
beforeAll(async () => {
  await loadConflictDialog()
}, 60_000)

const ID = '01JF0000000000000000000000'
const words = (...texts: string[]) => storedBody(...texts)

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  chunk.failures = 0
  width.breakpoint = 'md'
})
afterEach(() => {
  vi.useRealTimers()
})

interface Held {
  session?: DraftSession
  locks?: PublishLocks
}

function SessionProbe({ onRender }: { onRender: (held: Held) => void }) {
  const { session } = useTextEditor()
  const { locks } = useTextEditorProvider()
  useEffect(() => {
    onRender({ session, locks })
  })
  return null
}

function renderConflict() {
  const trpc = createTestTRPC()
  const fake = createFakeSaving()
  const { StoreProbe, heldStore } = createStoreProbe()
  const uploads = controlledTransport()
  const held: Held = {}
  const initial = draftCopy({ type: 'article', title: 'Mine', body: words('My text') }, 4)
  render(
    <TextEditorProvider uploads={uploads.deps}>
      <StoreProbe />
      <DraftScope draftId={ID} initial={initial} page>
        <SaveAlert />
        <DraftConflict
          focusPage={() => screen.queryByRole('button', { name: 'The editor' })?.focus()}
        />
        <button type="button">The editor</button>
        <button type="button">Another control</button>
        <DraftProbe />
        <SessionProbe onRender={(next) => Object.assign(held, next)} />
      </DraftScope>
    </TextEditorProvider>,
    { wrapper: trpc.wrapper },
  )
  heldStore().enableSaving(fake.saving)
  const session = () => {
    if (!held.session) throw new Error('No session')
    return held.session
  }

  /** This device edits the title, and its save meets `saved` */
  const meet = async (saved: SavedCopy) => {
    act(() => session().updateDraft({ title: 'Mine, edited' }))
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    const call = fake.calls.at(-1)
    if (!call) throw new Error('No save was sent')
    await act(() => call.answer(conflictWith(saved)))
    return screen.findByRole('alertdialog')
  }

  /** This device's cover, uploading: `ready()` lets the upload finish (as `asset-1`) */
  const uploadCover = () => {
    const images = session().images
    if (!images) throw new Error('expected images')
    const uploadId = images.add(imageFile('cover.jpg'))
    act(() => session().updateDraft({ cover: { uploadId, replaces: null } }))
    const ready = async () => {
      await act(() => settleTimers())
      act(() => uploads.finishPut(1))
      await act(() => settleTimers())
      act(() => uploads.confirm(1))
      await act(() => settleTimers())
    }
    return { uploadId, ready }
  }

  return { trpc, fake, held, session, meet, uploadCover, heldStore }
}

const button = (dialog: HTMLElement, name: string) => within(dialog).getByRole('button', { name })
const status = () => document.querySelector('[data-component="conflict-status"]')?.textContent
const describedBy = (element: HTMLElement) =>
  element
    .getAttribute('aria-describedby')
    ?.split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ')

describe('the dialog', () => {
  test('shows what differs, side by side, and only it says so: the save alert says nothing', async () => {
    const { trpc, meet } = renderConflict()
    const dialog = await meet(
      savedCopy(ID, { title: 'Saved title', body: words('Saved text'), spaceId: TECH_ID }),
    )
    act(() => trpc.callsTo('space.list')[0]?.resolve(SERVER_SPACES))

    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy()
    expect(within(dialog).getByRole('heading', { name: CONFLICT_COPY.title })).toBeTruthy()
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('data-component')).toBe('conflict-title'),
    )
    expect(dialog.querySelector('time')?.getAttribute('dateTime')).toBe('2026-12-18T09:30:00.000Z')

    const title = dialog.querySelector('[data-field="title"]')
    expect(title?.textContent).toBe('TitleThis deviceMine, editedSaved copySaved title')
    await waitFor(() =>
      expect(dialog.querySelector('[data-field="spaceId"]')?.textContent).toContain('Tech'),
    )
    expect(dialog.querySelector('[data-field="tags"]')).toBeNull()

    const body = await waitFor(() => {
      const found = dialog.querySelector('[data-component="body-diff"]')
      if (!found) throw new Error('Not compared yet')
      return found
    })
    expect(body.querySelector('ins')?.textContent).toBe(`${CONFLICT_COPY.onlyDevice}: My`)
    expect(body.querySelector('del')?.textContent).toBe(`${CONFLICT_COPY.onlySaved}: Saved`)

    expect(describedBy(button(dialog, CONFLICT_COPY.keep.label))).toBe(CONFLICT_COPY.keep.line)
    expect(describedBy(button(dialog, CONFLICT_COPY.keepBoth.label))).toBe(
      CONFLICT_COPY.keepBoth.line,
    )
    const region = within(dialog).getByRole('region', { name: CONFLICT_COPY.compared })
    expect(region.tabIndex).toBe(0)
    expect(document.body.textContent).not.toContain(STOP_REASON_COPY.conflict.message)
    expect(document.querySelector('[data-component="save-alert"]')).toBeNull()
  })

  test('Escape and a press outside do not close it, and it has no close button', async () => {
    const { meet } = renderConflict()
    const dialog = await meet(savedCopy(ID))

    fireEvent.keyDown(dialog, { key: 'Escape' })
    fireEvent.pointerDown(document.body)

    expect(screen.getByRole('alertdialog')).toBe(dialog)
    expect(within(dialog).queryByRole('button', { name: 'Close' })).toBeNull()
  })

  test('a link whose address differs shows both addresses, and is not followed', async () => {
    const { meet, session } = renderConflict()
    const link = (url: string) => [
      { type: 'p', children: [{ text: 'See ' }, { type: 'a', url, children: [{ text: 'this' }] }] },
    ]
    act(() => session().setContent(link('https://a.example/')))
    const dialog = await meet(savedCopy(ID, { body: link('https://b.example/') }))

    const body = await waitFor(() => {
      const found = dialog.querySelector('[data-component="body-diff"]')
      if (!found) throw new Error('Not compared yet')
      return found
    })
    expect(body.querySelector('a')).toBeNull()
    expect(body.textContent).toContain('(https://a.example/)')
    expect(body.textContent).toContain('(https://b.example/)')
  })

  test('a copy written by a newer editor says so, and Keep both is not offered', async () => {
    const { meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { bodyFormat: BODY_FORMAT + 1 }))

    expect(dialog.textContent).toContain(CONFLICT_COPY.newerEditor)
    const keepBoth = button(dialog, CONFLICT_COPY.keepBoth.label)
    expect(keepBoth.matches(':disabled')).toBe(true)
    expect(describedBy(keepBoth)).toBe(CONFLICT_COPY.keepBoth.unopenable)
    expect(button(dialog, CONFLICT_COPY.keep.label).matches(':disabled')).toBe(false)
  })

  test('a gallery that differs is a row of its own, by count', async () => {
    const { meet } = renderConflict()
    const dialog = await meet(
      savedCopy(ID, { media: ['01JFASSET0000000000000000A', '01JFASSET0000000000000000B'] }),
    )

    const row = dialog.querySelector('[data-field="media"]')
    expect(row?.textContent).toBe('ImagesThis deviceNo imagesSaved copy2 images')
  })

  test('J1e: the cover and the gallery are this device’s as its save would write them, not as the page loaded them', async () => {
    const { meet, session } = renderConflict()
    // Loaded with no cover and no gallery; this device then set both.
    act(() =>
      session().updateDraft({
        cover: { assetId: '01JFASSET0000000000000000C' },
        media: [{ assetId: '01JFASSET0000000000000000D' }],
      }),
    )
    const dialog = await meet(savedCopy(ID, { coverAssetId: null, media: [] }))

    expect(dialog.querySelector('[data-field="cover"]')?.textContent).toBe('CoverCover changed')
    expect(dialog.querySelector('[data-field="media"]')?.textContent).toBe(
      'ImagesThis device1 imageSaved copyNo images',
    )
    // Said in words, once each: no ids, no second row from the plain field list.
    expect(dialog.querySelectorAll('[data-field="coverAssetId"]')).toHaveLength(0)
    expect(dialog.textContent).not.toContain('01JFASSET')
  })

  test('a copy with images says Keep both saves it without them', async () => {
    const { meet } = renderConflict()
    const image = { type: 'img', assetId: 'A1', children: [{ text: '' }] }
    const dialog = await meet(savedCopy(ID, { body: [...words('Saved text'), image] }))

    expect(describedBy(button(dialog, CONFLICT_COPY.keepBoth.label))).toBe(
      CONFLICT_COPY.keepBoth.withoutImages,
    )
  })
})

describe('the choices', () => {
  test('Keep this version closes at the press, saves as any save, and says so once it is saved', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID))

    fireEvent.click(button(dialog, CONFLICT_COPY.keep.label))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'The editor' }))
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    // Nothing is claimed before the save is confirmed.
    expect(status()).toBe('')
    const save = fake.calls[1]
    expect(save?.request).toMatchObject({ id: ID, baseRevision: 5 })
    expect(save?.request.changes).toMatchObject({ title: 'Mine, edited' })
    await act(() => save?.answer(fake.applied(save.request)))

    expect(status()).toBe(CONFLICT_COPY.done.keep)
  })

  test('P1/P2: a Keep this version that fails is the save alert’s: the queue retries it, and the line waits', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID))

    fireEvent.click(button(dialog, CONFLICT_COPY.keep.label))
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    await act(() => fake.calls[1]?.answer({ kind: 'retry' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(status()).toBe('')

    // The ordinary backoff sends the same request; once it is saved, the line says so.
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS))
    expect(fake.calls[2]?.request).toEqual(fake.calls[1]?.request)
    await act(() => fake.calls[2]?.answer(fake.applied(fake.calls[2].request)))
    expect(status()).toBe(CONFLICT_COPY.done.keep)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  test('the line a choice leaves clears at the next edit', async () => {
    const { meet, session } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title', body: words('Saved text') }))
    fireEvent.click(button(dialog, CONFLICT_COPY.useSaved.label))
    await waitFor(() => expect(status()).toBe(CONFLICT_COPY.done.useSaved))

    act(() => session().updateDraft({ title: 'Saved title, edited' }))

    expect(status()).toBe('')
  })

  test('a failure met with one copy is not shown with the newer one', async () => {
    const { fake, meet } = renderConflict()
    const first = await meet(savedCopy(ID, { title: 'Saved title' }))
    fireEvent.click(button(first, CONFLICT_COPY.keepBoth.label))
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    await act(() => fake.calls[1]?.answer({ kind: 'retry' }))
    await within(first).findByRole('alert')

    fireEvent.click(button(first, CONFLICT_COPY.keep.label))
    await waitFor(() => expect(fake.calls).toHaveLength(3))
    const newer = savedCopy(ID, { revision: 6, title: 'Saved again' })
    await act(() => fake.calls[2]?.answer(conflictWith(newer)))

    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(dialog.textContent).toContain('Saved again'))
    expect(within(dialog).queryByRole('alert')).toBeNull()
  })

  test('Use the saved copy shows it here, with no request', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title', body: words('Saved text') }))

    fireEvent.click(button(dialog, CONFLICT_COPY.useSaved.label))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    const shown = readDraft(screen.getByTestId('draft'))
    expect(shown.title).toBe('Saved title')
    expect(JSON.parse(String(shown.body))).toEqual(words('Saved text'))
    expect(fake.calls).toHaveLength(1)
    expect(status()).toBe(CONFLICT_COPY.done.useSaved)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'The editor' }))
  })

  test('J1a: Use the saved copy reads the draft’s images again, so another device’s are drawn', async () => {
    const { trpc, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { coverAssetId: '01JFASSET0000000000000000E' }))
    expect(trpc.callsTo('asset.listForDraft')).toHaveLength(0)

    fireEvent.click(button(dialog, CONFLICT_COPY.useSaved.label))

    await waitFor(() => expect(trpc.callsTo('asset.listForDraft')).toHaveLength(1))
    expect(trpc.callsTo('asset.listForDraft')[0]?.input).toEqual({ draftId: ID })
  })

  test('Keep both saves the copy as a new draft, then this version here', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))

    fireEvent.click(button(dialog, CONFLICT_COPY.keepBoth.label))
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    const first = fake.calls[1]
    expect(first?.request).toMatchObject({ baseRevision: 0 })
    expect(first?.request.changes).toMatchObject({ title: 'Copy of Saved title' })
    await act(() => first?.answer(fake.applied(first.request)))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    // C1: before this draft's save lands, only the true part.
    expect(status()).toBe(CONFLICT_COPY.done.keepBoth)
    await waitFor(() => expect(fake.calls).toHaveLength(3))
    const second = fake.calls[2]
    expect(second?.request).toMatchObject({ id: ID, baseRevision: 5 })
    await act(() => second?.answer(fake.applied(second.request)))

    expect(status()).toBe(CONFLICT_COPY.done.keepBothSaved)
    expect(readDraft(screen.getByTestId('draft')).title).toBe('Mine, edited')
  })

  test('a refused Keep both says the refusal’s own reason, with no generic try again', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))

    fireEvent.click(button(dialog, CONFLICT_COPY.keepBoth.label))
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    await act(() => fake.calls[1]?.answer({ kind: 'refused', reason: 'draft-limit-reached' }))

    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      STOP_REASON_COPY['draft-limit-reached'].message,
    )
  })

  test('a Keep both that fails keeps the dialog open, says why, and only a press sends it again', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))

    fireEvent.click(button(dialog, CONFLICT_COPY.keepBoth.label))
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    await act(() => fake.calls[1]?.answer({ kind: 'retry' }))

    expect((await within(dialog).findByRole('alert')).textContent).toBe(CONFLICT_COPY.failed.failed)
    expect(screen.getByRole('alertdialog')).toBe(dialog)
    // Nothing is sent but by a press: not by a timer past the backoff, not by `online`.
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4))
    await act(() => fake.goOnline())
    expect(fake.calls).toHaveLength(2)

    fireEvent.click(button(dialog, CONFLICT_COPY.keepBoth.label))
    await waitFor(() => expect(fake.calls).toHaveLength(3))
    expect(fake.calls[2]?.request).toEqual(fake.calls[1]?.request)
  })

  test('an offline Keep both says so in its own words, and sends nothing once back online', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))
    fake.online.value = false

    fireEvent.click(button(dialog, CONFLICT_COPY.keepBoth.label))

    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      CONFLICT_COPY.failed.offline,
    )
    await act(() => fake.goOnline())
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4))
    expect(fake.calls).toHaveLength(1)
  })

  test('C4: a Keep both with no answer gives the buttons back at the request’s own timeout', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))

    fireEvent.click(button(dialog, CONFLICT_COPY.keepBoth.label))
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    expect(button(dialog, CONFLICT_COPY.keep.label).getAttribute('aria-disabled')).toBe('true')

    await act(() => vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS))
    for (const label of [
      CONFLICT_COPY.keep.label,
      CONFLICT_COPY.useSaved.label,
      CONFLICT_COPY.keepBoth.label,
    ]) {
      expect(button(dialog, label).matches(':disabled')).toBe(false)
      expect(button(dialog, label).hasAttribute('aria-disabled')).toBe(false)
    }
    expect(within(dialog).getByRole('alert').textContent).toBe(CONFLICT_COPY.failed.failed)
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4))
    expect(fake.calls).toHaveLength(2)
  })

  test('P3: after a failed Keep both, Keep this version abandons the copy: no “Copy of” draft is made', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))
    fireEvent.click(button(dialog, CONFLICT_COPY.keepBoth.label))
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    await act(() => fake.calls[1]?.answer({ kind: 'retry' }))
    await within(dialog).findByRole('alert')

    fireEvent.click(button(dialog, CONFLICT_COPY.keep.label))
    await waitFor(() => expect(fake.calls).toHaveLength(3))
    expect(fake.calls[2]?.request).toMatchObject({ id: ID, baseRevision: 5 })
    await act(() => fake.calls[2]?.answer(fake.applied(fake.calls[2].request)))
    await act(() => fake.goOnline())
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS * 4))
    expect(fake.calls.filter((call) => call.request.baseRevision === 0)).toHaveLength(1)
  })

  test('C5: Keep both refused as signed out says so; Keep this version then leads to the save alert’s sign in', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))
    fireEvent.click(button(dialog, CONFLICT_COPY.keepBoth.label))
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    await act(() => fake.calls[1]?.answer({ kind: 'refused', reason: 'signed-out' }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      STOP_REASON_COPY['signed-out'].message,
    )

    fireEvent.click(button(dialog, CONFLICT_COPY.keep.label))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(fake.calls).toHaveLength(3))
    await act(() => fake.calls[2]?.answer({ kind: 'refused', reason: 'signed-out' }))

    expect(await screen.findByRole('link', { name: SIGN_IN_LABEL })).toBeTruthy()
    expect(document.body.textContent).toContain(STOP_REASON_COPY['signed-out'].message)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  test('the provider hands the store its lock: under it, the session refuses a choice', async () => {
    const { held, session, meet, fake } = renderConflict()
    const saved = savedCopy(ID)
    await meet(saved)

    act(() => {
      held.locks?.lock(session())
    })

    await expect(session().keepThisVersion(saved)).resolves.toEqual({
      ok: false,
      reason: 'publishing',
    })
    expect(fake.calls).toHaveLength(1)
  })

  test('while this tab publishes the draft, every choice is disabled and says why', async () => {
    const { held, session, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID))

    act(() => {
      held.locks?.lock(session())
    })

    for (const label of [CONFLICT_COPY.keep.label, CONFLICT_COPY.useSaved.label]) {
      expect(button(dialog, label).matches(':disabled')).toBe(true)
    }
    expect(button(dialog, CONFLICT_COPY.keepBoth.label).matches(':disabled')).toBe(true)
    expect(dialog.textContent).toContain(CONFLICT_COPY.publishing)
  })

  test('a newer copy met by Keep this version opens the dialog again, says so, and takes focus', async () => {
    const { fake, meet } = renderConflict()
    const first = await meet(savedCopy(ID, { title: 'Saved title' }))

    fireEvent.click(button(first, CONFLICT_COPY.keep.label))
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    const newer = savedCopy(ID, { revision: 6, title: 'Saved again' })
    await act(() => fake.calls[1]?.answer(conflictWith(newer)))

    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(dialog.textContent).toContain(CONFLICT_COPY.changedAgain))
    expect(dialog.querySelector('[data-field="title"]')?.textContent).toContain('Saved again')
    expect(document.activeElement?.getAttribute('data-component')).toBe('conflict-title')
    expect(within(dialog).queryByRole('alert')).toBeNull()
  })
})

test('when the dialog’s code cannot load, the warning of before shows, and Try again loads it', async () => {
  chunk.failures = 1
  const { meet } = renderConflict()
  const dialog = meet(savedCopy(ID))
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))

  const fallback = await waitFor(() => {
    const found = document.querySelector<HTMLElement>('[data-component="conflict-fallback"]')
    if (!found) throw new Error('No fallback')
    return found
  })
  expect(fallback.textContent).toContain(STOP_REASON_COPY.conflict.message)
  expect(within(fallback).queryByRole('button', { name: 'Reload' })).toBeNull()

  fireEvent.click(within(fallback).getByRole('button', { name: 'Try again' }))

  expect(await dialog).toBeTruthy()
  expect(document.querySelector('[data-component="conflict-fallback"]')).toBeNull()
})

test('N1: when the dialog’s code could not load, a press elsewhere that wants it (Publish) loads it again', async () => {
  chunk.failures = 1
  const { meet } = renderConflict()
  const dialog = meet(savedCopy(ID))
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  await waitFor(() =>
    expect(document.querySelector('[data-component="conflict-fallback"]')).not.toBeNull(),
  )

  act(() => wantConflictDialog())

  expect(await dialog).toBeTruthy()
  expect(document.querySelector('[data-component="conflict-fallback"]')).toBeNull()
})

test('below `sm` the dialog is a sheet that opens, is an alertdialog, and cannot be swiped away', async () => {
  width.breakpoint = 'base'
  const { meet } = renderConflict()
  const dialog = await meet(savedCopy(ID))

  expect(dialog.getAttribute('aria-labelledby')).toBeTruthy()
  expect(within(dialog).getByText(CONFLICT_COPY.title)).toBeTruthy()
  act(() => swipeSheetAway())
  fireEvent.keyDown(dialog, { key: 'Escape' })

  expect(screen.getByRole('alertdialog')).toBe(dialog)
  expect(within(dialog).getByRole('button', { name: CONFLICT_COPY.keep.label })).toBeTruthy()
})

describe('D1: once a choice is decided, nothing in the dialog acts again', () => {
  test.for(['md', 'base'] as const)(
    'at %s, a second press of Keep both as the dialog closes makes no second copy',
    async (breakpoint) => {
      width.breakpoint = breakpoint
      try {
        const { fake, meet } = renderConflict()
        const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))
        const keepBoth = button(dialog, CONFLICT_COPY.keepBoth.label)
        fireEvent.click(keepBoth)
        await waitFor(() => expect(fake.calls).toHaveLength(2))
        const first = fake.calls[1]
        // The answer and the next presses in one act: the presses meet the dialog as it was drawn
        // before it closed, as a press does while the dialog travels closed.
        await act(async () => {
          await first?.answer(fake.applied(first.request))
          keepBoth.click()
          button(dialog, CONFLICT_COPY.keep.label).click()
          button(dialog, CONFLICT_COPY.useSaved.label).click()
        })
        await act(() => vi.advanceTimersByTimeAsync(0))

        expect(fake.calls.filter((call) => call.request.baseRevision === 0)).toHaveLength(1)
        expect(readDraft(screen.getByTestId('draft')).title).toBe('Mine, edited')
      } finally {
        width.breakpoint = 'md'
      }
    },
  )

  test('a second press after Keep this version runs nothing: no Keep both, no saved copy', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))

    act(() => {
      button(dialog, CONFLICT_COPY.keep.label).click()
      button(dialog, CONFLICT_COPY.keepBoth.label).click()
      button(dialog, CONFLICT_COPY.useSaved.label).click()
    })
    await act(() => vi.advanceTimersByTimeAsync(0))

    expect(fake.calls.filter((call) => call.request.baseRevision === 0)).toHaveLength(0)
    expect(readDraft(screen.getByTestId('draft')).title).toBe('Mine, edited')
  })

  test('while a choice runs, the pressed button keeps focus: it is unavailable, not disabled', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))
    const keepBoth = button(dialog, CONFLICT_COPY.keepBoth.label)
    keepBoth.focus()
    fireEvent.click(keepBoth)
    await waitFor(() => expect(fake.calls).toHaveLength(2))

    expect(keepBoth.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(keepBoth)
  })
})

describe('round 7: what the dialog says, pinned', () => {
  test('d5: Keep both whose save here meets a newer copy says nothing of Keep both while that conflict is open', async () => {
    const { fake, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))

    fireEvent.click(button(dialog, CONFLICT_COPY.keepBoth.label))
    await waitFor(() => expect(fake.calls).toHaveLength(2))
    const first = fake.calls[1]
    await act(() => first?.answer(fake.applied(first.request)))
    await waitFor(() => expect(status()).toBe(CONFLICT_COPY.done.keepBoth))
    await waitFor(() => expect(fake.calls).toHaveLength(3))
    const second = fake.calls[2]

    // This version's save meets a copy saved elsewhere since: the dialog is up again.
    await act(() =>
      second?.answer(conflictWith(savedCopy(ID, { revision: 6, title: 'Changed again' }))),
    )
    await screen.findByRole('alertdialog')

    expect(status()).toBe('')
  })

  test('g10: a choice whose save times out says it could not save, not that it did not work', async () => {
    const { meet, heldStore } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))
    vi.spyOn(heldStore(), 'keepBoth').mockResolvedValue({ ok: false, reason: 'timeout' })

    fireEvent.click(button(dialog, CONFLICT_COPY.keepBoth.label))

    await waitFor(() =>
      expect(within(dialog).getByRole('alert').textContent).toBe(CONFLICT_COPY.failed.failed),
    )
  })
})

describe('round 6: what the dialog shows and does, pinned', () => {
  let previews: ReturnType<typeof stubPreviews>
  beforeEach(() => {
    previews = stubPreviews()
  })
  afterEach(() => {
    previews.restore()
  })

  test('d1f: once Keep this version is decided, the buttons read unavailable while the sheet travels closed', async () => {
    width.breakpoint = 'base'
    try {
      const { meet } = renderConflict()
      const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))

      fireEvent.click(button(dialog, CONFLICT_COPY.keep.label))

      // The sheet is still in the page: its travel has not ended.
      expect(dialog.isConnected).toBe(true)
      for (const label of [
        CONFLICT_COPY.keep.label,
        CONFLICT_COPY.useSaved.label,
        CONFLICT_COPY.keepBoth.label,
      ]) {
        expect(button(dialog, label).getAttribute('aria-disabled')).toBe('true')
      }
    } finally {
      width.breakpoint = 'md'
    }
  })

  test('d2d: focus ends in the editor after a choice, not on the control focused before the dialog opened', async () => {
    const { meet } = renderConflict()
    screen.getByRole('button', { name: 'Another control' }).focus()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))

    fireEvent.click(button(dialog, CONFLICT_COPY.keep.label))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'The editor' }))
  })

  test('j1c: a Use the saved copy that fails asks for no picture list', async () => {
    const { trpc, held, session, meet } = renderConflict()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title' }))

    // The press starts the choice; the draft is locked for publishing before it takes the copy.
    act(() => {
      button(dialog, CONFLICT_COPY.useSaved.label).click()
      held.locks?.lock(session())
    })
    await act(() => vi.advanceTimersByTimeAsync(0))

    expect(readDraft(screen.getByTestId('draft')).title).toBe('Mine, edited')
    expect(trpc.callsTo('asset.listForDraft')).toHaveLength(0)
  })

  test('j1k: with the dialog open, this device’s cover upload becoming ready changes what it says of the cover', async () => {
    const { meet, uploadCover } = renderConflict()
    const { ready } = uploadCover()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title', coverAssetId: null }))
    // On its way: not this device's cover yet, so the cover does not differ.
    expect(dialog.querySelector('[data-field="cover"]')).toBeNull()

    await ready()

    expect(dialog.querySelector('[data-field="cover"]')?.textContent).toBe('CoverCover changed')
  })

  test('j1m: a cover uploaded here and ready, which the saved copy already holds, is not shown as differing', async () => {
    const { meet, uploadCover } = renderConflict()
    const { ready } = uploadCover()
    await ready()
    const dialog = await meet(savedCopy(ID, { title: 'Saved title', coverAssetId: 'asset-1' }))

    expect(dialog.querySelector('[data-field="cover"]')).toBeNull()
    expect(dialog.querySelector('[data-field="title"]')).not.toBeNull()
  })
})
