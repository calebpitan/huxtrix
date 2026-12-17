/** Which create route a path is: the editor or the publish step, of the new draft or a stored one. */
export interface CreateRoute {
  step: 'edit' | 'publish'
  /** `null` for the new draft of `/create`. */
  draftId: string | null
}

/**
 * The create route of `pathname`, or `null` for any other page. Readers outside the routes' own
 * pages (the app bar slot, which falls back to one page for every route) read the step from it
 * rather than comparing paths, so a draft's routes count as the same steps.
 */
export function createRouteOf(pathname: string): CreateRoute | null {
  const [first, second, third, ...rest] = pathname.split('/').filter(Boolean)
  if (first !== 'create' || rest.length > 0) return null
  if (second === undefined) return { step: 'edit', draftId: null }
  if (second === 'publish' && third === undefined) return { step: 'publish', draftId: null }
  if (second === 'publish') return null
  if (third === undefined) return { step: 'edit', draftId: second }
  if (third === 'publish') return { step: 'publish', draftId: second }
  return null
}
