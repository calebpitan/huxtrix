import { TRPCError } from '@trpc/server'
import { getHTTPStatusCodeFromError } from '@trpc/server/http'

import { isDieReason, isFailReason, isInterruptReason } from 'effect/Cause'

import { type ErrorReason, errorReasonOf } from './errors/reasons'
import { readEffectCause } from './mapEffectError'

// What a failed call may leave in a log line and in a response. An error's message, a database
// error's `detail` and `where`, and a failed query's statement and parameters can all hold what an
// author typed, so none of them is kept. Codes, constraint names and stack frames are, because
// they are written by code, not by authors, and they are what whoever is on call needs.

/** The most errors described down one cause chain. */
const MAX_CHAIN = 6
/** The most failures read from one Effect cause. */
const MAX_CAUSE_REASONS = 3
/** The most frames kept from one stack, and the longest frame. */
const MAX_FRAMES = 8
const MAX_FRAME_LENGTH = 200
/** The most zod issues described; the total is logged too. */
const MAX_ISSUES = 10

/** A code written by code: `ECONNREFUSED`, `40P01`, `INTERNAL_SERVER_ERROR`. */
const CODE_TOKEN = /^[A-Z0-9_]{1,40}$/
/** A class, constraint, table, column or routine name. */
const IDENTIFIER = /^[A-Za-z_$][\w$]{0,63}$/
/** A zod issue code, such as `too_big`. */
const ISSUE_CODE = /^[a-z_]{1,40}$/
/** A path element that can be kept: a short identifier. Anything else may be a record key. */
const PATH_KEY = /^[A-Za-z_$][\w$]{0,39}$/
const FRAME = /^\s+at /

export interface FailureLink {
  /** The class of the error, such as `DrizzleQueryError` */
  type: string
  /** How an Effect failure carried it: a typed failure, a defect, or an interruption */
  kind?: 'fail' | 'die' | 'interrupt'
  /** A short code token: a tRPC code, a SQLSTATE, a Node system error code */
  code?: string
  constraint?: string
  table?: string
  column?: string
  routine?: string
  frames?: string[]
}

export interface SafeIssue {
  code: string
  path: (string | number)[]
  message?: string
}

export interface FailureSummary {
  code: TRPCError['code']
  httpStatus: number
  reason: ErrorReason | null
  issues?: SafeIssue[]
  issueCount?: number
  failure: FailureLink[]
}

function isObject(value: unknown): value is Record<PropertyKey, unknown> {
  return typeof value === 'object' && value !== null
}

function pick(value: Record<PropertyKey, unknown>, key: string, rule: RegExp): string | undefined {
  const field = value[key]
  return typeof field === 'string' && rule.test(field) ? field : undefined
}

function typeOf(value: Record<PropertyKey, unknown>): string {
  const constructor = value.constructor
  const name = typeof constructor === 'function' ? constructor.name : undefined
  return name !== undefined && IDENTIFIER.test(name) ? name : 'Object'
}

/**
 * The frames of an error's stack, without its header. The header holds the message, which may
 * span lines, so the stack is cut right after the exact message text. A stack that does not hold
 * the message gives no frames rather than a guess.
 */
export function framesOf(error: unknown): string[] | undefined {
  if (!isObject(error) || typeof error.stack !== 'string') return undefined
  const stack = error.stack
  const message = typeof error.message === 'string' ? error.message : ''

  let rest: string
  if (message === '') {
    const end = stack.indexOf('\n')
    rest = end < 0 ? '' : stack.slice(end + 1)
  } else {
    const at = stack.indexOf(message)
    if (at < 0) return undefined
    rest = stack.slice(at + message.length)
  }

  return rest
    .split('\n')
    .filter((line) => FRAME.test(line))
    .slice(0, MAX_FRAMES)
    .map((line) => line.trim().slice(0, MAX_FRAME_LENGTH))
}

function describeLink(
  value: Record<PropertyKey, unknown>,
  kind: FailureLink['kind'],
  withFrames: boolean,
): FailureLink {
  const link: FailureLink = { type: typeOf(value) }
  if (kind !== undefined) link.kind = kind
  const code = pick(value, 'code', CODE_TOKEN)
  if (code !== undefined) link.code = code
  // A PostgresError names what refused the statement.
  const constraint = pick(value, 'constraint_name', IDENTIFIER)
  if (constraint !== undefined) link.constraint = constraint
  const table = pick(value, 'table_name', IDENTIFIER)
  if (table !== undefined) link.table = table
  const column = pick(value, 'column_name', IDENTIFIER)
  if (column !== undefined) link.column = column
  const routine = pick(value, 'routine', IDENTIFIER)
  if (routine !== undefined) link.routine = routine
  if (withFrames) {
    const frames = framesOf(value)
    if (frames !== undefined && frames.length > 0) link.frames = frames
  }
  return link
}

