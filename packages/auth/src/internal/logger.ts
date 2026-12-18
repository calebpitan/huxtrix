import { getLogger } from '@hux/logger'
import { describeChain } from '@hux/logger/failure'

import { AuthError, type NextAuthConfig } from 'next-auth'

// Auth.js's own logger prints an error's message, the stack of its cause, and the fields of the
// database error spread on that cause; with `debug`, every adapter call's arguments and the
// request. Those hold an email, a name, a session token, a verification token's hash. This one
// writes through @hux/logger and reads none of them: an error by its Auth.js type and kind and the
// classes and codes down its chain, a warning by its code, a debug step by its name.

/** An Auth.js error `type` or `kind`, such as `AdapterError` or `signIn`. */
const TOKEN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/
/** The codes Auth.js warns with (its `WarningCode`). Any other value is logged as `unknown`. */
const WARNING_CODES = new Set([
  'csrf-disabled',
  'debug-enabled',
  'env-url-basepath-mismatch',
  'env-url-basepath-redundant',
  'experimental-webauthn',
])
/** An Auth.js debug message: `adapter_getUserByEmail`, `request`, `authorization url is ready`. */
const STEP = /^[A-Za-z][A-Za-z0-9_ ]{0,63}$/

/**
 * The Auth.js error types the visitor causes. One of them with nothing under it is a warning; any
 * error with an underlying error, a failed query included, is a server fault.
 */
const CLIENT_ERROR_TYPES = new Set([
  'AccessDenied',
  'AccountNotLinked',
  'CredentialsSignin',
  'InvalidCheck',
  'MissingCSRF',
  'OAuthAccountNotLinked',
  'UnknownAction',
  'Verification',
  'WebAuthnVerificationError',
])

type AuthLogger = Required<NonNullable<NextAuthConfig['logger']>>

export interface AuthLoggerOptions {
  /** Write a debug line for each step Auth.js reports; never its data */
  debug: boolean
}

function read(value: object, key: string): unknown {
  try {
    return (value as Record<string, unknown>)[key]
  } catch {
    return undefined
  }
}

function token(value: unknown, rule: RegExp, fallback: string): string {
  return typeof value === 'string' && rule.test(value) ? value : fallback
}

/**
 * The `logger` handed to Auth.js. Every level is set, so its default logger, which writes to the
 * console, is never used.
 */
export function createAuthLogger(options: AuthLoggerOptions): AuthLogger {
  return {
    error(error: unknown) {
      const failure = describeChain(error, { frames: true })
      const isAuthError = error instanceof AuthError
      const type = isAuthError
        ? token(read(error, 'type'), TOKEN, 'AuthError')
        : (failure[0]?.type ?? 'unknown')
      const authError: { type: string; kind?: string } = { type }
      if (isAuthError) authError.kind = token(read(error, 'kind'), TOKEN, 'error')

      const clientError = isAuthError && CLIENT_ERROR_TYPES.has(type) && failure.length === 1
      const log = getLogger()
      if (clientError) {
        log.warn('sign-in failed', {
          authError,
          failure: describeChain(error, { frames: false }),
        })
      } else {
        log.error('sign-in failed', undefined, { authError, failure })
      }
    },
    warn(code: unknown) {
      const known = typeof code === 'string' && WARNING_CODES.has(code)
      getLogger().warn('sign-in library warning', { code: known ? code : 'unknown' })
    },
    debug(message: unknown) {
      // Auth.js turns its own debug off only when no `logger.debug` is given, so the flag is
      // checked here. The second argument, the step's data, is never read.
      if (!options.debug) return
      getLogger().debug('sign-in step', { step: token(message, STEP, 'other') })
    },
  }
}
