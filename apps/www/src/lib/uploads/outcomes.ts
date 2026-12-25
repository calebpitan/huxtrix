import { IMAGE_LIMIT_TEXT } from '@hux/content'

/**
 * Why an upload failed, as the image shows it. A server refusal keeps its reason; the rest are the
 * browser's own: a check before anything is sent, a network that kept failing, an address that
 * kept expiring, a confirm that never answered.
 */
export type UploadFailure =
  // checked in the browser before anything is sent
  | 'not-an-image'
  | 'too-large'
  // refused by the server
  | 'asset-not-an-image'
  | 'asset-type-mismatch'
  | 'asset-too-large'
  | 'asset-too-many-pixels'
  | 'asset-too-wide-or-tall'
  | 'asset-too-many-frames'
  | 'asset-animation-too-large'
  | 'asset-type-not-allowed'
  | 'asset-upload-expired'
  | 'asset-not-found'
  | 'asset-processing-timeout'
  | 'upload-limit-reached'
  | 'storage-unavailable'
  | 'draft-not-found'
  | 'signed-out'
  // the browser gave up
  | 'network'
  | 'confirm-timeout'
  | 'server'

export interface FailureOutcome {
  /** What the image says. Never holds a value from the call: no address, no server message. */
  readonly message: string
  /** Whether Retry is offered. A refusal of the file itself is final: the same bytes fail again. */
  readonly retryable: boolean
}

const text = IMAGE_LIMIT_TEXT

/** What each failure says and whether it can be retried. Every reason has a row. */
export const FAILURE_OUTCOMES: Readonly<Record<UploadFailure, FailureOutcome>> = {
  'not-an-image': { message: `This file isn't a ${text.types} image.`, retryable: false },
  'too-large': { message: `This image is larger than ${text.uploadSize}.`, retryable: false },
  'asset-not-an-image': { message: `This file isn't a ${text.types} image.`, retryable: false },
  'asset-type-mismatch': {
    message: "This file's type doesn't match its contents.",
    retryable: false,
  },
  'asset-too-large': { message: `This image is larger than ${text.uploadSize}.`, retryable: false },
  'asset-too-many-pixels': {
    message: `This image has more than ${text.framePixels}. Use a smaller image.`,
    retryable: false,
  },
  'asset-too-wide-or-tall': {
    message: `This image is wider or taller than ${text.side}.`,
    retryable: false,
  },
  'asset-too-many-frames': {
    message: `This animation has more than ${text.frames}.`,
    retryable: false,
  },
  'asset-animation-too-large': {
    message: 'This animation is too large. Use fewer or smaller frames.',
    retryable: false,
  },
  'asset-type-not-allowed': {
    message: `This file type isn't supported. Use a ${text.types} image.`,
    retryable: false,
  },
  'asset-upload-expired': { message: 'This upload expired. Try again.', retryable: true },
  'asset-not-found': { message: "This upload can't be found. Try again.", retryable: true },
  'asset-processing-timeout': {
    message: 'This image took too long to process. Try again.',
    retryable: true,
  },
  'upload-limit-reached': {
    message: `You've reached today's limit of ${text.perDay}. Try again tomorrow.`,
    retryable: true,
  },
  'storage-unavailable': {
    message: "Image uploads aren't available right now.",
    retryable: true,
  },
  'draft-not-found': {
    message: "This draft can't be found, so the image can't upload.",
    retryable: false,
  },
  'signed-out': { message: 'Sign in again to upload this image.', retryable: true },
  network: { message: "This image couldn't upload. Check your connection.", retryable: true },
  'confirm-timeout': {
    message: "This image didn't finish processing. Try again.",
    retryable: true,
  },
  server: { message: "This image couldn't upload.", retryable: true },
}

/**
 * Why the draft is not stored yet, so an image waits for it. An image waiting for its draft holds
 * no upload slot.
 */
export type DraftWait =
  | { readonly kind: 'saving' }
  | { readonly kind: 'retrying' }
  | { readonly kind: 'offline' }
  | { readonly kind: 'stopped'; readonly reason: DraftStopReason }

/** Why the first save stopped trying on its own */
export type DraftStopReason =
  | 'draft-limit-reached'
  | 'signed-out'
  | 'draft-too-large'
  | 'draft-body-invalid'
  | 'failed'
  /**
   * No save can store this draft yet: a new draft before #71's save lands. Retry looks again once
   * the draft has been saved.
   */
  | 'not-saved'

export interface WaitOutcome {
  readonly message: string
  /** Retry asks for the first save again. Remove is always offered while waiting. */
  readonly retry: boolean
}

type WaitKey = Exclude<DraftWait['kind'], 'stopped'> | DraftStopReason

/** What an image waiting for its draft says, and whether it offers Retry. */
export const WAIT_OUTCOMES: Readonly<Record<WaitKey, WaitOutcome>> = {
  saving: { message: 'Saving the draft first…', retry: false },
  retrying: { message: "Couldn't save the draft yet. Trying again…", retry: false },
  offline: { message: "You're offline. The image uploads when you're back.", retry: false },
  'draft-limit-reached': {
    message: 'You have too many drafts. Delete one, then retry to upload this image.',
    retry: true,
  },
  'signed-out': { message: 'Sign in again to upload this image.', retry: true },
  'draft-too-large': {
    message: 'The draft is too large to save. Shorten it and the image uploads.',
    retry: false,
  },
  'draft-body-invalid': {
    message: "The draft can't be saved, so this image can't upload.",
    retry: false,
  },
  failed: { message: "The draft couldn't be saved. Retry to upload this image.", retry: true },
  'not-saved': { message: 'Save the draft, then retry to upload this image.', retry: true },
}

export function waitOutcome(wait: DraftWait): WaitOutcome {
  return WAIT_OUTCOMES[wait.kind === 'stopped' ? wait.reason : wait.kind]
}
