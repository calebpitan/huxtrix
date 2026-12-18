/**
 * The username rule, shared by the profile forms in the browser, the API that saves a username, and
 * every lookup of a person by the address they are at. This module imports nothing.
 */

/** The longest username, in characters. Checked before the pattern, so no input is read twice. */
export const USERNAME_MAX_LENGTH = 30

/**
 * A letter, then letters and digits, in runs joined by single `_` or `.`. No separator at either
 * end and never two in a row.
 *
 * Each part can match a character in only one way: a run is letters and digits, and every later
 * group starts with a separator, which a run never holds. So a near miss is rejected in one pass,
 * whatever its length. The pattern it replaces (`^[A-Za-z]+(?:[_.]?[A-Za-z0-9]+)*$`, #85) could
 * split one run of letters in exponentially many ways and took seconds on 30 characters and a `!`.
 */
export const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9]*(?:[_.][A-Za-z0-9]+)*$/

/** True when `value` is a username someone could hold: the length first, then the pattern. */
export function isValidUsername(value: string): boolean {
  return value.length > 0 && value.length <= USERNAME_MAX_LENGTH && USERNAME_PATTERN.test(value)
}

/** What a person sees when the username they chose is one of the app's own paths. */
export const USERNAME_NOT_AVAILABLE = 'That username is not available.'
