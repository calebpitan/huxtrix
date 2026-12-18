import { type ChainStep, type FailureLink, describeChain } from '@hux/logger/failure'
import { TRPCError } from '@trpc/server'
import { getHTTPStatusCodeFromError } from '@trpc/server/http'

import { isDieReason, isFailReason, isInterruptReason } from 'effect/Cause'

import { type ErrorReason, errorReasonOf } from './errors/reasons'
import { readEffectCause } from './mapEffectError'

// What a failed call may leave in a log line and in a response. The chain of errors is described
// by `describeChain` in `@hux/logger/failure`, which reads no message, statement, parameter or
// database `detail`. This file adds what only tRPC knows: the code, the HTTP status, the reason,
// the failures of an Effect cause, and zod's issues, whose path can hold a record key.

/** The most failures read from one Effect cause. */
const MAX_CAUSE_REASONS = 3
/** The most zod issues described; the total is logged too. */
const MAX_ISSUES = 10
/** The most errors searched for zod issues down one cause chain. */
const MAX_CHAIN = 6

/** A zod issue code, such as `too_big`. */
const ISSUE_CODE = /^[a-z_]{1,40}$/
/** A path element that can be kept: a short identifier. Anything else may be a record key. */
const PATH_KEY = /^[A-Za-z_$][\w$]{0,39}$/

export type { FailureLink }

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

/** The failures of an Effect cause stored on a server fault, as further steps of the chain. */
function effectCauseSteps(value: object): (ChainStep | { link: FailureLink })[] | undefined {
  const effectCause = readEffectCause(value)
  if (effectCause === undefined) return undefined
  const steps: (ChainStep | { link: FailureLink })[] = []
  for (const reason of effectCause.reasons.slice(0, MAX_CAUSE_REASONS)) {
    if (isFailReason(reason)) steps.push({ value: reason.error, kind: 'fail' })
    else if (isDieReason(reason)) steps.push({ value: reason.defect, kind: 'die' })
    else if (isInterruptReason(reason))
      steps.push({ link: { type: 'Interrupt', kind: 'interrupt' } })
  }
  return steps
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
    failure: describeChain(error, { frames: options.frames, expand: effectCauseSteps }),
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
  const frames = describeChain(error, { frames: true })[0]?.frames ?? []
  return {
    message: safe,
    stack: [`TRPCError: ${safe}`, ...frames.map((f) => `    ${f}`)].join('\n'),
  }
}
