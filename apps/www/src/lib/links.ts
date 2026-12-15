export const Links = {
  profile: {
    edit: '/profile/edit',
  },
  signin: (callbackUrl?: string) =>
    `/signin?callbackUrl=${encodeURIComponent(callbackUrl ?? '/')}` as const,
  signup: (callbackUrl?: string) =>
    `/signup?callbackUrl=${encodeURIComponent(callbackUrl ?? '/')}` as const,
} as const

/**
 * The page to return to after signing in or up. Only a path on this site is accepted, so a crafted
 * link cannot send someone elsewhere; anything else falls back to the home page.
 */
export function getSafeCallbackUrl(value: string | string[] | undefined) {
  const callbackUrl = Array.isArray(value) ? value[0] : value

  if (!callbackUrl || !callbackUrl.startsWith('/') || /^\/[/\\]/.test(callbackUrl)) return '/'

  return callbackUrl
}
