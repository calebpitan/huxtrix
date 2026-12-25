import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import type { Draft } from '@/compositions/editor/TextEditorProvider'

import { EditorTestProvider } from '../../../../test/editor'
import { SERVER_SPACES, TECH_ID } from '../../../../test/spaces'
import { createTestTRPC } from '../../../../test/trpc'
import { PublishRequestProvider, usePublishRequest } from './request'

// Only whether the dialog opens matters here.
vi.mock('../confirm-post-dialog', () => ({
  ConfirmPostDialog: ({ open, title }: { open: boolean; title: string }) =>
    open ? <p>{title}</p> : null,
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
