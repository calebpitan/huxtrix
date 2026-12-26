import { act, render, screen } from '@testing-library/react'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { DraftScope } from '@/compositions/editor/DraftScope'
import { TextEditorProvider, useSaveStatus } from '@/compositions/editor/TextEditorProvider'
import {
  FAILED_ON_DEVICE_COPY,
  OFFLINE_COPY,
  ON_DEVICE_WORD,
  OPEN_POST_LABEL,
  SAVED_AGAIN_ANNOUNCEMENT,
  SIGN_IN_LABEL,
  STOP_REASON_COPY,
  TRY_AGAIN_LABEL,
} from '@/compositions/editor/draft-save-copy'
import { RETRY_MAX_MS, SAVE_DELAY_MS } from '@/compositions/editor/draft-save-queue'

import { bodyOf, createFakeSaving, settleTimers } from '../../../test/draft-saving'
import { createStoreProbe, draftCopy } from '../../../test/editor'
import { SaveAlert } from './SaveAlert'
import { SaveAnnouncer } from './SaveAnnouncer'
import { DraftStatus } from './draft-status'
import { PublishHeader } from './publish/header'
import { useDraftPaths } from './use-draft-paths'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('./publish/request', () => ({ usePublishRequest: () => ({ requestPublish: vi.fn() }) }))

const ID = '01JF0000000000000000000000'

/** The notice under the header: not a live region, so found by its mark. */
function queryAlert(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-component="save-alert"]')
}

function getAlert(): HTMLElement {
  const alert = queryAlert()
  if (!alert) throw new Error('expected the save notice')
  return alert
}

/** The header line's two parts: the state phrase, if any, and the counts. */
function labelPart(part: 'state' | 'counts'): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `[data-component="draft-status"] > [data-part="${part}"]`,
  )
}

function statePhrase(): string | null {
  return labelPart('state')?.textContent ?? null
}

/** No class on `element` or above it hides it at some width (`lg:hidden`, `hidden lg:block`…). */
function expectAtEveryWidth(element: HTMLElement) {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    expect(node.className.split(' ').filter((name) => name.includes('hidden'))).toEqual([])
  }
}

function PathsProbe() {
  const paths = useDraftPaths()
  return <output data-testid="paths">{paths.publish}</output>
}

function StatusProbe() {
  const status = useSaveStatus()
  return <output data-testid="status">{status ? status.phase : 'none'}</output>
}

