/** What `Links.post` needs of a post: its author's username, and its type, id and slug. */
export interface PostLinkParts {
  username: string
  type: 'post' | 'article'
  id: string
  slug: string | null
}

export const Links = {
  /**
   * A published post's page: `/<username>/<slug>` for an article, `/<username>/<id>` for a short
   * post (which has no slug) or an article without one. Each segment is encoded.
   */
  post: ({ username, type, id, slug }: PostLinkParts) => {
    const last = type === 'article' && slug ? slug : id
    return `/${encodeURIComponent(username)}/${encodeURIComponent(last)}`
  },
  profile: {
    edit: '/profile/edit',
  },
  signin: (callbackUrl?: string) =>
    `/signin?callbackUrl=${encodeURIComponent(callbackUrl ?? '/')}` as const,
  signup: (callbackUrl?: string) =>
    `/signup?callbackUrl=${encodeURIComponent(callbackUrl ?? '/')}` as const,
} as const

/**
 * The path and query to come back to after signing in or up, as `Links.signin` and `Links.signup`
 * take it. `search` is a query string with or without its leading `?`; an empty one adds nothing.
 */
export function getCallbackPath(pathname: string, search: string) {
  const query = search.startsWith('?') ? search.slice(1) : search

  return query ? `${pathname}?${query}` : pathname
}

/**
 * The page to return to after signing in or up. Only a path on this site is accepted, so a crafted
 * link cannot send someone elsewhere; anything else falls back to the home page.
 */
export function getSafeCallbackUrl(value: string | string[] | undefined) {
  const callbackUrl = Array.isArray(value) ? value[0] : value

  if (!callbackUrl || !callbackUrl.startsWith('/') || /^\/[/\\]/.test(callbackUrl)) return '/'

  return callbackUrl
}
