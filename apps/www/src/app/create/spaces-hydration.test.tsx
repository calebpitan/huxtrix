import { makeQueryClient } from '@hux/trpc/react'
import { HydrationBoundary, dehydrate } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'

import { expect, test } from 'vitest'

import { useSpaces } from '@/compositions/editor/use-spaces'

import { SERVER_SPACES } from '../../../test/spaces'
import { SPACE_LIST_KEY } from '../../../test/spaces-key'
import { createTestTRPC } from '../../../test/trpc'

function SpaceNames() {
  const { state, spaces } = useSpaces()
  return <p data-state={state}>{spaces.map((space) => space.name).join(', ')}</p>
}

// The server side (spaces-prefetch.test.ts) puts the list under SPACE_LIST_KEY.
test("a list the create layout sent is ready in useSpaces' first render, with no call", () => {
  const server = makeQueryClient()
  server.setQueryData(SPACE_LIST_KEY, SERVER_SPACES)

  const browser = createTestTRPC({ queryClient: makeQueryClient() })
  render(
    <HydrationBoundary state={dehydrate(server)}>
      <SpaceNames />
    </HydrationBoundary>,
    { wrapper: browser.wrapper },
  )

  const list = screen.getByText(SERVER_SPACES.map((space) => space.name).join(', '))
  expect(list.dataset.state).toBe('ready')
  expect(browser.callsTo('space.list')).toHaveLength(0)
})
