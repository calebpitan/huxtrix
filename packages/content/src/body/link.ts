import { LINK_MAX_LENGTH } from './limits'

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

/**
 * The address a reader's link opens, or null when the link is drawn as its text: only an absolute
 * `http:`, `https:` or `mailto:` address of at most {@link LINK_MAX_LENGTH} characters. A user name
 * and a password are dropped.
 */
export function readableUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > LINK_MAX_LENGTH) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (!LINK_PROTOCOLS.has(url.protocol)) return null
  // A user name or password in an address is never shown to a reader.
  url.username = ''
  url.password = ''
  return url.href
}

/**
 * True when publish may store `value` as a link's address: the reader draws it as a link, and
 * draws it to the address the author wrote, with no user name or password to drop.
 */
export function isPublishableUrl(value: unknown): boolean {
  if (readableUrl(value) === null) return false
  const url = new URL(value as string)
  return url.username === '' && url.password === ''
}
