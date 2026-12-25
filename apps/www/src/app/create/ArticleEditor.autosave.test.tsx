import { act, render } from '@testing-library/react'

import { type PlateEditor, useEditorRef } from 'platejs/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { TextEditorProvider } from '@/compositions/editor/TextEditorProvider'
import { SAVE_DELAY_MS, type SaveOutcome } from '@/compositions/editor/draft-save-queue'
import { draftEditorId } from '@/compositions/editor/draft-store'
import { draftWordCount, serializePlateBody } from '@/compositions/editor/draft-text'
import { toSavedBody } from '@/compositions/editor/saved-body'

import { createFakeSaving } from '../../../test/draft-saving'
import { createStoreProbe } from '../../../test/editor'
import { mockNextNavigation, setNavigation } from '../../../test/next-navigation'
import { createTestTRPC } from '../../../test/trpc'
import { DraftRouteScope } from './DraftRouteScope'
import { PostCreator } from './creator'
import { CreatePlateController } from './plate-controller'
import { PublishRequestProvider } from './publish/request'

vi.mock('next/navigation', () => mockNextNavigation())
vi.mock('./signed-in-author', () => ({
  useSignedInAuthor: () => ({ name: 'Ada', initials: 'A', avatarUrl: undefined }),
}))
// @platejs/math imports KaTeX's stylesheet, which Node cannot load; nothing here uses math.
vi.mock('@/components/editor/plugins/math-kit', () => ({ MathKit: [] }))
vi.mock('@platejs/math', () => ({
  insertEquation: vi.fn(),
  insertInlineEquation: vi.fn(),
  getEquationHtml: vi.fn(() => ''),
}))
vi.mock('@platejs/math/react', () => ({
  useEquationElement: vi.fn(),
  useEquationInput: vi.fn(() => ({ props: {} })),
}))
// Every serialisation of a body goes through `toSavedBody` (the save queue's, when a save is due):
// counted here, the real one doing the work.
vi.mock('@/compositions/editor/saved-body', async (importActual) => {
  const actual = await importActual<typeof import('@/compositions/editor/saved-body')>()
  return { ...actual, toSavedBody: vi.fn(actual.toSavedBody) }
})

// The editor's own serialiser, which it called on every change before: counted too.
vi.mock('@/compositions/editor/draft-text', async (importActual) => {
  const actual = await importActual<typeof import('@/compositions/editor/draft-text')>()
  return {
    ...actual,
    serializePlateBody: vi.fn(actual.serializePlateBody),
    draftWordCount: vi.fn(actual.draftWordCount),
  }
})

const savedBodies = vi.mocked(toSavedBody)
const editorStrings = vi.mocked(serializePlateBody)
const wordCounts = vi.mocked(draftWordCount)

/** Every serialisation of a body: the save's, and any the editor makes. */
const serialisations = {
  count: () => savedBodies.mock.calls.length + editorStrings.mock.calls.length,
  clear: () => {
    savedBodies.mockClear()
    editorStrings.mockClear()
  },
}

/** The Plate editor of a kind for the new draft, and how often the draft's readers render. */
function createProbes(kind: 'article' | 'post') {
  const held: { editor?: PlateEditor; renders: number } = { renders: 0 }

  function EditorProbe() {
    const editor = useEditorRef(draftEditorId(kind, null))
    held.editor = editor
    return null
  }

  function ReaderProbe() {
    useTextEditor()
    held.renders += 1
    return null
  }

  function editor(): PlateEditor {
    if (!held.editor) throw new Error('the editor probe did not render')
    return held.editor
  }

  return { EditorProbe, ReaderProbe, editor, held }
}

function renderNewDraft(kind: 'article' | 'post') {
  const fake = createFakeSaving()
  const { StoreProbe, heldStore } = createStoreProbe()
  const probes = createProbes(kind)
  const trpc = createTestTRPC()
  setNavigation({ pathname: '/create' })
  const tree = () => (
    <TextEditorProvider>
      <StoreProbe />
      <CreatePlateController>
        <PublishRequestProvider>
          <DraftRouteScope draftId={null} page>
            <PostCreator />
            <probes.ReaderProbe />
          </DraftRouteScope>
          <probes.EditorProbe />
        </PublishRequestProvider>
      </CreatePlateController>
    </TextEditorProvider>
  )
  const view = render(tree(), { wrapper: trpc.wrapper })
  const store = heldStore()
  store.enableSaving(fake.saving)
  if (kind === 'post') {
    act(() => {
      store.get(null)?.updateDraft({ type: 'post' })
    })
  }
  // Re-render so the editor probe finds the editor the page mounted.
  const rerender = () => {
    view.rerender(tree())
  }
  rerender()
  return { ...fake, store, ...probes, view, rerender }
}

