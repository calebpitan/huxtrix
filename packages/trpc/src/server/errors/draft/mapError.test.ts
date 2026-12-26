import { getHTTPStatusCodeFromError } from '@trpc/server/http'

import { fail } from 'effect/Cause'
import { describe, expect, test } from 'vitest'

import { mapEffectError } from '../../mapEffectError'
import { errorReasonOf } from '../reasons'
import { DraftBodyInvalidError } from './body-invalid'
import { DraftBodyTooDeepError } from './body-too-deep'
import { DraftImageNotUsableError } from './image-not-usable'
import { DraftLimitReachedError } from './limit-reached'
import { DraftNotFoundError } from './not-found'
import { DraftPublishedError } from './published'
import { DraftSpaceNotFoundError } from './space-not-found'
import { DraftTooLargeError } from './too-large'

describe('the draft errors', () => {
  test.for([
    [new DraftNotFoundError(), 404, 'draft-not-found', 'Draft not found.'],
    [new DraftPublishedError(), 404, 'draft-published', 'This draft has been published.'],
    [
      new DraftTooLargeError(),
      413,
      'draft-too-large',
      'This draft is too large to save. The limit is 1 MB.',
    ],
    [
      new DraftBodyTooDeepError(),
      422,
      'draft-body-too-deep',
      'This draft is nested too deeply to save.',
    ],
    [
      new DraftBodyInvalidError(),
      422,
      'draft-body-invalid',
      'This draft holds content that cannot be saved.',
    ],
    [
      new DraftSpaceNotFoundError(),
      422,
      'draft-space-not-found',
      'This space no longer exists. Choose another.',
    ],
    [
      new DraftImageNotUsableError(),
      422,
      'draft-image-not-usable',
      "An image in the cover or gallery can't be used. Remove it to keep saving.",
    ],
    [
      new DraftLimitReachedError(),
      422,
      'draft-limit-reached',
      'You have 200 drafts. Delete one to start another.',
    ],
  ] as const)(
    '%o answers %i with its reason and fixed message',
    ([failure, status, reason, message]) => {
      const error = mapEffectError(fail(failure))

      expect(getHTTPStatusCodeFromError(error)).toBe(status)
      expect(error.message).toBe(message)
      expect(errorReasonOf(error)).toBe(reason)
    },
  )
})
