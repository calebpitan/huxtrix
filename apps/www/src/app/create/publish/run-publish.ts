import type { PublishProblem } from '@hux/trpc'
import { TRPCClientError } from '@trpc/client'

import type { Draft } from '@/compositions/editor/TextEditorProvider'
import { type DraftBody, draftBodiesEqual } from '@/compositions/editor/draft-body'
import {
  type FlushResult,
  REQUEST_TIMEOUT_MS,
  type StopReason,
} from '@/compositions/editor/draft-save-queue'
import type { PausedDraft, SessionFlushResult } from '@/compositions/editor/draft-store'
import type { PublishUploads } from '@/compositions/editor/publish-uploads'

/** How long publish waits for the last save (`session.flush`): one save request's timeout. */
export const PUBLISH_FLUSH_TIMEOUT_MS = REQUEST_TIMEOUT_MS
/** How long publish waits for `post.publish` before it counts as no answer. */
export const PUBLISH_REQUEST_TIMEOUT_MS = REQUEST_TIMEOUT_MS
/** Flushes after the pause found something unsaved, before publish gives up. */
export const PUBLISH_FLUSH_RETRIES = 2

/** What `post.publish` answers. */
export interface PublishAnswer {
  status: 'published'
  post: { id: string; type: 'post' | 'article'; slug: string | null }
  username: string
}

/** Why the last save did not go through, so nothing was published. One per `flush` answer. */
export type NotSaved =
  | { why: 'stopped'; stop: StopReason }
  | { why: Exclude<FlushResult, { ok: true } | { reason: 'stopped' }>['reason'] }
  /** The pause still found unsaved changes after `PUBLISH_FLUSH_RETRIES` more flushes */
  | { why: 'still-unsaved' }

export type PublishOutcome =
  | { kind: 'published'; draftId: string; answer: PublishAnswer }
  /** The local check or the server refused; nothing was published */
  | { kind: 'refused'; problems: PublishProblem[]; local: boolean }
  | { kind: 'upload-failed'; failed: number }
  | ({ kind: 'not-saved' } & NotSaved)
  /** A new draft with nothing saved: there is nothing to publish */
  | { kind: 'nothing' }
  | { kind: 'conflict' }
  | { kind: 'not-found' }
  | { kind: 'signed-out' }
  /** No answer, a timeout or a server error: a retry is safe, it answers the same post */
  | { kind: 'no-answer' }
  /** A publish of this draft is already in progress in this tab */
  | { kind: 'busy' }

/** The session publish acts on: the draft as this tab holds it, and its writers. */
export interface PublishSession {
  readonly draftRef: { readonly current: Draft }
  getSnapshot(): { draftId: string | null; revision: number }
  setContent(body: DraftBody): void
  flush(options?: { timeoutMs?: number }): Promise<SessionFlushResult>
}

export interface PublishDeps {
  session: PublishSession
  /** Takes the session's publish lock; `false` when it is held (`PublishLocks.lock`) */
  lock(): boolean
  unlock(): void
  /** What the composer shows, for a short post; `undefined` when none is mounted */
  composerValue(): DraftBody | undefined
  /** The strict check on the draft as held, before anything is saved or sent */
  localProblems(draft: Draft): PublishProblem[]
  uploads: PublishUploads
  pauseSaving(id: string): Promise<PausedDraft>
  send(input: { draftId: string; revision: number }, signal: AbortSignal): Promise<PublishAnswer>
  /**
   * Resolves once the dropped draft's recovery copy (#73) is removed, bounded: the page must not
   * leave for the post before. Without it, nothing is waited for.
   */
  copyRemoved?(draftId: string): Promise<void>
  /** Told once the post exists, before the outcome is answered (marks the draft, updates lists) */
  published(draftId: string, answer: PublishAnswer): void
}

/** The answer's data, when the call was answered with one. */
function answerData(
  error: unknown,
): { reason?: unknown; problems?: unknown; httpStatus?: unknown } | null {
  if (!(error instanceof TRPCClientError)) return null
  const data: unknown = error.data
  return typeof data === 'object' && data !== null ? data : null
}

