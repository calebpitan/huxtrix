import { InvalidKeyError } from './errors'

const MAX_KEY_BYTES = 1024
const SEGMENT = /^[A-Za-z0-9._-]+$/

/**
 * Checks a key the server built: slash-separated segments of letters, digits, `.`, `_`, and `-`,
 * none of them `.` or `..`, at most 1,024 bytes (R2's limit). Keys never come from a browser, so
 * a failure here is a bug, not a refusal.
 */
export function assertKey(key: string): string {
  const segments = key.split('/')
  const valid =
    key.length > 0 &&
    Buffer.byteLength(key) <= MAX_KEY_BYTES &&
    segments.every((segment) => SEGMENT.test(segment) && segment !== '.' && segment !== '..')

  if (!valid) throw new InvalidKeyError()
  return key
}

/**
 * Normalises the image host's base URL once: absolute `http:` or `https:`, no query or fragment,
 * and a trailing slash, so a base with a path (`http://127.0.0.1:9000/huxtrix-images`) keeps it.
 * Without the slash, `new URL(key, base)` would drop the base's last segment.
 */
export function normaliseBaseUrl(base: string): string {
  const url = new URL(base)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new TypeError('The image host must be an http or https URL')
  }
  if (url.username !== '' || url.password !== '') {
    throw new TypeError('The image host must not hold a username or password')
  }
  if (url.search !== '' || url.hash !== '') {
    throw new TypeError('The image host must not have a query or fragment')
  }
  if (!url.pathname.endsWith('/')) url.pathname = `${url.pathname}/`
  return url.toString()
}

/** The public URL of `key` under a base from `normaliseBaseUrl`. */
export function publicUrlFor(normalisedBase: string, key: string): string {
  return new URL(assertKey(key), normalisedBase).toString()
}
