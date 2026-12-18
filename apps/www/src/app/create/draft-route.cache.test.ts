import { beforeEach, expect, test, vi } from 'vitest'

import { createMetadata, draftRouteMetadata, enterDraftRoute, publishMetadata } from './draft-route'

// One render of /create/<id> asks for the route four times: the page, its metadata, and the app bar
// and sidebar slots. React's `cache` must make that one `draft.get`; the stand-in plays one render
// (see test/render-cache.ts), since React's own is a pass-through in a test.
const render = await vi.hoisted(async () =>
  (await import('../../../test/render-cache')).renderCache(),
)

vi.mock('react', async (importActual) => ({
  ...(await importActual<typeof import('react')>()),
  cache: render.cache,
}))

const get = vi.hoisted(() => vi.fn(() => Promise.resolve({ status: 'none' as const })))

vi.mock('@/lib/trpc/server', () => ({ getServerTRPC: () => ({ caller: { draft: { get } } }) }))
vi.mock('@/lib/datasource/user', () => ({ getSessionUser: vi.fn() }))

const id = '01JF000000000000000000000A'

beforeEach(() => {
  render.newRender()
  get.mockClear()
})

test('one render calls draft.get once, and the next render calls it again', async () => {
  await Promise.all([
    enterDraftRoute(id, 'edit'),
    draftRouteMetadata(id, createMetadata),
    enterDraftRoute(id, 'edit'),
    enterDraftRoute(id, 'edit'),
  ])
  expect(get).toHaveBeenCalledOnce()

  render.newRender()
  await Promise.all([enterDraftRoute(id, 'publish'), draftRouteMetadata(id, publishMetadata)])
  expect(get).toHaveBeenCalledTimes(2)
})
