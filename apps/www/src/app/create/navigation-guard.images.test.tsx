// Leaving with images: an upload a draft shows that is not ready is lost on leaving (one on its way
// is canceled, one that failed was never added), so the guard asks, in the app and on close.
import { act, fireEvent, render, screen } from '@testing-library/react'

import { useNavigationGuard } from 'next-navigation-guard'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import {
  LEAVE_IMAGES_DIALOG_COPY,
  LEAVE_ON_DEVICE_DIALOG_COPY,
  leaveImagesCopy,
} from '@/compositions/editor/draft-save-copy'
import { SAVE_DELAY_MS } from '@/compositions/editor/draft-save-queue'

import { createFakeSaving, settleTimers } from '../../../test/draft-saving'
import { EditorTestProvider, createStoreProbe } from '../../../test/editor'
import { controlledTransport, imageFile, stubPreviews, textFile } from '../../../test/uploads'
import { CreateNavigationGuard } from './navigation-guard'

const { StoreProbe, heldStore } = createStoreProbe()

const guardState = { active: false, accept: vi.fn(), reject: vi.fn() }

vi.mock('next-navigation-guard', () => ({
  useNavigationGuard: vi.fn(() => guardState),
}))

const ID = '01JF0000000000000000000000'
const OTHER = '01JF0000000000000000000001'

let previews: ReturnType<typeof stubPreviews>

beforeEach(() => {
  previews = stubPreviews()
  vi.useFakeTimers()
  vi.mocked(useNavigationGuard).mockClear()
  guardState.active = false
  guardState.accept.mockReset()
  guardState.reject.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  previews.restore()
})

type GuardOptions = NonNullable<Parameters<typeof useNavigationGuard>[0]>
type NavigationType = Parameters<Extract<GuardOptions['enabled'], CallableFunction>>[0]['type']

function renderGuard() {
  const uploads = controlledTransport()
  const fake = createFakeSaving()
  const tree = () => (
    <EditorTestProvider draftId={ID} draft={{ title: 'Stored' }} uploads={uploads.deps}>
      <StoreProbe />
      <CreateNavigationGuard />
    </EditorTestProvider>
  )
  const view = render(tree())
  const store = heldStore()
  store.enableSaving(fake.saving)
  const session = store.get(ID)
  const images = session?.images
  if (!session || !images) throw new Error('expected the page draft and its images')
  const asks = (to: string, type: NavigationType = 'push') => {
    const enabled = vi.mocked(useNavigationGuard).mock.calls.at(-1)?.[0]?.enabled
    if (typeof enabled !== 'function') throw new Error('The guard decides per navigation')
    return enabled({ to, type })
  }
  const openDialog = () => {
    guardState.active = true
    view.rerender(tree())
  }
  return { ...fake, uploads, store, session, images, asks, openDialog }
}

/** Asks on both ways out: leaving the create routes, and closing the tab */
const both = (context: ReturnType<typeof renderGuard>) => [
  context.asks('/'),
  context.asks('/', 'beforeunload'),
]

test('an upload in flight: it asks on leaving and on close', async () => {
  const context = renderGuard()
  const uploadId = context.images.add(imageFile())
  act(() => context.session.updateDraft({ cover: { uploadId, replaces: null } }))
  await act(() => settleTimers())
  expect(both(context)).toEqual([true, true])
  // Moving inside Create keeps the upload: no prompt.
  expect(context.asks('/create/publish')).toBe(false)
})

test('a failed upload still shown asks; once removed it does not', async () => {
  const context = renderGuard()
  const uploadId = context.images.add(textFile())
  act(() => context.session.updateDraft({ media: [{ uploadId }] }))
  await act(() => settleTimers())
  expect(both(context)).toEqual([true, true])

  act(() => context.session.updateDraft({ media: [] }))
  expect(both(context)).toEqual([false, false])
})

