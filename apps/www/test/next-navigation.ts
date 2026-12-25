import type { useRouter } from 'next/navigation'
import { type Mock, vi } from 'vitest'

type NavigationModule = typeof import('next/navigation')
type AppRouter = ReturnType<typeof useRouter>
type RouterMethod = 'back' | 'forward' | 'prefetch' | 'push' | 'refresh' | 'replace'

/**
 * A stand-in for `next/navigation` in component tests. A test file mocks the module with it:
 *
 * ```ts
 * vi.mock('next/navigation', () => mockNextNavigation())
 * ```
 *
 * then sets the URL with `setNavigation({ pathname: '/create', search: 'step=publish' })`. The
 * router's methods are spies. Everything else the module exports is the real one.
 */
export const router: { [K in RouterMethod]: Mock<AppRouter[K]> } = {
  back: vi.fn(),
  forward: vi.fn(),
  prefetch: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}

const state = { pathname: '/', search: new URLSearchParams() }

/** The same id for every render, as on a page that was not navigated to afresh */
const BFCACHE_ID = 'test'

/**
 * Sets what the router reads. Next does not move the router and the window together: on a push the
 * router is ahead for one commit (the window moves in Next's history effect), on a traversal the
 * window is ahead. So a test says which side moves: the router only (the default), or both
 * (`window: true`, the window's entry state kept). The window alone moves with `history` itself.
 */
export function setNavigation(next: { pathname?: string; search?: string; window?: boolean }) {
  if (next.pathname !== undefined) state.pathname = next.pathname
  if (next.search !== undefined) state.search = new URLSearchParams(next.search)
  if (next.window && next.pathname !== undefined && window.location.pathname !== next.pathname) {
    window.history.replaceState(window.history.state, '', next.pathname)
  }
}

/** Called after every test by `test/setup-dom.ts`. */
export function resetNavigation() {
  state.pathname = '/'
  state.search = new URLSearchParams()
  for (const method of Object.values(router)) method.mockReset()
}

export async function mockNextNavigation(): Promise<NavigationModule> {
  const actual = await vi.importActual<NavigationModule>('next/navigation')

  const currentPathname = () => state.pathname
  const currentSearchParams = () => new actual.ReadonlyURLSearchParams(state.search)
  // One router object, as Next's `useRouter` returns the same one on every render.
  const appRouter: AppRouter = { ...router, bfcacheId: BFCACHE_ID }
  const currentRouter = (): AppRouter => appRouter

  return {
    ...actual,
    usePathname: currentPathname,
    useSearchParams: currentSearchParams,
    useRouter: currentRouter,
  }
}