/** Twenty cursor moves: to the start, one character on, back, and a selection of the first word. */
function moveTheCursorTwentyTimes(editor: PlateEditor) {
  for (let index = 0; index < 5; index += 1) {
    editor.tf.select({ path: [0, 0], offset: 0 })
    editor.tf.select({ path: [0, 0], offset: 1 })
    editor.tf.select({
      anchor: { path: [0, 0], offset: 0 },
      focus: { path: [0, 0], offset: 3 },
    })
    editor.tf.collapse({ edge: 'end' })
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  serialisations.clear()
  wordCounts.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe.for(['article', 'post'] as const)('the %s editor', (kind) => {
  test('twenty cursor moves: nothing serialised, nothing sent, no reader renders', async () => {
    const { editor, held, calls, store } = renderNewDraft(kind)
    act(() => {
      editor().tf.select({ path: [0, 0], offset: 0 })
      editor().tf.insertText('Some words')
    })
    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    expect(calls).toHaveLength(1)
    const body = store.get(null)?.draftRef.current.body
    serialisations.clear()
    const rendersBefore = held.renders

    await act(async () => {
      moveTheCursorTwentyTimes(editor())
      await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 4)
    })

    expect(serialisations.count()).toBe(0)
    expect(calls).toHaveLength(1)
    expect(held.renders).toBe(rendersBefore)
    // The draft holds the same body object: nothing was written.
    expect(store.get(null)?.draftRef.current.body).toBe(body)
  })

  test('a burst of typing, then the save delay: one serialisation, one request', async () => {
    const { editor, calls, applied } = renderNewDraft(kind)
    act(() => {
      editor().tf.select({ path: [0, 0], offset: 0 })
    })
    for (const letter of 'Typing a sentence fast') {
      act(() => {
        editor().tf.insertText(letter)
      })
      await act(() => vi.advanceTimersByTimeAsync(100))
    }
    expect(serialisations.count()).toBe(0)

    await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
    expect(serialisations.count()).toBe(1)
    expect(calls).toHaveLength(1)
    expect(JSON.stringify(calls[0]?.request.changes.body)).toContain('Typing a sentence fast')

    // The status changes (Saving…, then Saved): the header renders again, the counts are not redone.
    const counted = wordCounts.mock.calls.length
    const [call] = calls
    if (!call) throw new Error('expected the save')
    await act(() => call.answer(applied(call.request)))
    expect(wordCounts.mock.calls.length).toBe(counted)
  })
})

test('the editor instance, the caret and the undo history survive the id arriving', async () => {
  const { editor, calls, applied, onCreated, store, rerender } = renderNewDraft('article')
  // The address moves as the app moves it (`addressCreatedDraft`, then Next's pathname).
  onCreated.mockImplementation((_session, id) => {
    setNavigation({ pathname: `/create/${id}` })
  })
  const before = editor()
  act(() => {
    before.tf.select({ path: [0, 0], offset: 0 })
    before.tf.insertText('First ')
  })
  act(() => {
    before.tf.insertText('words')
  })
  const undos = before.history.undos.length
  expect(undos).toBeGreaterThan(0)
  const caret = before.selection
  const node = document.querySelector('[data-slate-editor]')
  expect(node).not.toBeNull()

  await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
  const [call] = calls
  if (!call) throw new Error('expected the first save')
  await act(() => call.answer(applied(call.request)))
  expect(store.get(null)?.getSnapshot().draftId).toBe(call.request.id)
  // The routes render at the new address: the same editor, the same DOM node, still mounted.
  rerender()
  expect(document.querySelector('[data-slate-editor]')).toBe(node)
  expect(node?.isConnected).toBe(true)

  expect(editor()).toBe(before)
  expect(before.selection).toEqual(caret)
  expect(before.history.undos).toHaveLength(undos)
  act(() => {
    before.tf.undo()
  })
  expect(JSON.stringify(before.children)).not.toContain('words')
})

describe.for(['article', 'post'] as const)(
  'the %s editor of a draft that cannot be saved',
  (kind) => {
    /** Types, sends, and answers the first save with `outcome`. */
    async function stoppedBy(outcome: SaveOutcome) {
      const rendered = renderNewDraft(kind)
      act(() => {
        rendered.editor().tf.select({ path: [0, 0], offset: 0 })
        rendered.editor().tf.insertText('Typed')
      })
      await act(() => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS))
      const [call] = rendered.calls
      if (!call) throw new Error('expected the save')
      await act(() => call.answer(outcome))
      return rendered
    }

    function editable(): string | null {
      return document.querySelector('[data-slate-editor]')?.getAttribute('contenteditable') ?? null
    }

    function titleReadOnly(): boolean | null {
      const title = document.querySelector<HTMLTextAreaElement | HTMLInputElement>('#title-editor')
      return title ? title.readOnly : null
    }

    test.for(['draft-published', 'draft-not-found'] as const)(
      'stopped by %s: read-only, its text still there to select and copy',
      async (reason) => {
        const { editor } = await stoppedBy({ kind: 'refused', reason })
        expect(editable()).toBe('false')
        if (kind === 'article') expect(titleReadOnly()).toBe(true)
        // Selecting still works: the text is there and the selection moves over it.
        act(() => {
          editor().tf.select({
            anchor: { path: [0, 0], offset: 0 },
            focus: { path: [0, 0], offset: 5 },
          })
        })
        const selection = editor().selection
        if (!selection) throw new Error('expected a selection')
        expect(editor().api.string(selection)).toBe('Typed')
      },
    )

    test('stopped by a conflict: still editable', async () => {
      await stoppedBy({ kind: 'refused', reason: 'conflict' })
      expect(editable()).toBe('true')
      if (kind === 'article') expect(titleReadOnly()).toBe(false)
    })
  },
)
