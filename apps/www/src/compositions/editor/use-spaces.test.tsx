import { act, renderHook, waitFor } from '@testing-library/react'

import { Laptop, Shapes } from 'lucide-react'
import { expect, test } from 'vitest'

import { SERVER_SPACES } from '../../../test/spaces'
import { createTestTRPC } from '../../../test/trpc'
import { useSpaces } from './use-spaces'

function renderSpaces() {
  const trpc = createTestTRPC()
  const view = renderHook(() => useSpaces(), { wrapper: trpc.wrapper })
  return { trpc, ...view }
}

test('is loading until space.list answers, then lists the spaces in its order', async () => {
  const { trpc, result } = renderSpaces()

  expect(result.current.state).toBe('loading')
  expect(result.current.spaces).toEqual([])
  await waitFor(() => expect(trpc.callsTo('space.list')).toHaveLength(1))

  act(() => trpc.callsTo('space.list')[0]?.resolve(SERVER_SPACES))

  await waitFor(() => expect(result.current.state).toBe('ready'))
  expect(result.current.spaces.map((space) => space.name)).toEqual([
    'Tech',
    'Food',
    'DIY',
    'Productivity',
    'Home',
    'Life',
    'Maths & Science',
  ])
  expect(result.current.spaces[0]).toMatchObject({
    id: SERVER_SPACES[0]?.id,
    slug: 'tech',
    icon: Laptop,
    members: '289k members',
  })
})

test('draws a space the app has no entry for with the fallback icon', async () => {
  const { trpc, result } = renderSpaces()
  await waitFor(() => expect(trpc.callsTo('space.list')).toHaveLength(1))

  act(() =>
    trpc
      .callsTo('space.list')[0]
      ?.resolve([{ id: '01M9Y2C507AAAAAAAAAAAAAAAA', slug: 'woodwork', name: 'Woodwork' }]),
  )

  await waitFor(() => expect(result.current.state).toBe('ready'))
  expect(result.current.spaces[0]).toEqual({
    id: '01M9Y2C507AAAAAAAAAAAAAAAA',
    slug: 'woodwork',
    name: 'Woodwork',
    icon: Shapes,
  })
})

test('reports a failure, and Try again loads the list', async () => {
  const { trpc, result } = renderSpaces()
  await waitFor(() => expect(trpc.callsTo('space.list')).toHaveLength(1))

  act(() => trpc.callsTo('space.list')[0]?.reject())
  await waitFor(() => expect(result.current.state).toBe('error'))

  act(() => result.current.retry())
  await waitFor(() => expect(trpc.callsTo('space.list')).toHaveLength(2))
  expect(result.current.state).toBe('loading')

  act(() => trpc.callsTo('space.list')[1]?.resolve(SERVER_SPACES))
  await waitFor(() => expect(result.current.state).toBe('ready'))
  expect(result.current.spaces).toHaveLength(7)
})
