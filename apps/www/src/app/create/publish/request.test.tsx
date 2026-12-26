import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import type { Draft } from '@/compositions/editor/TextEditorProvider'

import { EditorTestProvider } from '../../../../test/editor'
import { SERVER_SPACES, TECH_ID } from '../../../../test/spaces'
import { createTestTRPC } from '../../../../test/trpc'
import { CONFIRM_SCHEDULED_TEXT, PublishRequestProvider, usePublishRequest } from './request'

// Whether the dialog opens, and the words it holds. Like the real one, it stays mounted while it
// closes (its closing animation), with whatever words it is given then.
vi.mock('../confirm-post-dialog', () => ({
  ConfirmPostDialog: ({
    open,
    onOpenChange,
    title,
    description,
    confirmLabel,
  }: {
    open: boolean
    onOpenChange: (open: boolean) => void
    title: string
    description: string
    confirmLabel: string
  }) => (
    <div data-testid="dialog" data-open={open}>
      {open ? <p>{title}</p> : null}
      <output data-testid="dialog-words">{[title, description, confirmLabel].join(' | ')}</output>
      <button type="button" onClick={() => onOpenChange(false)}>
        Cancel
      </button>
    </div>
  ),
}))

function PublishProbe() {
  const { attempted, requestPublish } = usePublishRequest()
  return (
    <button type="button" data-attempted={attempted} onClick={requestPublish}>
      Request publish
    </button>
  )
}

async function renderRequest(draft: Partial<Draft>) {
  const trpc = createTestTRPC()
  render(
    <EditorTestProvider draft={{ type: 'article', title: 'A title', body: ARTICLE_BODY, ...draft }}>
      <PublishRequestProvider>
        <PublishProbe />
      </PublishRequestProvider>
    </EditorTestProvider>,
    { wrapper: trpc.wrapper },
  )
  await waitFor(() => expect(trpc.callsTo('space.list')).toHaveLength(1))
  act(() => trpc.callsTo('space.list')[0]?.resolve(SERVER_SPACES))
  await waitFor(() => expect(trpc.queryClient.isFetching()).toBe(0))
}

const ARTICLE_BODY = [{ type: 'p', children: [{ text: 'Some words.' }] }]

const probe = () => screen.getByRole('button', { name: 'Request publish' })

test('a space the list holds opens the confirmation', async () => {
  await renderRequest({ spaceId: TECH_ID })

  fireEvent.click(probe())

  expect(await screen.findByText('Publish this?')).toBeTruthy()
  expect(probe().getAttribute('data-attempted')).toBe('false')
})

test('an id the list does not hold counts as no space', async () => {
  await renderRequest({ spaceId: '01M9Y2C5FFAAAAAAAAAAAAAAAA' })

  fireEvent.click(probe())

  expect(probe().getAttribute('data-attempted')).toBe('true')
  expect(screen.queryByText('Publish this?')).toBeNull()
})

test('a closing confirmation keeps the words it opened with', async () => {
  await renderRequest({ spaceId: TECH_ID, scheduledAt: '2027-01-04T09:00' })
  const words = ['Publish this?', CONFIRM_SCHEDULED_TEXT, 'Publish'].join(' | ')

  fireEvent.click(probe())
  expect(await screen.findByText('Publish this?')).toBeTruthy()
  expect(screen.getByTestId('dialog-words').textContent).toBe(words)

  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

  expect(screen.getByTestId('dialog').getAttribute('data-open')).toBe('false')
  expect(screen.getByTestId('dialog-words').textContent).toBe(words)
})
