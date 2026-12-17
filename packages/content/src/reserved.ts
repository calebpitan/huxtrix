/**
 * First path segments that belong to the app rather than to a person. The `[username]` route
 * catches every one-segment path, so a missing page at one of these is reported as a missing page,
 * not as a missing profile, and the author lookup never sends one to the database: the app's own
 * menu links land here and are prefetched on every page view.
 */
const RESERVED_PATHS = new Set([
  'api',
  'bookmarks',
  'create',
  'explore',
  'notifications',
  'profile',
  'rewards',
  'search',
  'settings',
  'signin',
  'signup',
])

/** True when `segment`, in any case, is one of the app's own first path segments. */
export function isReservedPath(segment: string): boolean {
  return RESERVED_PATHS.has(segment.toLowerCase())
}
