// The queue's reasons against the server's code: every refusal `draft.save` can answer has a stop
// reason and a message. The type half fails `yarn typecheck`; the runtime half reads the error
// classes the server exports.
import * as trpc from '@hux/trpc'
import { ERROR_REASONS, type ErrorReason } from '@hux/trpc'

import { expect, expectTypeOf, test } from 'vitest'

import { STOP_REASON_COPY } from './draft-save-copy'
import type { DraftSaveRefusal, StopReason } from './draft-save-queue'

test('every reason the server can refuse a save with is a stop reason', () => {
  expectTypeOf<Exclude<DraftSaveRefusal, StopReason>>().toBeNever()
  // The queue's own reasons are the three the server has no tagged error for.
  expectTypeOf<Exclude<StopReason, ErrorReason>>().toEqualTypeOf<
    'conflict' | 'signed-out' | 'bad-input'
  >()
})

test('every draft and request error class the server exports has a message', () => {
  const classes = Object.entries(trpc).filter(
    ([name, value]) =>
      typeof value === 'function' && /^(Draft|Request|Input)[A-Za-z]*Error$/.test(name),
  )
  expect(classes.length).toBeGreaterThanOrEqual(10)

  for (const [name, ErrorClass] of classes) {
    const error: unknown = new (ErrorClass as new () => object)()
    const reason = (error as { reason?: unknown }).reason
    expect(reason, name).toBeTypeOf('string')
    expect(Object.keys(STOP_REASON_COPY), `${name} (${String(reason)})`).toContain(reason)
  }
})

test('the stop reasons from the server are exactly its draft and request reasons', () => {
  const fromServer = ERROR_REASONS.filter(
    (reason) =>
      reason.startsWith('draft-') || reason === 'input-too-deep' || reason === 'request-too-large',
  )
  const local = ['conflict', 'signed-out', 'bad-input']
  expect(
    Object.keys(STOP_REASON_COPY)
      .filter((reason) => !local.includes(reason))
      .sort(),
  ).toEqual([...fromServer].sort())
})