test('a ready upload does not ask', async () => {
  const context = renderGuard()
  const uploadId = context.images.add(imageFile())
  act(() => context.session.updateDraft({ media: [{ uploadId }] }))
  await act(() => settleTimers())
  act(() => context.uploads.finishPut(1))
  await act(() => settleTimers())
  act(() => context.uploads.confirm(1))
  await act(() => settleTimers())
  // The ready gallery is saved by the next save; nothing is lost on leaving once it is sent.
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  expect(context.images.resolve({ uploadId })).toMatchObject({ upload: { phase: 'ready' } })
  expect(context.store.imageLeaveRisk()).toEqual({ uploading: 0, failed: 0 })
  expect(context.asks('/')).toBe(false)
})

test('an upload in another open draft of the layout asks', async () => {
  const context = renderGuard()
  const other = context.store.open(OTHER)
  const uploadId = other.images!.add(imageFile())
  act(() => other.updateDraft({ media: [{ uploadId }] }))
  await act(() => settleTimers())
  expect(context.store.imageLeaveRisk().uploading).toBe(1)
  expect(both(context)).toEqual([true, true])
})

test('an image removed while it uploads does not ask', async () => {
  const context = renderGuard()
  const uploadId = context.images.add(imageFile())
  act(() => context.session.updateDraft({ media: [{ uploadId }] }))
  await act(() => settleTimers())
  act(() => {
    context.session.updateDraft({ media: [] })
    context.images.cancel(uploadId)
  })
  expect(both(context)).toEqual([false, false])
})

test('the dialog says an image is still uploading; Keep editing stays and the upload goes on', async () => {
  const context = renderGuard()
  const uploadId = context.images.add(imageFile())
  act(() => context.session.updateDraft({ cover: { uploadId, replaces: null } }))
  await act(() => settleTimers())
  expect(context.asks('/')).toBe(true)
  context.openDialog()

  expect(screen.getByText('An image is still uploading')).toBeTruthy()
  expect(screen.getByText("If you leave now, it won't be added to your draft.")).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  expect(screen.getByRole('button', { name: LEAVE_IMAGES_DIALOG_COPY.leave })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: LEAVE_IMAGES_DIALOG_COPY.keepEditing }))
  expect(guardState.reject).toHaveBeenCalled()
  expect(guardState.accept).not.toHaveBeenCalled()
  const signal = context.uploads.calls.put.mock.calls[0]?.[2].signal
  expect(signal?.aborted).toBe(false)
  expect(context.images.resolve({ uploadId })).toMatchObject({ upload: { phase: 'uploading' } })
})

test("the dialog says an image didn't upload when only a failed one is at risk; Leave lets go", async () => {
  const context = renderGuard()
  const uploadId = context.images.add(textFile())
  act(() => context.session.updateDraft({ media: [{ uploadId }] }))
  await act(() => settleTimers())
  expect(context.asks('/')).toBe(true)
  context.openDialog()

  expect(screen.getByText("An image didn't upload")).toBeTruthy()
  expect(screen.getByText("If you leave now, it won't be in your draft.")).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: LEAVE_IMAGES_DIALOG_COPY.leave }))
  expect(guardState.accept).toHaveBeenCalled()
})

test('with a save at risk too, the dialog names both; it has no Try again', async () => {
  const context = renderGuard()
  const uploadId = context.images.add(imageFile())
  act(() => {
    context.session.updateDraft({ title: 'Changed', media: [{ uploadId }] })
  })
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  await act(() => context.calls[0]?.answer({ kind: 'retry' }) ?? Promise.resolve())
  expect(context.store.saveLeaveRisk('navigate')).toBe(true)
  expect(context.asks('/')).toBe(true)
  context.openDialog()

  expect(screen.getByText("Your latest changes and an image upload aren't saved yet.")).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
})

test('an upload shown in two places counts once, and the dialog speaks of one image', async () => {
  const context = renderGuard()
  const uploadId = context.images.add(imageFile())
  act(() =>
    context.session.updateDraft({
      cover: { uploadId, replaces: null },
      media: [{ uploadId }, { uploadId }],
    }),
  )
  await act(() => settleTimers())
  expect(context.store.imageLeaveRisk()).toEqual({ uploading: 1, failed: 0 })
  expect(context.asks('/')).toBe(true)
  context.openDialog()
  expect(screen.getByText('An image is still uploading')).toBeTruthy()
})

