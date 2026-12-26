/**
 * Every string the author sees about saving a draft, in one place: the status words, the message
 * for each reason saving stopped, and the dialog shown when leaving cannot save first. Rewording
 * any of them is a change to this file alone.
 */
import { DRAFT_BODY_MAX_BYTES, DRAFT_LIMIT } from '@hux/content'

import { type DraftSavePhase, type StopReason, isFinalStop } from './draft-save-queue'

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
    message: "An image in the cover or gallery can't be used. Remove it to keep saving.",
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

/** The alert while a save is retried. */
export const FAILED_COPY: SaveAlertCopy = {
  message: 'Could not save. Trying again…',
  action: 'try-again',
}

/** The alert while the browser is offline with changes unsaved. */
export const OFFLINE_COPY: SaveAlertCopy = {
  message: "You're offline. Changes will be saved when you're back online.",
  action: null,
}

/** The alert for a phase, at every width, or `null` when the phase shows none. */
export function saveAlertCopy(
  phase: DraftSavePhase,
  reason: StopReason | undefined,
  { onDevice = false }: { onDevice?: boolean } = {},
): SaveAlertCopy | null {
  if (phase === 'stopped' && reason) return STOP_REASON_COPY[reason]
  if (phase === 'failed') return onDevice ? FAILED_ON_DEVICE_COPY : FAILED_COPY
  if (phase === 'offline') return onDevice ? OFFLINE_ON_DEVICE_COPY : OFFLINE_COPY
  return null
}

/**
 * The status word while a save cannot reach the server and the browser holds the latest text in
 * its recovery copy (#73). The ticket's open question: the word can change here alone.
 */
export const ON_DEVICE_WORD = 'Saved on this device'

/** The alert while failing, with the recovery copy written. */
export const FAILED_ON_DEVICE_COPY: SaveAlertCopy = {
  message: `${ON_DEVICE_WORD}. Trying to save…`,
  action: 'try-again',
}

/** The alert while offline, with the recovery copy written. */
export const OFFLINE_ON_DEVICE_COPY: SaveAlertCopy = {
  message: `${ON_DEVICE_WORD}. It will be saved when you're back online.`,
  action: null,
}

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
  // After a final stop the label stays as it is, copy or not.
  return status.phase === 'stopped' && !isFinalStop(status)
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

/**
 * The conflict dialog (#72). The final words are an open question of the ticket: rewording them is
 * a change here alone. Neither side is "before", so the marks are named by side.
 */
export const CONFLICT_COPY = {
  title: 'This draft changed somewhere else',
  description:
    'It was saved in another tab or on another device after this one last saved. Nothing has been overwritten. Choose what to keep.',
  /** Followed by the copy's local date and time */
  savedAt: 'Saved copy last changed',
  newerEditor:
    'The saved copy was written by a newer version of the editor, so this page can’t show it.',
  device: 'This device',
  saved: 'Saved copy',
  onlyDevice: 'Only on this device',
  onlySaved: 'Only in the saved copy',
  legend: 'Marked text is only on one side:',
  /** The name of the region that holds what differs */
  compared: 'What differs',
  /** A block only on one side that holds no text */
  emptyBlock: 'An empty line',
  body: 'Text',
  comparing: 'Comparing…',
  cannotCompare: 'The text can’t be compared here.',
  words: (count: number) => (count === 1 ? '1 word' : `${count.toLocaleString('en')} words`),
  sameBody: 'The text is the same on both.',
  /** A run of blocks both sides hold as they are, folded */
  unchanged: (count: number) =>
    count === 1 ? '1 unchanged paragraph' : `${count.toLocaleString('en')} unchanged paragraphs`,
  keep: {
    label: 'Keep this version',
    line: 'Saves what this device has over the saved copy.',
  },
  useSaved: {
    label: 'Use the saved copy',
    line: 'Shows the saved copy here. What this device has that it doesn’t is discarded.',
    unopenable: 'Shows the saved copy’s notice here, and nothing here is saved.',
  },
  keepBoth: {
    label: 'Keep both as two drafts',
    line: 'Keeps this version here and saves the saved copy as a separate draft.',
    withoutImages:
      'Keeps this version here and saves the saved copy as a separate draft, without its images.',
    unopenable: 'Not available: this page can’t open the saved copy to copy it.',
    noText: 'Not available: the saved copy holds no text to keep.',
  },
  publishing: 'This draft is being published. Wait for it to finish, then choose.',
  changedAgain: 'The saved copy changed again. This is the newest one.',
  failed: {
    offline: 'You’re offline, so nothing was saved. Try again once you’re back online.',
    failed: 'Couldn’t save. Check your connection and try again.',
    publishing: 'This draft is being published, so nothing was changed. Try again in a moment.',
    /** Saving is paused or the draft was closed: pressing again cannot help */
    other: 'That didn’t work, and nothing was changed.',
  },
  done: {
    keep: 'Kept this version.',
    useSaved: 'Now showing the saved copy.',
    keepBoth: 'The saved copy is now a separate draft.',
    keepBothSaved: 'The saved copy is now a separate draft, and this version is kept here.',
  },
} as const