/** One draft's header pieces under a store that saves through a fake transport. */
function renderHeader({
  draftId = null,
  copy,
  online = true,
}: {
  draftId?: string | null
  copy?: ReturnType<typeof draftCopy>
  online?: boolean
} = {}) {
  const fake = createFakeSaving({ online })
  const { StoreProbe, heldStore } = createStoreProbe()
  render(
    <TextEditorProvider>
      <StoreProbe />
      <DraftScope draftId={draftId} initial={copy} page>
        <DraftStatus />
        <SaveAlert />
        <SaveAnnouncer />
        <PathsProbe />
        <StatusProbe />
      </DraftScope>
    </TextEditorProvider>,
  )
  const store = heldStore()
  store.enableSaving(fake.saving)
  const session = store.get(draftId)
  if (!session) throw new Error('expected the scope to open its session')
  return { ...fake, store, session }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the header status', () => {
  test('a stored draft says Saved; an edit says Saving… while its request is out, then Saved', async () => {
    const { session, calls, applied } = renderHeader({
      draftId: ID,
      copy: draftCopy({ title: 'Stored' }, 2),
    })
    expect(statePhrase()).toBe('Saved')

    act(() => {
      session.updateDraft({ title: 'Edited' })
    })
    expect(screen.queryByText(/^Saved/)).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    expect(statePhrase()).toBe('Saving…')

    const [call] = calls
    if (!call) throw new Error('expected a save')
    await act(() => call.answer(applied(call.request)))
    expect(statePhrase()).toBe('Saved')
  })

  test('a new, empty draft says no status word', () => {
    renderHeader()
    expect(screen.getByText('0 words')).toBeTruthy()
    expect(labelPart('state')).toBeNull()
  })

  test('the phrase and the counts are two parts on one row that wraps out of sight: neither is cut', () => {
    renderHeader({ draftId: ID, copy: draftCopy({ title: 'Stored' }, 2) })
    const line = document.querySelector<HTMLElement>('[data-component="draft-status"]')
    if (!line) throw new Error('expected the status line')
    for (const name of ['flex', 'flex-wrap', 'h-5', 'overflow-hidden'])
      expect(line.className.split(' ')).toContain(name)
    expect(line.innerHTML).not.toContain('truncate')
    // The empty first item holds the row once the phrase has wrapped away.
    expect(line.firstElementChild?.textContent).toBe('')

    const state = labelPart('state')
    const counts = labelPart('counts')
    expect(state?.textContent).toBe('Saved')
    expect(state?.className.split(' ')).toEqual(
      expect.arrayContaining(['shrink-0', 'whitespace-nowrap']),
    )
    expect(counts?.textContent).toMatch(/^·\d+ words?/)
    expect(counts?.className.split(' ')).toContain('whitespace-nowrap')
    // The phrase first, so the counts are the first to wrap away.
    expect(state?.nextElementSibling).toBe(counts)
  })

  test('offline: Could not save, and the notice says why at every width', async () => {
    const { session } = renderHeader({ draftId: ID, copy: draftCopy({}, 2), online: false })
    act(() => {
      session.updateDraft({ title: 'Typed offline' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    expect(statePhrase()).toBe('Could not save')
    expect(getAlert().textContent).toContain(OFFLINE_COPY.message)
    expectAtEveryWidth(getAlert())
  })

  test('a failed save says Could not save; the alert, at every width, offers Try again', async () => {
    const { session, calls } = renderHeader({ draftId: ID, copy: draftCopy({}, 2) })
    act(() => {
      session.updateDraft({ title: 'Edited' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    await act(() => calls[0]?.answer({ kind: 'retry' }) ?? settleTimers())

    expect(statePhrase()).toBe('Could not save')
    const alert = getAlert()
    expectAtEveryWidth(alert)
    act(() => {
      screen.getByRole('button', { name: TRY_AGAIN_LABEL }).click()
    })
    await act(() => settleTimers())
    expect(calls).toHaveLength(2)
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS))
  })
})

describe('the alert when saving stopped', () => {
  async function stopWith(reason: 'draft-published' | 'signed-out') {
    const view = renderHeader({ draftId: ID, copy: draftCopy({}, 2) })
    act(() => {
      view.session.updateDraft({ title: 'Edited' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    await act(() => view.calls[0]?.answer({ kind: 'refused', reason }) ?? settleTimers())
    return view
  }

  test('published: the message at every width, and a link to the post through its address', async () => {
    await stopWith('draft-published')
    const alert = getAlert()
    expect(alert.textContent).toContain(STOP_REASON_COPY['draft-published'].message)
    expectAtEveryWidth(alert)
    const link = screen.getByRole('link', { name: OPEN_POST_LABEL })
    expect(link.getAttribute('href')).toBe(`/create/${ID}`)
    expect(screen.queryByRole('button', { name: TRY_AGAIN_LABEL })).toBeNull()
  })

  test('signed out: sign in in a new tab, then Try again sends again', async () => {
    const { calls } = await stopWith('signed-out')
    const signIn = screen.getByRole('link', { name: SIGN_IN_LABEL })
    expect(signIn.getAttribute('target')).toBe('_blank')
    expect(signIn.getAttribute('href')).toContain(encodeURIComponent(`/create/${ID}`))

    act(() => {
      screen.getByRole('button', { name: TRY_AGAIN_LABEL }).click()
    })
    await act(() => settleTimers())
    expect(calls).toHaveLength(2)
  })
})

test('a draft the page cannot open has no save status and no alert', () => {
  const { session } = renderHeader({
    draftId: ID,
    copy: draftCopy({ title: 'Stored' }, 2, 'unreadable'),
  })
  act(() => {
    session.updateDraft({ title: 'Edited' })
  })
  expect(screen.getByTestId('status').textContent).toBe('none')
  expect(screen.queryByText(/^Saved/)).toBeNull()
  expect(queryAlert()).toBeNull()
})

test("the new draft's routes are its own address once its first save is answered", async () => {
  const { session, calls, applied } = renderHeader()
  expect(screen.getByTestId('paths').textContent).toBe('/create/publish')

  act(() => {
    session.setContent(bodyOf('First words'))
  })
  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  const [call] = calls
  if (!call) throw new Error('expected the first save')
  await act(() => call.answer(applied(call.request)))

  expect(screen.getByTestId('paths').textContent).toBe(`/create/${call.request.id}/publish`)
})

test('the publish header shows the status without counts', () => {
  const fake = createFakeSaving()
  const { StoreProbe, heldStore } = createStoreProbe()
  render(
    <TextEditorProvider>
      <StoreProbe />
      <DraftScope draftId={ID} initial={draftCopy({ title: 'Stored' }, 2)} page>
        <PublishHeader />
      </DraftScope>
    </TextEditorProvider>,
  )
  heldStore().enableSaving(fake.saving)
  expect(screen.getByText('Draft saved')).toBeTruthy()
})

/** Every text the announcer is given, in order: what a screen reader would speak. */
function watchAnnouncer() {
  const node = document.querySelector('[data-component="save-announcer"]')
  if (!node) throw new Error('expected the announcer')
  const spoken: string[] = []
  let last = node.textContent ?? ''
  const observer = new MutationObserver(() => {
    const text = node.textContent ?? ''
    if (text !== last && text !== '') spoken.push(text)
    last = text
  })
  observer.observe(node, { childList: true, characterData: true, subtree: true })
  return { spoken, node, stop: () => observer.disconnect() }
}

describe('the announcer: speaks only when saving fails and when it recovers', () => {
  test('is the one live region; the status line and the notice are not', async () => {
    const { session, calls } = renderHeader({ draftId: ID, copy: draftCopy({}, 2) })
    act(() => {
      session.updateDraft({ title: 'Edited' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    await act(() => calls[0]?.answer({ kind: 'retry' }) ?? settleTimers())
    // The probes here are <output> elements, a status role of their own: left out.
    const live = document.querySelectorAll<HTMLElement>(
      '[role="status"], [role="alert"], [aria-live]',
    )
    expect([...live].map((node) => node.dataset.component)).toEqual(['save-announcer'])
  })

  test('typing three words, saved as they go: nothing is announced', async () => {
    const { session, calls, applied } = renderHeader({ draftId: ID, copy: draftCopy({}, 2) })
    const announcer = watchAnnouncer()
    for (const words of ['One', 'One two', 'One two three']) {
      act(() => {
        session.setContent(bodyOf(words))
      })
      await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
      const call = calls.at(-1)
      if (!call) throw new Error('expected a save')
      await act(() => call.answer(applied(call.request)))
    }
    expect(calls).toHaveLength(3)
    expect(announcer.spoken).toEqual([])
    announcer.stop()
  })

  test('a failure is announced once across four retries, the notice stays one node; recovery once', async () => {
    const { session, calls, applied } = renderHeader({ draftId: ID, copy: draftCopy({}, 2) })
    const announcer = watchAnnouncer()
    act(() => {
      session.updateDraft({ title: 'Edited' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    await act(() => calls[0]?.answer({ kind: 'retry' }) ?? settleTimers())
    const notice = getAlert()
    expect(statePhrase()).toBe('Could not save')

    for (let retry = 1; retry <= 4; retry += 1) {
      await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS))
      expect(calls).toHaveLength(retry + 1)
      // The attempt is out: still failed, the same notice, the same label.
      expect(getAlert()).toBe(notice)
      expect(statePhrase()).toBe('Could not save')
      const attempt = calls.at(-1)
      if (!attempt) throw new Error('expected the retry')
      await act(() => attempt.answer({ kind: 'retry' }))
      expect(getAlert()).toBe(notice)
    }
    expect(announcer.spoken).toHaveLength(1)

    await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS))
    const call = calls.at(-1)
    if (!call) throw new Error('expected the retry')
    await act(() => call.answer(applied(call.request)))
    expect(queryAlert()).toBeNull()
    expect(announcer.spoken).toHaveLength(2)
    expect(announcer.spoken[1]).toBe(SAVED_AGAIN_ANNOUNCEMENT)
    announcer.stop()
  })
})

describe('a short post: a status only when its save failed, is offline or stopped', () => {
  test('saving and saved show nothing; failing shows Could not save in the header and the notice', async () => {
    const { session, calls } = renderHeader({ draftId: ID, copy: draftCopy({ type: 'post' }, 2) })
    expect(screen.queryByText(/Saved|Saving/)).toBeNull()
    act(() => {
      session.setContent(bodyOf('A short post'))
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    expect(screen.queryByText(/Saved|Saving/)).toBeNull()

    await act(() => calls[0]?.answer({ kind: 'retry' }) ?? settleTimers())
    // The header says it, and the notice, at every width.
    expect(screen.getByText('Could not save')).toBeTruthy()
    expectAtEveryWidth(getAlert())
  })

  test('offline: the header says so too', async () => {
    const { session } = renderHeader({
      draftId: ID,
      copy: draftCopy({ type: 'post' }, 2),
      online: false,
    })
    act(() => {
      session.setContent(bodyOf('Typed offline'))
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    expect(screen.getByText('Could not save')).toBeTruthy()
  })
})

describe('after trouble that ends without a failure answered', () => {
  test('offline, the change reverted, online: the notice leaves and "Saved" is said once', async () => {
    const { session, calls, goOnline } = renderHeader({
      draftId: ID,
      copy: draftCopy({ title: 'Stored' }, 2),
      online: false,
    })
    const announcer = watchAnnouncer()
    act(() => {
      session.updateDraft({ title: 'StoredX' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    expect(queryAlert()).not.toBeNull()
    expect(announcer.spoken).toHaveLength(1)

    act(() => {
      session.updateDraft({ title: 'Stored' })
    })
    await act(() => goOnline())
    expect(calls).toHaveLength(0)
    expect(queryAlert()).toBeNull()
    expect(statePhrase()).toBe('Saved')
    expect(announcer.spoken).toEqual([announcer.spoken[0], SAVED_AGAIN_ANNOUNCEMENT])
    announcer.stop()
  })

  test('a retry saved while a newer change waits: "Saved" once, when that change is saved', async () => {
    const { session, calls, applied } = renderHeader({ draftId: ID, copy: draftCopy({}, 2) })
    const announcer = watchAnnouncer()
    act(() => {
      session.updateDraft({ title: 'First' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    await act(() => calls[0]?.answer({ kind: 'retry' }) ?? settleTimers())
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS))
    // Typed while the retry is out; the retry is then saved, and the new change waits.
    act(() => {
      session.updateDraft({ title: 'First, then more' })
    })
    const retry = calls[1]
    if (!retry) throw new Error('expected the retry')
    await act(() => retry.answer(applied(retry.request)))
    expect(queryAlert()).toBeNull()
    expect(announcer.spoken).toHaveLength(1)

    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    const next = calls[2]
    if (!next) throw new Error('expected the next save')
    await act(() => next.answer(applied(next.request)))
    expect(announcer.spoken).toEqual([announcer.spoken[0], SAVED_AGAIN_ANNOUNCEMENT])
    announcer.stop()
  })
})

describe('"Saved on this device" (#73)', () => {
  async function failWithCopy(answer: 'retry' | 'stopped') {
    const view = renderHeader({ draftId: ID, copy: draftCopy({}, 2) })
    const { session, calls } = view
    const announcer = watchAnnouncer()
    act(() => {
      session.updateDraft({ title: 'Edited' })
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    const call = calls[0]
    if (!call) throw new Error('expected a save')
    await act(() =>
      call.answer(
        answer === 'retry' ? { kind: 'retry' } : { kind: 'refused', reason: 'draft-published' },
      ),
    )
    return { ...view, announcer }
  }

  test('failing with a copy written: the label and the alert say so, no dot; said once', async () => {
    const { session, announcer } = await failWithCopy('retry')
    expect(statePhrase()).toBe('Could not save')
    act(() => {
      session.setOnDevice(true)
    })
    expect(statePhrase()).toBe('Saved on this device')
    expect(document.querySelector('.bg-emerald-500')).toBeNull()
    expect(getAlert().textContent).toContain(FAILED_ON_DEVICE_COPY.message)
    expectAtEveryWidth(getAlert())

    // A keystroke turns it off until the next write: not a new episode, nothing said again.
    act(() => {
      session.setOnDevice(false)
    })
    expect(statePhrase()).toBe('Could not save')
    act(() => {
      session.setOnDevice(true)
    })
    await act(() => settleTimers())
    expect(announcer.spoken.filter((text) => text === ON_DEVICE_WORD)).toHaveLength(1)
    announcer.stop()
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MAX_MS))
  })

  test('a final stop keeps its label, copy or not', async () => {
    const { session } = await failWithCopy('stopped')
    act(() => {
      session.setOnDevice(true)
    })
    expect(screen.queryByText(/^Saved on this device/)).toBeNull()
    expect(statePhrase()).toBe('Could not save')
  })
})
