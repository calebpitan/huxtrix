/**
 * Every string the author sees about saving a draft, in one place: the status words, the message
 * for each reason saving stopped, and the dialog shown when leaving cannot save first. Rewording
 * any of them is a change to this file alone.
 */
import { DRAFT_BODY_MAX_BYTES, DRAFT_LIMIT } from '@hux/content'

import type { DraftSavePhase, StopReason } from './draft-save-queue'

/**
 * A byte limit as an author reads it, in decimal units: 1,000,000 is `1 MB`, 64,000 is `64 KB`, and
 * a limit that is not a whole number of units keeps one decimal: `1.5 MB`.
 */
export function formatByteLimit(bytes: number): string {
  const [unit, size] =
    bytes >= 1_000_000 ? ['MB', 1_000_000] : bytes >= 1_000 ? ['KB', 1_000] : ['bytes', 1]
  const amount = Math.round((bytes / size) * 10) / 10
  return `${amount.toLocaleString('en')} ${unit}`
}

const TOO_LARGE = `This draft is too long to save. The most is ${formatByteLimit(DRAFT_BODY_MAX_BYTES)}. Shorten it to keep saving.`

/** The status word in the editor's header, before the counts. Phases without one show counts only. */
export const SAVE_STATUS_WORDS: Readonly<Record<DraftSavePhase, string | null>> = {
  new: null,
  // The few seconds between a change and its request: the counts alone, never a word that would
  // flicker on every pause.
  waiting: null,
  saving: 'Saving…',
  saved: 'Saved',
  failed: 'Could not save',
  offline: 'Could not save',
  stopped: 'Could not save',
}

/** The publish step's header, which shows a status without counts. */
export const PUBLISH_STATUS_TEXT: Readonly<Record<DraftSavePhase, string | null>> = {
  new: null,
  waiting: null,
  saving: 'Saving…',
  saved: 'Draft saved',
  failed: 'Could not save',
  offline: 'Could not save',
  stopped: 'Could not save',
}

/** What the announcer says when a draft saves again after a failure. */
export const SAVED_AGAIN_ANNOUNCEMENT = 'Saved'

const PAGE_PROBLEM =
  'This draft could not be saved because of a problem with this page. Reload to try again.'

/** What the alert can offer besides its message. */
export type SaveAlertAction = 'try-again' | 'sign-in' | null

export interface SaveAlertCopy {
  message: string
  /** `try-again` offers the button; `sign-in` offers it and a link to sign in in a new tab */
  action: SaveAlertAction
}

/** The alert's message for each reason saving stopped. */
export const STOP_REASON_COPY: Readonly<Record<StopReason, SaveAlertCopy>> = {
  conflict: {
    message:
      'This draft was changed in another tab or on another device. Saving here has stopped so nothing is overwritten. Copy what you need, then reload to see the saved version.',
    action: null,
  },
  'signed-out': {
    message:
      'You were signed out, so this draft is not being saved. Sign in again in another tab, then try again. Your text stays here.',
    action: 'sign-in',
  },
  'draft-too-large': {
    message: TOO_LARGE,
    action: null,
  },
  'request-too-large': {
    message: TOO_LARGE,
    action: null,
  },
  'draft-body-too-deep': {
    message: 'This draft is nested too deeply to save. Remove some nesting to keep saving.',
    action: null,
  },
  'input-too-deep': {
    message: 'This draft is nested too deeply to save. Remove some nesting to keep saving.',
    action: null,
  },
  'draft-space-not-found': {
    message: 'This space no longer exists. Choose another to keep saving.',
    action: null,
  },
  'draft-image-not-usable': {
    message: "This image can't be used. Add it again.",
    action: null,
  },
  'draft-limit-reached': {
    message: `You have ${DRAFT_LIMIT} drafts. Delete one to start another.`,
    action: 'try-again',
  },
  'draft-not-found': {
    message: 'This draft no longer exists, so changes here are not saved.',
    action: null,
  },
  'draft-published': {
    message: 'This draft has been published, so changes here are not saved.',
    action: null,
  },
  // The body holds a value JSON cannot; the editor never makes one, so it is the page's problem.
  'draft-body-invalid': {
    message: PAGE_PROBLEM,
    action: null,
  },
  'bad-input': {
    message: PAGE_PROBLEM,
    action: null,
  },
}

/** The alert below `lg`, where there is no header label, while a save is retried. */
export const FAILED_COPY: SaveAlertCopy = {
  message: 'Could not save. Trying again…',
  action: 'try-again',
}

/** The alert below `lg` while the browser is offline with changes unsaved. */
export const OFFLINE_COPY: SaveAlertCopy = {
  message: "You're offline. Changes will be saved when you're back online.",
  action: null,
}

/** The alert for a phase, or `null` when the phase shows none at this width. */
export function saveAlertCopy(
  phase: DraftSavePhase,
  reason: StopReason | undefined,
  { narrow, onDevice = false }: { narrow: boolean; onDevice?: boolean },
): SaveAlertCopy | null {
  if (phase === 'stopped' && reason) return STOP_REASON_COPY[reason]
  if (!narrow) return null
  if (phase === 'failed') return onDevice ? FAILED_ON_DEVICE_COPY : FAILED_COPY
  if (phase === 'offline') return onDevice ? OFFLINE_ON_DEVICE_COPY : OFFLINE_COPY
  return null
}

/**
 * The status word while a save cannot reach the server and the browser holds the latest text in
 * its recovery copy (#73). The ticket's open question: the word can change here alone.
 */
export const ON_DEVICE_WORD = 'Saved on this device'

/** The narrow alert while failing, with the recovery copy written. */
export const FAILED_ON_DEVICE_COPY: SaveAlertCopy = {
  message: `${ON_DEVICE_WORD}. Trying to save…`,
  action: 'try-again',
}

/** The narrow alert while offline, with the recovery copy written. */
export const OFFLINE_ON_DEVICE_COPY: SaveAlertCopy = {
  message: `${ON_DEVICE_WORD}. It will be saved when you're back online.`,
  action: null,
}

/** Stops after which nothing will save the draft: the label stays as it is, copy or not. */
const FINAL_STOP_REASONS: ReadonlySet<StopReason> = new Set<StopReason>([
  'draft-published',
  'draft-not-found',
])

/**
 * Whether the label reads `ON_DEVICE_WORD`: failing, offline or stopped (not for good) while the
 * browser holds the latest text. `waiting` and `saving` keep their words, so nothing flickers.
 */
export function showsOnDevice(
  status: { phase: DraftSavePhase; reason?: StopReason },
  onDevice: boolean,
): boolean {
  if (!onDevice) return false
  if (status.phase === 'failed' || status.phase === 'offline') return true
  return (
    status.phase === 'stopped' &&
    (status.reason === undefined || !FINAL_STOP_REASONS.has(status.reason))
  )
}

export const TRY_AGAIN_LABEL = 'Try again'
export const SIGN_IN_LABEL = 'Sign in'
/** The link beside a published draft's alert: the draft's address takes the author to the post. */
export const OPEN_POST_LABEL = 'Open the post'

/** The dialog shown when leaving the create routes would lose changes no save can send now. */
export const LEAVE_DIALOG_COPY = {
  title: 'Unsaved changes will be lost',
  description: 'Some changes are not saved. Try again, or leave without them.',
  stillFailing: 'Still could not save.',
  tryAgain: TRY_AGAIN_LABEL,
  leave: 'Leave anyway',
} as const
