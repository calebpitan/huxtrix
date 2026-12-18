import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { expect, test } from 'vitest'

import { EditorTestProvider, readDraft } from '../../../test/editor'
import { SERVER_SPACES, TECH_ID } from '../../../test/spaces'
import { createTestTRPC } from '../../../test/trpc'
import { SpaceChip } from './SpaceChip'
import type { Draft } from './TextEditorProvider'

function renderChip(draft?: Partial<Draft>) {
  const trpc = createTestTRPC()
  render(
    <EditorTestProvider draft={draft}>
      <SpaceChip />
    </EditorTestProvider>,
    { wrapper: trpc.wrapper },
  )
  const answer = async (spaces: unknown) => {
    await waitFor(() => expect(trpc.callsTo('space.list')).toHaveLength(1))
    act(() => trpc.callsTo('space.list')[0]?.resolve(spaces))
  }
  return { trpc, answer }
}

const chip = () => screen.getByRole('combobox')

test('with no space chosen, reads "Choose a space"', () => {
  renderChip()
  expect(chip().textContent).toBe('Choose a space')
})

test('with an id while the list loads, shows a pending chip, not "Choose a space"', async () => {
  const { answer } = renderChip({ spaceId: TECH_ID })

  await waitFor(() => expect(chip().textContent).toBe('Loading space…'))
  expect(chip().getAttribute('aria-busy')).toBe('true')

  await answer(SERVER_SPACES)
  await waitFor(() => expect(chip().textContent).toBe('Tech'))
  expect(chip().getAttribute('aria-busy')).toBeNull()
  expect(chip().querySelector('svg.lucide-laptop')).not.toBeNull()
})

test('shows the name of the chosen space, never its id', async () => {
  const { answer } = renderChip({ spaceId: TECH_ID })
  await answer(SERVER_SPACES)

  await waitFor(() => expect(chip().textContent).toBe('Tech'))
  expect(chip().textContent).not.toContain(TECH_ID)
})

test('an id the loaded list does not hold reads "Choose a space"', async () => {
  const { answer } = renderChip({ spaceId: '01M9Y2C5FFAAAAAAAAAAAAAAAA' })
  await answer(SERVER_SPACES)

  await waitFor(() => expect(chip().textContent).toBe('Choose a space'))
})

test('the menu lists the seven spaces in order, with icons and member strings, and writes the id', async () => {
  const { answer } = renderChip()
  await answer(SERVER_SPACES)

  fireEvent.click(chip())
  const options = await screen.findAllByRole('option')

  expect(options.map((option) => option.querySelector('span > span')?.textContent)).toEqual([
    'Tech',
    'Food',
    'DIY',
    'Productivity',
    'Home',
    'Life',
    'Maths & Science',
  ])
  for (const option of options) expect(option.querySelector('svg.lucide')).not.toBeNull()
  expect(within(options[6]).getByText('115k members')).toBeTruthy()

  fireEvent.click(options[2])

  expect(readDraft(screen.getByTestId('draft')).spaceId).toBe(SERVER_SPACES[2]?.id)
  await waitFor(() => expect(chip().textContent).toBe('DIY'))
})

test('the menu says when the list is loading, and offers Try again when it failed', async () => {
  const { trpc } = renderChip()

  fireEvent.click(chip())
  expect((await screen.findByText('Loading spaces…')).getAttribute('role')).toBe('status')

  await waitFor(() => expect(trpc.callsTo('space.list')).toHaveLength(1))
  act(() => trpc.callsTo('space.list')[0]?.reject())
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain("Couldn't load spaces.")

  fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(trpc.callsTo('space.list')).toHaveLength(2))
  act(() => trpc.callsTo('space.list')[1]?.resolve(SERVER_SPACES))

  expect(await screen.findAllByRole('option')).toHaveLength(7)
})

test('the menu says "No space found." when the list is empty', async () => {
  const { answer } = renderChip()
  await answer([])

  fireEvent.click(chip())

  expect(await screen.findByText('No space found.')).toBeTruthy()
})
