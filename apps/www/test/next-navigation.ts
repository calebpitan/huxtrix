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

export function setNavigation(next: { pathname?: string; search?: string }) {
  if (next.pathname !== undefined) state.pathname = next.pathname
  if (next.search !== undefined) state.search = new URLSearchParams(next.search)
  // The window's location follows, as Next keeps them together; the entry's state stays.
  if (typeof window !== 'undefined' && next.pathname !== undefined) {
    if (window.location.pathname !== next.pathname) {
      window.history.replaceState(window.history.state, '', next.pathname)
    }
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
  const currentRouter = (): AppRouter => ({ ...router, bfcacheId: BFCACHE_ID })

  return {
    ...actual,
    usePathname: currentPathname,
    useSearchParams: currentSearchParams,
    useRouter: currentRouter,
  }
}
