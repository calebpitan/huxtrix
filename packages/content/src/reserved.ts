/**
 * First path segments that belong to the app rather than to a person. The `[username]` route
 * catches every one-segment path, so a missing page at one of these is reported as a missing page,
 * not as a missing profile, and the author lookup never sends one to the database: the app's own
 * menu links land here and are prefetched on every page view. For the same reason none can be
 * saved as a username. The list holds the app's pages, the ones it will need, and the files a
 * site serves at its root (a username may hold a dot).
 */
const RESERVED_PATHS = new Set([
  'about',
  'admin',
  'api',
  'bookmarks',
  'create',
  'drafts',
  'explore',
  'favicon.ico',
  'help',
  'home',
  'login',
  'logout',
  'manifest.json',
  'manifest.webmanifest',
  'new',
  'notifications',
  'posts',
  'privacy',
  'profile',
  'rewards',
  'robots.txt',
  'search',
  'settings',
  'signin',
  'signup',
  'sitemap.xml',
  'spaces',
  'support',
  'tags',
  'terms',
])

/** True when `segment`, in any case, is one of the app's own first path segments. */
export function isReservedPath(segment: string): boolean {
  return RESERVED_PATHS.has(segment.toLowerCase())
}
