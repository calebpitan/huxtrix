/**
 * First path segments that belong to the app rather than to a person. `[username]` catches every
 * one-segment path, so a missing page at one of these is reported as a missing page, not as a
 * missing profile.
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

export function isReservedPath(segment: string) {
  return RESERVED_PATHS.has(segment.toLowerCase())
}