/** The labels of the compared fields, by saved field; a field with none shows its name. */
export const CONFLICT_FIELD_LABELS: Readonly<Record<string, string>> = {
  type: 'Kind',
  title: 'Title',
  subtitle: 'Subtitle',
  spaceId: 'Space',
  tags: 'Tags',
  visibility: 'Who can see it',
  rewardsEnabled: 'Rewards',
  coverAssetId: 'Cover',
  media: 'Images',
}

/**
 * The same dialog when every draft at risk has its recovery copy written (#73): only the save is
 * at risk. The owner may change the words.
 */
export const LEAVE_ON_DEVICE_DIALOG_COPY = {
  title: `${ON_DEVICE_WORD} only`,
  description:
    "These changes haven't reached your account yet. Try again, or leave: they'll be saved the next time you open this draft in this browser.",
  stillFailing: LEAVE_DIALOG_COPY.stillFailing,
  tryAgain: TRY_AGAIN_LABEL,
  leave: 'Leave',
} as const

/** The leave dialog's words: the on-device ones only when every draft at risk is copied. */
export function leaveDialogCopy(
  allOnDevice: boolean,
): typeof LEAVE_DIALOG_COPY | typeof LEAVE_ON_DEVICE_DIALOG_COPY {
  return allOnDevice ? LEAVE_ON_DEVICE_DIALOG_COPY : LEAVE_DIALOG_COPY
}

/** The leave dialog when an image would be lost: Try again cannot save a picture, so it has none */
export const LEAVE_IMAGES_DIALOG_COPY = {
  keepEditing: 'Keep editing',
  leave: 'Leave',
} as const

/**
 * The leave dialog's title and description when an image would be lost (`DraftStore.imageLeaveRisk`):
 * one on its way would be canceled, one that failed was never added. `saves` when a change of the
 * text is at risk too.
 */
export function leaveImagesCopy(risk: { uploading: number; failed: number; saves: boolean }): {
  title: string
  description: string
} {
  const total = risk.uploading + risk.failed
  if (risk.uploading > 0) {
    const several = risk.uploading > 1
    return {
      title: several ? 'Images are still uploading' : 'An image is still uploading',
      description: risk.saves
        ? `Your latest changes and ${total > 1 ? 'some image uploads' : 'an image upload'} aren't saved yet.`
        : risk.failed > 0
          ? // One on its way and one that failed: neither will be in the draft.
            "If you leave now, they won't be in your draft."
          : several
            ? "If you leave now, they won't be added to your draft."
            : "If you leave now, it won't be added to your draft.",
    }
  }
  const several = risk.failed > 1
  return {
    title: several ? "Some images didn't upload" : "An image didn't upload",
    description: risk.saves
      ? `Your latest changes and ${several ? 'some image uploads' : 'an image upload'} aren't saved yet.`
      : several
        ? "If you leave now, they won't be in your draft."
        : "If you leave now, it won't be in your draft.",
  }
}
