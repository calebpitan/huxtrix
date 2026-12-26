import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { beforeEach, expect, test, vi } from 'vitest'

import type { Draft } from '@/compositions/editor/TextEditorProvider'

import { EditorTestProvider, readDraft } from '../../../../test/editor'
import { MATHS_ID, SERVER_SPACES, TECH_ID } from '../../../../test/spaces'
import { createTestTRPC } from '../../../../test/trpc'
import { PublishSpaceField } from './PublishSpaceField'

// The publish's last refusal, as the provider would hold it for this draft.
const request = vi.hoisted(() => ({ problems: [] as { field: string; reason: string }[] }))
vi.mock('./request', () => ({
  publishProblemId: (field: string) => `publish-problem-${field}`,
  usePublishField: (field: string) => {
    const problems = request.problems.filter((problem) => problem.field === field)
    const invalid = problems.length > 0
    return {
      problems,
      uploadFailed: false,
      invalid,
      describedBy: invalid ? `publish-problem-${field}` : undefined,
    }
  },
}))

beforeEach(() => {
  request.problems = []
})

function renderField(draft?: Partial<Draft>) {
  const trpc = createTestTRPC()
  render(
    <EditorTestProvider draft={draft}>
      <PublishSpaceField />
    </EditorTestProvider>,
    { wrapper: trpc.wrapper },
  )
  const call = async (index: number) => {
    await waitFor(() => expect(trpc.callsTo('space.list').length).toBeGreaterThan(index))
    return trpc.callsTo('space.list')[index]
  }
  return { trpc, call }
}

const radios = () => screen.queryAllByRole('radio')

test('while loading, the group is busy and says so', () => {
  renderField()

  expect(screen.getByRole('radiogroup').getAttribute('aria-busy')).toBe('true')
  expect(screen.getByText('Loading spaces…').getAttribute('role')).toBe('status')
  expect(radios()).toEqual([])
})

test('shows the seven spaces from the server as radio pills, in order', async () => {
  const { call } = renderField()
  const list = await call(0)
  act(() => list?.resolve(SERVER_SPACES))

  await waitFor(() => expect(radios()).toHaveLength(7))
  expect(radios().map((radio) => radio.textContent)).toEqual([
    'Tech',
    'Food',
    'DIY',
    'Productivity',
    'Home',
    'Life',
    'Maths & Science',
  ])
  expect(screen.getByRole('radiogroup').getAttribute('aria-busy')).toBeNull()
})

test('a click chooses a space by id, and arrow keys move the choice', async () => {
  const { call } = renderField({ spaceId: TECH_ID })
  const list = await call(0)
  act(() => list?.resolve(SERVER_SPACES))
  await waitFor(() => expect(radios()).toHaveLength(7))

  expect(radios()[0]?.getAttribute('aria-checked')).toBe('true')
  fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowLeft' })
  expect(readDraft(screen.getByTestId('draft')).spaceId).toBe(MATHS_ID)

  fireEvent.click(screen.getByRole('radio', { name: 'Food' }))
  expect(readDraft(screen.getByTestId('draft')).spaceId).toBe(SERVER_SPACES[1]?.id)
})

test('an empty list says "No spaces yet."', async () => {
  const { call } = renderField()
  const list = await call(0)
  act(() => list?.resolve([]))

  expect(await screen.findByText('No spaces yet.')).toBeTruthy()
})

test('a failed list offers Try again, which loads the spaces', async () => {
  const { call } = renderField()
  const first = await call(0)
  act(() => first?.reject())

  const retry = await screen.findByRole('button', { name: 'Try again' })
  expect(screen.getByRole('alert').textContent).toContain("Couldn't load spaces.")
  fireEvent.click(retry)
  const second = await call(1)
  act(() => second?.resolve(SERVER_SPACES))

  await waitFor(() => expect(radios()).toHaveLength(7))
})

test('a refusal of the space shows beside the group, tied to it', async () => {
  request.problems = [{ field: 'space', reason: 'space-not-found' }]
  const { call } = renderField({ spaceId: '01M9Y2C5FFAAAAAAAAAAAAAAAA' })
  const list = await call(0)
  act(() => list?.resolve(SERVER_SPACES))

  await waitFor(() => expect(radios()).toHaveLength(7))
  const group = screen.getByRole('radiogroup', { name: 'Space' })
  const text = screen.getByText('This space no longer exists. Choose another.')
  expect(group.getAttribute('aria-invalid')).toBe('true')
  expect(group.getAttribute('aria-describedby')?.split(' ')).toContain(
    text.parentElement?.id ?? 'missing',
  )
  expect(radios().every((radio) => radio.getAttribute('aria-checked') === 'false')).toBe(true)
})

test('with no refusal, the group is not invalid', () => {
  renderField({ spaceId: TECH_ID })

  expect(screen.getByRole('radiogroup', { name: 'Space' }).getAttribute('aria-invalid')).toBeNull()
  expect(screen.queryByText('Choose a space.')).toBeNull()
})
