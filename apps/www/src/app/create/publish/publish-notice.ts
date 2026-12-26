import type { Draft } from '@/compositions/editor/TextEditorProvider'
import type { StopReason } from '@/compositions/editor/draft-save-queue'

import { IMAGE_UPLOADING_TEXT, UPLOAD_FAILED_TEXT, uploadFailedText } from './problem-copy'
import type { NotSaved, PublishOutcome } from './run-publish'

const NOT_SAVED = 'Your latest changes couldn’t be saved, so nothing was published. Try again.'
const SAVING_STOPPED =
  'Saving stopped, so nothing was published. Fix what the message above says, then publish.'

/**
 * What a publish says when the last save stopped, by stop reason. The save alert already shows the
 * stop itself; this says what it meant for the publish.
 */
const STOPPED: Record<StopReason, string> = {
  // The conflict dialog is open beside this: it says what happened, this what it meant here.
  conflict: 'Nothing was published. Choose which version to keep, then publish.',
  'signed-out': 'You’re signed out, so nothing was published. Sign in, then publish.',
  'bad-input': NOT_SAVED,
  'draft-published': 'This draft was already published.',
  'draft-not-found': 'This draft no longer exists, so it can’t be published.',
  'draft-body-invalid': SAVING_STOPPED,
  'draft-body-too-deep': SAVING_STOPPED,
  'draft-image-not-usable': SAVING_STOPPED,
  'draft-limit-reached': SAVING_STOPPED,
  'draft-space-not-found': SAVING_STOPPED,
  'draft-too-large': SAVING_STOPPED,
  'input-too-deep': SAVING_STOPPED,
  'request-too-large': SAVING_STOPPED,
}

/**
 * `post.publish` answered that the draft is at another revision than this tab's: another tab or
 * device saved it since. Nothing here was unsaved, so request.tsx loads the newer copy in place
 * (#72) and says so; this is what shows when it could not (the read failed, or the author changed
 * something meanwhile): a reload loads the newer copy.
 */
const PUBLISH_CONFLICT =
  'Nothing was published: this draft was changed in another tab or on another device. Reload the page to see the latest version, then publish.'

function notSavedText(result: NotSaved): string {
  switch (result.why) {
    case 'stopped':
      return STOPPED[result.stop]
    case 'failed':
    case 'timeout':
    case 'paused':
    case 'disposed':
    case 'still-unsaved':
      return NOT_SAVED
    case 'offline':
      return 'You’re offline, so nothing was published. Publish again once you’re back online.'
    default: {
      const unknown: never = result
      return unknown
    }
  }
}

/**
 * What the live region says for an outcome, and the notice it leaves when it is not a field's.
 * `type` is the draft's: an article is published from its publish step, which does not show the
 * body, so a failure only in the body says where it is.
 */
export function publishNotice(outcome: PublishOutcome, type?: Draft['type']): string | null {
  switch (outcome.kind) {
    case 'published':
      return 'Published.'
    case 'refused':
      return outcome.problems.length === 1
        ? 'This can’t be published yet: one thing needs fixing.'
        : `This can’t be published yet: ${outcome.problems.length} things need fixing.`
    case 'upload-failed':
      return type === 'article' &&
        outcome.fields.length > 0 &&
        outcome.fields.every((field) => field === 'body')
        ? uploadFailedText('body', type)
        : UPLOAD_FAILED_TEXT
    case 'uploads-pending':
      return IMAGE_UPLOADING_TEXT
    case 'not-saved':
      return notSavedText(outcome)
    case 'nothing':
      return 'There’s nothing to publish yet.'
    case 'conflict':
      // `post.publish` refused the revision and the saved copy could not be shown in place
      // (`showLatestAfterPublishConflict`); with the copy shown, request.tsx says so instead.
      return PUBLISH_CONFLICT
    case 'not-found':
      return STOPPED['draft-not-found']
    case 'signed-out':
      return STOPPED['signed-out']
    case 'no-answer':
      return 'We couldn’t reach the server, so this may not be published yet. Try again: it won’t publish twice.'
    case 'busy':
      return null
    default: {
      const unknown: never = outcome
      return unknown
    }
  }
}
