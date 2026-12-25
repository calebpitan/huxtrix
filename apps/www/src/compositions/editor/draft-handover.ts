import type { DraftHandover, HandedOverSession } from './draft-store'

let tabHandover: DraftHandover | undefined

/**
 * The sessions a create layout of this tab left with something unsaved, for the next one to take
 * over (see `DraftStore.disableSaving` and `DraftStore.open`). Made on first use, in the browser.
 * On the server there is no tab: each call gets a new, empty map, never kept in the module, so no
 * two requests can share one.
 */
export function getTabHandover(): DraftHandover {
  if (typeof window === 'undefined') return new Map<string, HandedOverSession>()
  tabHandover ??= new Map<string, HandedOverSession>()
  return tabHandover
}
