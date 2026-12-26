import { DRAFT_BODY_MAX_BYTES, DRAFT_LIMIT } from '@hux/content'

import { describe, expect, test } from 'vitest'

import {
  FAILED_COPY,
  FAILED_ON_DEVICE_COPY,
  LEAVE_DIALOG_COPY,
  OFFLINE_COPY,
  OFFLINE_ON_DEVICE_COPY,
  PUBLISH_STATUS_TEXT,
  SAVE_STATUS_WORDS,
  STOP_REASON_COPY,
  formatByteLimit,
  saveAlertCopy,
} from './draft-save-copy'

test('the header says Saving… only for a request in flight, and nothing in the wait before it', () => {
  expect(SAVE_STATUS_WORDS.waiting).toBeNull()
  expect(SAVE_STATUS_WORDS.new).toBeNull()
  expect(SAVE_STATUS_WORDS.saving).toBe('Saving…')
  expect(SAVE_STATUS_WORDS.saved).toBe('Saved')
  expect(PUBLISH_STATUS_TEXT.saved).toBe('Draft saved')
})

test('every phase that is not saving or saved, and not quiet, says Could not save', () => {
  for (const phase of ['failed', 'offline', 'stopped'] as const) {
    expect(SAVE_STATUS_WORDS[phase]).toBe('Could not save')
    expect(PUBLISH_STATUS_TEXT[phase]).toBe('Could not save')
  }
})

test('there are twelve alert messages in all: ten for the reasons and the two failing phases', () => {
  const messages = new Set([
    ...Object.values(STOP_REASON_COPY).map((copy) => copy.message),
    FAILED_COPY.message,
    OFFLINE_COPY.message,
  ])
  expect(messages.size).toBe(12)
})

describe('saveAlertCopy', () => {
  test('a stop shows its reason', () => {
    expect(saveAlertCopy('stopped', 'signed-out')).toBe(STOP_REASON_COPY['signed-out'])
    expect(saveAlertCopy('stopped', 'conflict')).toBe(STOP_REASON_COPY.conflict)
  })

  test('failed and offline show their alert, the on-device one when the copy holds the text', () => {
    expect(saveAlertCopy('failed', undefined)).toBe(FAILED_COPY)
    expect(saveAlertCopy('offline', undefined)).toBe(OFFLINE_COPY)
    expect(saveAlertCopy('failed', undefined, { onDevice: true })).toBe(FAILED_ON_DEVICE_COPY)
    expect(saveAlertCopy('offline', undefined, { onDevice: true })).toBe(OFFLINE_ON_DEVICE_COPY)
  })

  test.each(['new', 'saved', 'waiting', 'saving'] as const)('%s shows no alert', (phase) => {
    expect(saveAlertCopy(phase, undefined)).toBeNull()
  })
})

test('only signed out and the draft limit offer Try again', () => {
  const withAction = Object.entries(STOP_REASON_COPY)
    .filter(([, copy]) => copy.action !== null)
    .map(([reason, copy]) => [reason, copy.action])
  expect(withAction).toEqual([
    ['signed-out', 'sign-in'],
    ['draft-limit-reached', 'try-again'],
  ])
})

test('the leave dialog keeps the ticket title and the two decided buttons', () => {
  expect(LEAVE_DIALOG_COPY).toMatchObject({
    title: 'Unsaved changes will be lost',
    tryAgain: 'Try again',
    leave: 'Leave anyway',
  })
})

describe('the numbers in the copy come from the shared limits', () => {
  test.each([
    [1_000_000, '1 MB'],
    [1_500_000, '1.5 MB'],
    [2_000_000, '2 MB'],
    [64_000, '64 KB'],
    [65_536, '65.5 KB'],
    [999, '999 bytes'],
  ])('formatByteLimit(%d) is %s', (bytes, text) => {
    expect(formatByteLimit(bytes)).toBe(text)
  })

  test('too large names the body limit', () => {
    expect(STOP_REASON_COPY['draft-too-large'].message).toContain(
      `The most is ${formatByteLimit(DRAFT_BODY_MAX_BYTES)}.`,
    )
    expect(STOP_REASON_COPY['request-too-large'].message).toBe(
      STOP_REASON_COPY['draft-too-large'].message,
    )
  })

  test('the draft limit names the number of drafts', () => {
    expect(STOP_REASON_COPY['draft-limit-reached'].message).toBe(
      `You have ${DRAFT_LIMIT} drafts. Delete one to start another.`,
    )
  })
})
