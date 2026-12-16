import type { Metadata } from 'next'

/**
 * The 401 page's metadata. `unauthorized.tsx` exports it, and a page that may be replaced by the
 * 401 page returns it from `generateMetadata`, since the page's own title would otherwise win in
 * the browser.
 */
export const unauthorizedMetadata: Metadata = {
  title: 'Sign in needed — Huxtrix',
}
