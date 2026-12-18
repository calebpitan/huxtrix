import { isValidElement } from 'react'

import { beforeEach, describe, expect, test, vi } from 'vitest'

import type { LoadedDraft } from '@/compositions/editor/loaded-draft'

import CreateDraftAppBarPage from './@appbar/[draftId]/page'
import CreateDraftPublishAppBarPage from './@appbar/[draftId]/publish/page'
import CreateDraftSidebarPage from './@sidebar/[draftId]/page'
import CreateDraftPublishSidebarPage from './@sidebar/[draftId]/publish/page'
import { DraftAppBarSlot } from './DraftAppBarSlot'
import CreateDraftPage from './[draftId]/page'
import CreateDraftPublishPage from './[draftId]/publish/page'
import { type OpenDraftRoute, enterDraftRoute } from './draft-route'

const state = vi.hoisted(() => {
  const freeId = (): OpenDraftRoute => ({ kind: 'new' })
  return { route: freeId() }
})

// The route's reads are tested in draft-route.test.ts; here, only what each file renders with them.
// The modules it reads through are stubbed so loading it loads no auth.
vi.mock('@/lib/trpc/server', () => ({ getServerTRPC: vi.fn() }))
vi.mock('@/lib/datasource/user', () => ({ getSessionUser: vi.fn() }))
vi.mock('./draft-route', async (importActual) => {
  const actual = await importActual<typeof import('./draft-route')>()
  return {
    loadedOf: actual.loadedOf,
    createMetadata: actual.createMetadata,
    publishMetadata: actual.publishMetadata,
    enterDraftRoute: vi.fn(() => Promise.resolve(state.route)),
    draftRouteMetadata: vi.fn(),
  }
})

// The pages render client components; only the scope's props are read.
vi.mock('@/compositions/editor', () => ({ DraftScope: () => null }))
vi.mock('./main', () => ({ CreatorMain: () => null }))
vi.mock('./CreatorAppBar', () => ({ CreatorAppBar: () => null }))
vi.mock('./CreatorSidebar', () => ({ CreatorSidebar: () => null }))
vi.mock('./publish/step', () => ({ PublishStep: () => null }))
vi.mock('./publish/aside', () => ({ PublishAside: () => null }))

const id = '01JF000000000000000000000A'
const loaded = { id, revision: 2 } as LoadedDraft

const files = [
  ['the page', CreateDraftPage, 'edit', true],
  ['the app bar', CreateDraftAppBarPage, 'edit', false],
  ['the sidebar', CreateDraftSidebarPage, 'edit', false],
  ['the publish page', CreateDraftPublishPage, 'publish', true],
  ['the publish app bar', CreateDraftPublishAppBarPage, 'publish', false],
  ['the publish sidebar', CreateDraftPublishSidebarPage, 'publish', false],
] as const

/** The props of the scope a file renders, through `DraftAppBarSlot` for the app bar pages. */
async function scopeProps(file: (typeof files)[number][1]) {
  let element: unknown = await file({ params: Promise.resolve({ draftId: id }) })
  if (isValidElement<Parameters<typeof DraftAppBarSlot>[0]>(element)) {
    if (element.type === DraftAppBarSlot) element = await DraftAppBarSlot(element.props)
  }
  if (!isValidElement<Record<string, unknown>>(element)) throw new Error('expected an element')
  return element.props
}

beforeEach(() => {
  state.route = { kind: 'new' }
  vi.mocked(enterDraftRoute).mockClear()
})

describe.for(files)('%s', ([, file, step, page]) => {
  test(`reads the route for the ${step} step, so its interrupts match the page's`, async () => {
    await scopeProps(file)

    expect(enterDraftRoute).toHaveBeenCalledExactlyOnceWith(id, step)
  })

  test('opens the stored draft with its copy', async () => {
    state.route = { kind: 'draft', loaded }

    const props = await scopeProps(file)

    expect(props).toMatchObject({ draftId: id, loaded })
    // Only the page's scope sets the layout's active draft.
    expect(props.page === true).toBe(page)
  })

  test('opens an id no one holds with no copy', async () => {
    const props = await scopeProps(file)

    expect(props).toMatchObject({ draftId: id, loaded: undefined })
  })
})