interface Pending {
  value: unknown
  kind?: FailureLink['kind']
}

/** Each error down the chain: the error, an Effect cause stored on it, and every `cause`. */
function chainOf(error: unknown, withFrames: boolean): FailureLink[] {
  const links: FailureLink[] = []
  const queue: Pending[] = [{ value: error }]
  const seen = new Set<unknown>()

  while (queue.length > 0 && links.length < MAX_CHAIN) {
    const next = queue.shift()
    if (next === undefined) break
    const { value, kind } = next

    if (!isObject(value)) {
      if (value !== undefined) links.push({ type: typeof value, ...(kind ? { kind } : {}) })
      continue
    }
    if (seen.has(value)) continue
    seen.add(value)
    links.push(describeLink(value, kind, withFrames))

    const effectCause = readEffectCause(value)
    if (effectCause !== undefined) {
      for (const reason of effectCause.reasons.slice(0, MAX_CAUSE_REASONS)) {
        if (isFailReason(reason)) queue.push({ value: reason.error, kind: 'fail' })
        else if (isDieReason(reason)) queue.push({ value: reason.defect, kind: 'die' })
        else if (isInterruptReason(reason)) links.push({ type: 'Interrupt', kind: 'interrupt' })
      }
    }
    if ('cause' in value) queue.push({ value: value.cause })
  }

  return links
}

function safePathElement(element: unknown): string | number {
  if (typeof element === 'number' && Number.isFinite(element)) return element
  if (typeof element === 'string' && PATH_KEY.test(element)) return element
  return '*'
}

/**
 * Zod issues as they may be shown: the code, the path with every element that could be the
 * caller's own text (a record key) replaced by `*`, and, when asked, zod's own message, which
 * holds no input (zod 4 leaves `input` out unless told to report it).
 */
export function safeIssues(issues: readonly unknown[], withMessages = false): SafeIssue[] {
  return issues.slice(0, MAX_ISSUES).map((issue) => {
    const record = isObject(issue) ? issue : {}
    const code =
      typeof record.code === 'string' && ISSUE_CODE.test(record.code) ? record.code : 'unknown'
    const path = Array.isArray(record.path) ? record.path.map(safePathElement) : []
    const safe: SafeIssue = { code, path }
    if (withMessages) {
      safe.message = typeof record.message === 'string' ? safeIssueMessage(record) : 'Invalid input'
    }
    return safe
  })
}

/** Zod's message, unless it names an unknown key, which is the caller's text. */
function safeIssueMessage(issue: Record<PropertyKey, unknown>): string {
  if (issue.code === 'unrecognized_keys') return 'Unrecognized key'
  return typeof issue.message === 'string' ? issue.message.slice(0, 200) : 'Invalid input'
}

/** The zod issues somewhere down the chain of a refused input, or `undefined`. */
export function issuesOf(error: unknown): readonly unknown[] | undefined {
  let current: unknown = error
  for (let depth = 0; depth < MAX_CHAIN && isObject(current); depth++) {
    if (Array.isArray(current.issues)) return current.issues as unknown[]
    current = current.cause
  }
  return undefined
}

/**
 * Everything the failure line logs about `error`. Never a message, a statement, a parameter, a
 * database `detail` or `where`, or a stack header.
 */
export function describeFailure(error: unknown, options: { frames: boolean }): FailureSummary {
  const trpc = error instanceof TRPCError ? error : undefined
  const summary: FailureSummary = {
    code: trpc?.code ?? 'INTERNAL_SERVER_ERROR',
    httpStatus: trpc ? getHTTPStatusCodeFromError(trpc) : 500,
    reason: errorReasonOf(error),
    failure: chainOf(error, options.frames),
  }

  const issues = issuesOf(error)
  if (issues !== undefined) {
    summary.issues = safeIssues(issues)
    summary.issueCount = issues.length
  }

  return summary
}

/**
 * The message and development stack a refused input is answered with. tRPC uses zod's error as
 * the message, and a zod path can hold a record key, which is the caller's text; the answer keeps
 * zod's issues with such keys replaced. Any other error is answered as it is.
 */
export function safeInputAnswer(
  error: unknown,
  message: string,
  stack: unknown,
): { message: string; stack?: string } {
  const issues = issuesOf(error)
  if (issues === undefined) return typeof stack === 'string' ? { message, stack } : { message }

  const safe = JSON.stringify(safeIssues(issues, true), null, 2)
  if (typeof stack !== 'string') return { message: safe }
  const frames = framesOf(error) ?? []
  return {
    message: safe,
    stack: [`TRPCError: ${safe}`, ...frames.map((f) => `    ${f}`)].join('\n'),
  }
}
