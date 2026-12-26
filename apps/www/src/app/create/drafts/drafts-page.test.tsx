import { fireEvent, render, screen, within } from '@testing-library/react'

import { type Mock, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { DraftListItem } from '@/compositions/drafts/draft-list'
import { unauthorizedMetadata } from '@/compositions/error/metadata'

import nextConfig from '../../../../next.config'
import { mockNextNavigation, router } from '../../../../test/next-navigation'
import CreateDraftsAppBarPage from '../@appbar/drafts/page'
import CreateDraftsSidebarPage from '../@sidebar/drafts/page'
import { forgetDraftsReturn, rememberDraftsReturn } from '../drafts-return'
import { DraftsAppBar } from './DraftsAppBar'
import { DraftsList } from './DraftsList'
import CreateDraftsPage, { draftsMetadata, generateMetadata } from './page'

vi.mock('next/navigation', () => mockNextNavigation())

const session = vi.hoisted(() => ({ current: null as object | null }))
vi.mock('@/lib/auth/server', () => ({ getSession: () => Promise.resolve(session.current) }))

const list = vi.hoisted(() => {
  const value: {
    state: 'loading' | 'ready' | 'error'
    drafts: DraftListItem[]
    retry: Mock<() => void>
  } = { state: 'ready', drafts: [], retry: vi.fn() }
  return value
})
vi.mock('@/compositions/drafts/draft-list', () => ({ useDraftList: () => list }))
// Deleting is tested in drafts-delete.test.tsx.
vi.mock('@/compositions/drafts/use-delete-draft', () => ({
  useDeleteDraft: () => ({ deleting: new Set(), errors: new Map(), deleteDraft: vi.fn() }),
}))

const draft = (n: number, fields: Partial<DraftListItem> = {}): DraftListItem => ({
  id: `01JF00000000000000000000${String(n).padStart(2, '0')}`,
  type: 'article',
  title: `Draft ${n}`,
  updatedAt: new Date(Date.now() - n * 60_000),
  ...fields,
})

// The app bar portals into the root layout's top bar; this stands in for it.
let topbar: HTMLElement
beforeEach(() => {
  topbar = document.createElement('div')
  topbar.id = 'topbar'
  document.body.append(topbar)
  list.state = 'ready'
  list.drafts = []
  forgetDraftsReturn()
})
afterEach(() => {
  topbar.remove()
  vi.clearAllMocks()
})

describe('the page and its slots', () => {
  test('the page is the list', () => {
    expect(CreateDraftsPage()).toEqual(<DraftsList />)
  })

  test('its title is "Drafts", and the 401 page\'s when no one is signed in', async () => {
    session.current = {}
    await expect(generateMetadata()).resolves.toBe(draftsMetadata)
    session.current = null
    await expect(generateMetadata()).resolves.toBe(unauthorizedMetadata)
  })

  // Rendered with no editor provider and no scope: either would throw if they read a draft.
  test('the app bar slot is the drafts app bar, and needs no open draft', () => {
    expect(CreateDraftsAppBarPage()).toEqual(<DraftsAppBar />)
    render(<DraftsAppBar />)
    expect(within(topbar).getByRole('button', { name: 'Back' })).toBeTruthy()
    expect(within(topbar).queryByRole('button', { name: /Next|Post|Publish|Cancel/ })).toBeNull()
  })

  test('the sidebar slot is empty', () => {
    expect(CreateDraftsSidebarPage()).toBeNull()
  })

  // /create/drafts/ is answered by Next itself: with trailingSlash off, a 308 to /create/drafts.
  test('a trailing slash is the 308 Next sends to the address without it', () => {
    expect(nextConfig.trailingSlash).toBeUndefined()
  })
})

// Below lg the app bar holds Back and New draft; from lg it is hidden and the page holds them,
// beside its heading. jsdom has no widths: each form is drawn alone, and the page's pair is shown
// from lg by class.
const appBarControls = () => {
  render(<DraftsAppBar />)
  return topbar
}
const pageControls = () => {
  render(<DraftsList />)
  const header = screen.getByRole('heading', { name: 'Drafts', level: 1 }).parentElement
  if (!header) throw new Error('no header')
  return header
}

describe.for([
  ['the app bar, below lg', appBarControls],
  ['the page, from lg', pageControls],
] as const)('Back and New draft in %s', ([, controls]) => {
  test('Back goes back to where the author came from inside the create pages', () => {
    rememberDraftsReturn('/create/01JF000000000000000000000A')

    fireEvent.click(within(controls()).getByRole('button', { name: 'Back' }))
    expect(router.back).toHaveBeenCalledOnce()
    expect(router.push).not.toHaveBeenCalled()
  })

  test('Back opens /create only when the page was loaded with nowhere to go back to', () => {
    fireEvent.click(within(controls()).getByRole('button', { name: 'Back' }))
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/create')
    expect(router.back).not.toHaveBeenCalled()
  })

  test('New draft opens /create', () => {
    const link = within(controls()).getByRole('link', { name: 'New draft' })
    expect(link.getAttribute('href')).toBe('/create')
  })
})

test("the page's own Back and New draft show from lg only, where the app bar is hidden", () => {
  const header = pageControls()
  for (const control of [
    within(header).getByRole('button', { name: 'Back' }),
    within(header).getByRole('link', { name: 'New draft' }),
  ]) {
    expect(control.className.split(' ')).toEqual(
      expect.arrayContaining(['hidden', 'lg:inline-flex']),
    )
  }
})

describe('the list', () => {
  test('every draft, articles and short posts, newest first, as a list', () => {
    list.drafts = [draft(1), draft(2, { type: 'post', title: '' }), draft(3)]
    render(<DraftsList />)

    const links = within(screen.getByRole('list')).getAllByRole('link')
    expect(links.map((link) => link.firstChild?.textContent)).toEqual([
      'Draft 1',
      'Short post',
      'Draft 3',
    ])
  })

  test('draws two hundred rows without paging', () => {
    list.drafts = Array.from({ length: 200 }, (_, index) => draft(index))
    render(<DraftsList />)

    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(200)
  })

  test('an author with no drafts is told so and offered the way to start one', () => {
    render(<DraftsList />)

    expect(screen.getByText('No drafts yet')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Start a draft' }).getAttribute('href')).toBe('/create')
  })

  test('loading is a busy placeholder and a failed read offers to try again; neither is "No drafts yet"', () => {
    list.state = 'loading'
    const { unmount } = render(<DraftsList />)
    expect(screen.getByLabelText('Loading your drafts').getAttribute('aria-busy')).toBe('true')
    expect(screen.queryByText('No drafts yet')).toBeNull()
    unmount()

    list.state = 'error'
    render(<DraftsList />)
    expect(screen.getByText('Couldn’t load your drafts.')).toBeTruthy()
    expect(screen.queryByText('No drafts yet')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(list.retry).toHaveBeenCalledOnce()
  })
})
