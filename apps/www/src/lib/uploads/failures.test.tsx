// How the transport reads a failed tRPC call. The machine retries only what is worth retrying, so
// a refusal must never come out as a network failure, and a network failure never as a refusal.
import { TRPCClientError } from '@trpc/client'

import { describe, expect, test } from 'vitest'

import { UploadCallError } from './session'
import { callFailureOf } from './transport'

function answered(httpStatus: number, reason: string | null) {
  return new TRPCClientError('refused', {
    result: { error: { message: 'refused', code: -32600, data: { httpStatus, reason } } },
  })
}

describe('callFailureOf', () => {
  test('a refusal with a reason keeps the reason and the status', () => {
    expect(callFailureOf(answered(429, 'upload-limit-reached'))).toEqual({
      kind: 'refused',
      reason: 'upload-limit-reached',
      status: 429,
    })
    expect(callFailureOf(answered(503, 'storage-unavailable'))).toEqual({
      kind: 'refused',
      reason: 'storage-unavailable',
      status: 503,
    })
  })

  test('a 4xx with no reason is refused, not retried', () => {
    expect(callFailureOf(answered(400, null))).toEqual({
      kind: 'refused',
      reason: null,
      status: 400,
    })
    expect(callFailureOf(answered(401, null))).toEqual({
      kind: 'refused',
      reason: null,
      status: 401,
    })
  })

  test('a 5xx with no reason is the server', () => {
    expect(callFailureOf(answered(500, null))).toEqual({ kind: 'server' })
  })

  test('a call with no answer is the network', () => {
    expect(
      callFailureOf(new TRPCClientError('fetch failed', { cause: new TypeError('fetch failed') })),
    ).toEqual({
      kind: 'network',
    })
    expect(callFailureOf(new TypeError('fetch failed'))).toEqual({ kind: 'network' })
  })

  test('an UploadCallError passes through', () => {
    expect(callFailureOf(new UploadCallError({ kind: 'stalled' }))).toEqual({ kind: 'stalled' })
  })
})