/** What a failed `post.publish` comes to. */
function outcomeOfError(error: unknown): PublishOutcome {
  const data = answerData(error)
  if (!data) return { kind: 'no-answer' }
  switch (data.reason) {
    case 'post-not-publishable':
      return {
        kind: 'refused',
        problems: Array.isArray(data.problems) ? (data.problems as PublishProblem[]) : [],
        local: false,
      }
    case 'publish-conflict':
      return { kind: 'conflict' }
    case 'draft-not-found':
      return { kind: 'not-found' }
    default:
      if (data.httpStatus === 401) return { kind: 'signed-out' }
      return { kind: 'no-answer' }
  }
}

/** Every answer of `flush` that is not "saved", by name. */
function notSaved(result: Exclude<SessionFlushResult, { ok: true }>): NotSaved {
  switch (result.reason) {
    case 'stopped':
      return { why: 'stopped', stop: result.stop }
    case 'failed':
    case 'offline':
    case 'timeout':
    case 'paused':
    case 'disposed':
      return { why: result.reason }
    default: {
      const unknown: never = result
      return unknown
    }
  }
}

/**
 * Publishes the session's draft, in this order:
 *
 * 1. The lock: a second press anywhere in the tab answers `busy`, and from now on no saved field
 *    changes from this tab, so nothing typed can fall between the last save and the request.
 * 2. A short post's composer value becomes the body, if it differs.
 * 3. The local check: what it finds is answered at once, with no save and no request.
 * 4. The uploads settle; a failed one stops here.
 * 5. The last save (`flush`). A new draft with nothing saved has nothing to publish.
 * 6. Saving pauses (`pauseSaving`). If the pause still finds something unsaved, saving resumes for
 *    one more flush, at most `PUBLISH_FLUSH_RETRIES` times.
 * 7. `post.publish` at the revision the session holds after the pause.
 *
 * A success drops the draft's sessions and keeps the lock: the page leaves for the post. Every
 * other outcome resumes saving and releases the lock. None depends on a page still being there.
 */
export async function runPublish(deps: PublishDeps): Promise<PublishOutcome> {
  const { session } = deps
  if (!deps.lock()) return { kind: 'busy' }

  let paused: PausedDraft | null = null
  const release = (outcome: PublishOutcome): PublishOutcome => {
    paused?.resume()
    deps.unlock()
    return outcome
  }

  try {
    const before = session.draftRef.current
    if (before.type === 'post') {
      const shown = deps.composerValue()
      if (shown !== undefined && !draftBodiesEqual(shown, before.body)) session.setContent(shown)
    }

    const problems = deps.localProblems(session.draftRef.current)
    if (problems.length > 0) return release({ kind: 'refused', problems, local: true })

    const { failed } = await deps.uploads.settle(session.getSnapshot().draftId)
    if (failed > 0) return release({ kind: 'upload-failed', failed })

    const flushed = await session.flush({ timeoutMs: PUBLISH_FLUSH_TIMEOUT_MS })
    if (!flushed.ok) return release({ kind: 'not-saved', ...notSaved(flushed) })
    const id = flushed.id
    if (id === null) return release({ kind: 'nothing' })

    paused = await deps.pauseSaving(id)
    for (let retry = 0; paused.hasUnsavedChanges(); retry++) {
      if (retry === PUBLISH_FLUSH_RETRIES)
        return release({ kind: 'not-saved', why: 'still-unsaved' })
      paused.resume()
      paused = null
      const again = await session.flush({ timeoutMs: PUBLISH_FLUSH_TIMEOUT_MS })
      if (!again.ok) return release({ kind: 'not-saved', ...notSaved(again) })
      paused = await deps.pauseSaving(id)
    }

    const { revision } = session.getSnapshot()
    let answer: PublishAnswer
    try {
      answer = await deps.send(
        { draftId: id, revision },
        AbortSignal.timeout(PUBLISH_REQUEST_TIMEOUT_MS),
      )
    } catch (error) {
      const outcome = outcomeOfError(error)
      if (outcome.kind === 'not-found') {
        // The draft is gone: nothing of it can be saved again.
        paused.drop()
        paused = null
      }
      return release(outcome)
    }

    paused.drop()
    paused = null
    await deps.copyRemoved?.(id)
    deps.published(id, answer)
    return { kind: 'published', draftId: id, answer }
  } catch (error) {
    release({ kind: 'no-answer' })
    throw error
  }
}