test('every open draft counts: one uploading in one, one failed in another', async () => {
  const context = renderGuard()
  const other = context.store.open(OTHER)
  const failing = other.images?.add(textFile())
  const uploading = context.images.add(imageFile())
  if (!failing) throw new Error('expected images')
  act(() => {
    other.updateDraft({ media: [{ uploadId: failing }] })
    context.session.updateDraft({ media: [{ uploadId: uploading }] })
  })
  await act(() => settleTimers())
  expect(context.store.imageLeaveRisk()).toEqual({ uploading: 1, failed: 1 })
})

test('the words for several images, and for each mix', () => {
  expect(leaveImagesCopy({ uploading: 2, failed: 0, saves: false })).toEqual({
    title: 'Images are still uploading',
    description: "If you leave now, they won't be added to your draft.",
  })
  expect(leaveImagesCopy({ uploading: 0, failed: 3, saves: false })).toEqual({
    title: "Some images didn't upload",
    description: "If you leave now, they won't be in your draft.",
  })
  expect(leaveImagesCopy({ uploading: 1, failed: 1, saves: false })).toEqual({
    title: 'An image is still uploading',
    description: "If you leave now, they won't be in your draft.",
  })
  expect(leaveImagesCopy({ uploading: 1, failed: 1, saves: true }).description).toBe(
    "Your latest changes and some image uploads aren't saved yet.",
  )
})

test('an image at risk while every text is copied on this device (#73): the image words, naming only the picture', async () => {
  const context = renderGuard()
  const uploadId = context.images.add(imageFile())
  act(() => {
    context.session.updateDraft({ title: 'Changed', cover: { uploadId, replaces: null } })
  })
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  await act(() => context.calls[0]?.answer({ kind: 'retry' }) ?? Promise.resolve())
  act(() => {
    context.session.setOnDevice(true)
  })
  // The text alone would get the on-device words; the image is not in any copy.
  expect(context.store.leaveRiskOnDevice()).toBe(true)
  expect(context.store.imageLeaveRisk().uploading).toBe(1)
  context.openDialog()

  // The text is kept on this device: leaving costs the picture only.
  const words = leaveImagesCopy({ uploading: 1, failed: 0, saves: false })
  expect(words.description).toBe("If you leave now, it won't be added to your draft.")
  expect(screen.getByText(words.title)).toBeTruthy()
  expect(screen.getByText(words.description)).toBeTruthy()
  expect(
    screen.queryByText(leaveImagesCopy({ uploading: 1, failed: 0, saves: true }).description),
  ).toBeNull()
  expect(screen.queryByText(LEAVE_ON_DEVICE_DIALOG_COPY.title)).toBeNull()
  expect(screen.queryByText(LEAVE_ON_DEVICE_DIALOG_COPY.description)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  expect(screen.getByRole('button', { name: LEAVE_IMAGES_DIALOG_COPY.keepEditing })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: LEAVE_IMAGES_DIALOG_COPY.leave }))
  expect(guardState.accept).toHaveBeenCalled()
})

test('an image at risk and unsaved text not copied: the description names both', async () => {
  const context = renderGuard()
  const uploadId = context.images.add(imageFile())
  act(() => {
    context.session.updateDraft({ title: 'Changed', cover: { uploadId, replaces: null } })
  })
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  await act(() => context.calls[0]?.answer({ kind: 'retry' }) ?? Promise.resolve())
  expect(context.store.leaveRiskOnDevice()).toBe(false)
  context.openDialog()

  const words = leaveImagesCopy({ uploading: 1, failed: 0, saves: true })
  expect(words.description).toBe("Your latest changes and an image upload aren't saved yet.")
  expect(screen.getByText(words.title)).toBeTruthy()
  expect(screen.getByText(words.description)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  expect(screen.getByRole('button', { name: LEAVE_IMAGES_DIALOG_COPY.leave })).toBeTruthy()
})
