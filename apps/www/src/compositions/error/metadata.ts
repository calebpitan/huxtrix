import type { Metadata } from 'next'

/**
 * The 401 page's metadata. `unauthorized.tsx` exports it, and a page that may be replaced by the
 * 401 page returns it from `generateMetadata`, since the page's own title would otherwise win in
 * the browser.
 */
export const unauthorizedMetadata: Metadata = {
  title: 'Sign in needed — Huxtrix',
}

/**
 * The 404 page's metadata. `not-found.tsx` exports it, and a page that may be replaced by the 404
 * page returns it from `generateMetadata`, for the same reason as `unauthorizedMetadata`.
 */
export const notFoundMetadata: Metadata = {
  title: 'Page not found — Huxtrix',
}

/** The 403 page's metadata, for the same reason as `unauthorizedMetadata`. */
export const forbiddenMetadata: Metadata = {
  title: 'Private — Huxtrix',
}
