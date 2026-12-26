'use client'

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import type { PublishField, PublishProblem } from '@hux/trpc'
import { useTRPC, useTRPCClient } from '@hux/trpc/react'
import { useQueryClient } from '@tanstack/react-query'

import { wantConflictDialog } from '@/compositions/drafts/conflict-dialog-loader'
import { removeFromDraftList } from '@/compositions/drafts/draft-list'
import { markDraftPublished } from '@/compositions/drafts/published-drafts'
import {
  useActiveSessionRef,
  useDraftPublishing,
  useDraftStore,
  usePublishLocks,
  useTextEditor,
} from '@/compositions/editor/TextEditorProvider'
import type { DraftSession } from '@/compositions/editor/draft-store'
import type { UploadState } from '@/compositions/editor/live-images'
import { listingOf } from '@/compositions/editor/loaded-draft'
import { type ImageField, usePublishUploads } from '@/compositions/editor/publish-uploads'
import { useSpaces } from '@/compositions/editor/use-spaces'
import { Links } from '@/lib/links'

import { ConfirmPostDialog } from '../confirm-post-dialog'
import { localPublishProblems } from './local-check'
import { type ProblemBasis, liveProblems, problemBasis } from './problem-basis'
import { PUBLISH_CONFLICT_LOADED, showLatestAfterPublishConflict } from './publish-conflict'
import { publishNotice } from './publish-notice'
import { type PublishOutcome, runPublish } from './run-publish'

/** Whether saving the session's draft stopped at a newer saved copy: the conflict dialog is up. */
function isConflictStopped(session: DraftSession): boolean {
  const save = session.getSnapshot().save
  return save?.phase === 'stopped' && save.reason === 'conflict'
}

/** What one draft's last publish left for the page to show. */
export interface PublishView {
  problems: PublishProblem[]
  /** What the problems were found in; a reader shows a problem only while its field still holds it */
  basis: ProblemBasis | null
  /**
   * The fields that hold an upload that will not be saved (`PublishUploads.settle`). A field leaves
   * once it shows no upload that is not ready (`followUploads`), and does not come back by itself.
   */
  uploadFailed: readonly ImageField[]
  /** A message that belongs to no field: why nothing was published */
  notice: string | null
  /** The notice says an upload is still on its way: it goes once none is (`followUploads`) */
  uploadsPending: boolean
  /** The notice is about a save that failed: it goes once the draft is saved again */
  clearOnSave: boolean
}

const EMPTY_VIEW: PublishView = {
  problems: [],
  basis: null,
  uploadFailed: [],
  notice: null,
  uploadsPending: false,
  clearOnSave: false,
}

/**
 * The view with the texts about images that still describe the uploads: a failed field while it
 * shows an upload that is not ready, the uploading notice while one is on its way. The same view
 * when nothing went; `state` `null` (no images) changes nothing.
 */
function followUploads(view: PublishView, state: UploadState | null): PublishView {
  if (state === null) return view
  const uploadFailed = view.uploadFailed.filter((field) => state.unready.includes(field))
  const pendingEnded = view.uploadsPending && !state.onTheWay
  if (uploadFailed.length === view.uploadFailed.length && !pendingEnded) return view
  return {
    ...view,
    uploadFailed,
    ...(pendingEnded ? { notice: null, uploadsPending: false } : {}),
  }
}

/** Whether focus is on the page: not on the body, and not in a dialog (the one closing) */
function focusIsOnPage(): boolean {
  const active = document.activeElement
  return (
    active instanceof HTMLElement &&
    active !== document.body &&
    active.closest('[role="dialog"], [role="alertdialog"]') === null
  )
}

/** What the confirmation says; kept from its opening until it has closed. */
interface ConfirmWords {
  title: string
  description: string
  confirmLabel: string
}

/** What the confirmation says, by whether the draft holds a time set in Schedule. */
export const CONFIRM_TEXT = 'Cancel leaves the draft as it is.'
export const CONFIRM_SCHEDULED_TEXT =
  'Scheduling isn’t available yet. This publishes now, not at the time you set. Cancel leaves the draft as it is.'

/** What a page focuses after a refusal when no field with a problem is on it. */
export type PublishFocusTarget = PublishField | 'summary'

interface PublishRequestContextType {
  views: ReadonlyMap<DraftSession, PublishView>
  /** Checks the page's draft, then asks to confirm; a refusal shows beside its fields */
  requestPublish: () => void
  /** Registers how to focus `field` of `session` on this page; returns the unregister */
  registerField: (session: DraftSession, field: PublishFocusTarget, focus: () => void) => () => void
}

const PublishRequestContext = createContext<PublishRequestContextType | null>(null)

function usePublishRequestContext() {
  const context = use(PublishRequestContext)
  if (!context) {
    throw new Error('A publish reader must be used within a <PublishRequestProvider />')
  }
  return context
}

const NO_REGISTRATION = () => () => undefined

/**
 * The scope's draft's last publish view, with only the problems that still hold for the draft as it
 * is now (`liveProblems`): a field changed since the refusal shows none of its own, a type changed
 * shows none at all. A field rendered outside the create layout (a story, a test of the field
 * alone) has no publish, and shows no problem.
 */
export function usePublishView(): PublishView {
  const context = use(PublishRequestContext)
  const { session, draft } = useTextEditor()
  const view = context?.views.get(session) ?? EMPTY_VIEW
  if (view.problems.length === 0) return view
  const problems = liveProblems(view.problems, view.basis, draft)
  return problems.length === view.problems.length ? view : { ...view, problems }
}

/** For a reader inside a `DraftScope`: its draft's publish state, and the request. */
export function usePublishRequest() {
  const context = usePublishRequestContext()
  const publishing = useDraftPublishing()
  const view = usePublishView()
  return {
    attempted: view.problems.length > 0,
    problems: view.problems,
    uploadFailed: view.uploadFailed,
    notice: view.notice,
    publishing,
    requestPublish: context.requestPublish,
  }
}

/**
 * Lets a refusal focus this page's control for `targets` (a field, or the summary of the fields
 * the page has no control for). `null` registers nothing.
 */
export function usePublishFocus(
  targets: PublishFocusTarget | readonly PublishFocusTarget[],
  focus: (() => void) | null,
) {
  const registerField = use(PublishRequestContext)?.registerField ?? NO_REGISTRATION
  const { session } = useTextEditor()
  const focusRef = useRef(focus)
  useLayoutEffect(() => {
    focusRef.current = focus
  })
  const focusable = focus !== null
  const key = typeof targets === 'string' ? targets : targets.join(' ')

  useEffect(() => {
    if (!focusable) return
    const unregister = key
      .split(' ')
      .filter((target) => target !== '')
      .map((target) =>
        registerField(session, target as PublishFocusTarget, () => focusRef.current?.()),
      )
    return () => {
      for (const done of unregister) done()
    }
  }, [focusable, key, registerField, session])
}

/** The ids that tie a field to its problem text. */
export function publishProblemId(field: PublishField) {
  return `publish-problem-${field}`
}

/**
 * A field's share of the publish state: its problems, the attributes that tie it to their text,
 * and the registration that lets a refusal focus it.
 */
export function usePublishField(field: PublishFocusTarget, focus: (() => void) | null) {
  const view = usePublishView()
  const problems = view.problems.filter((problem) => problem.field === field)
  const uploadFailed = view.uploadFailed.some((failed) => failed === field)
  usePublishFocus(field, focus)

  const invalid = problems.length > 0 || uploadFailed
  return {
    problems,
    uploadFailed,
    invalid,
    describedBy: invalid && field !== 'summary' ? publishProblemId(field) : undefined,
  }
}

interface PublishRequestProviderProps {
  children: React.ReactNode
}

/**
 * The create layout's publish: one for every surface (the page, the phone bar, the column
 * header), so two presses anywhere in the tab are one publish. It holds each draft's last refusal,
 * the confirm dialog, and the live region; the lock itself is the store's (`PublishLocks`).
 */
export function PublishRequestProvider({ children }: PublishRequestProviderProps) {
  const activeRef = useActiveSessionRef()
  const store = useDraftStore()
  const locks = usePublishLocks()
  const uploads = usePublishUploads()
  const client = useTRPCClient()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  // Also warms the space list for every route under /create.
  const { spaces, state } = useSpaces()
  const [views, setViews] = useState<ReadonlyMap<DraftSession, PublishView>>(() => new Map())
  const [confirm, setConfirm] = useState<DraftSession | null>(null)
  // Set when it opens, never cleared: the closing dialog keeps the words it opened with.
  const [confirmWords, setConfirmWords] = useState<ConfirmWords>({
    title: 'Post this?',
    description: CONFIRM_TEXT,
    confirmLabel: 'Post',
  })
  const [announcement, setAnnouncement] = useState('')
  const [focusRequest, setFocusRequest] = useState<{ session: DraftSession } | null>(null)
  /** The focus request already served: a request moves focus once */
  const servedFocusRef = useRef<{ session: DraftSession } | null>(null)
  /**
   * The confirmation's close under way, made as it begins and used up when it ends; `refocus` is the
   * focus an outcome asked for during it. A sheet holds focus while it travels out, so that focus
   * may not have landed: the close's end asks for it again.
   */
  const confirmCloseRef = useRef<{ refocus: (() => void) | null } | null>(null)
  // Weak: a session the store dropped leaves with its registrations.
  const fieldsRef = useRef(new WeakMap<DraftSession, Map<PublishFocusTarget, Set<() => void>>>())

  // A dropped draft (published, deleted, gone) leaves its view; a draft saved again leaves a
  // notice that said its changes could not be saved.
  useEffect(() => {
    const forget = (keep: (session: DraftSession, view: PublishView) => boolean) => {
      setViews((current) => {
        const next = new Map([...current].filter(([session, view]) => keep(session, view)))
        return next.size === current.size ? current : next
      })
    }
    const offDrop = store.onDrop((id) => {
      forget((session) => session.getSnapshot().draftId !== id)
    })
    const offSaved = store.subscribeSaved((event) => {
      forget((session, view) => !(view.clearOnSave && session.getSnapshot().draftId === event.id))
    })
    return () => {
      offDrop()
      offSaved()
    }
  }, [store])

  // The texts about images follow the uploads of their draft: each change of the draft or of its
  // images is read, and what no longer holds goes, with nothing said. The next press checks again.
  useEffect(() => {
    const following = [...views]
      .filter(([, view]) => view.uploadFailed.length > 0 || view.uploadsPending)
      .map(([session]) => session)
    const offs = following.flatMap((session) => {
      const follow = () => {
        setViews((current) => {
          const view = current.get(session)
          if (!view) return current
          const next = followUploads(view, session.uploadState())
          if (next === view) return current
          // A view emptied here holds what a missing one reads as (`EMPTY_VIEW`); it goes with
          // its draft (`onDrop`).
          return new Map(current).set(session, next)
        })
      }
      follow()
      return [session.subscribe(follow), session.images?.subscribe(follow) ?? (() => undefined)]
    })
    return () => {
      for (const off of offs) off()
    }
  }, [views])

  const setView = useCallback((session: DraftSession, view: PublishView) => {
    setViews((current) => new Map(current).set(session, view))
  }, [])

  const registerField = useCallback(
    (session: DraftSession, field: PublishFocusTarget, focus: () => void) => {
      const byField =
        fieldsRef.current.get(session) ?? new Map<PublishFocusTarget, Set<() => void>>()
      fieldsRef.current.set(session, byField)
      const set = byField.get(field) ?? new Set<() => void>()
      byField.set(field, set)
      set.add(focus)
      return () => {
        set.delete(focus)
      }
    },
    [],
  )

  // After an outcome that leaves something to read: the first field with a problem that this page
  // shows takes focus, or the summary (a notice, or a field the page has no control for). Once per
  // outcome: each outcome makes a new request, served once, so a later change of the views (the
  // texts following the uploads, a view forgotten, another draft's) never moves focus.
  useEffect(() => {
    if (!focusRequest || servedFocusRef.current === focusRequest) return
    servedFocusRef.current = focusRequest
    const { session } = focusRequest
    const view = views.get(session) ?? EMPTY_VIEW
    const byField = fieldsRef.current.get(session)
    const targets: PublishFocusTarget[] = [
      ...view.problems.map((problem) => problem.field),
      ...view.uploadFailed,
      'summary',
    ]
    for (const target of targets) {
      const [focus] = byField?.get(target) ?? []
      if (focus) {
        focus()
        if (confirmCloseRef.current) confirmCloseRef.current.refocus = focus
        return
      }
    }
  }, [focusRequest, views])

  const show = useCallback(
    (session: DraftSession, outcome: PublishOutcome, notice?: string) => {
      const announced = notice ?? publishNotice(outcome, session.draftRef.current.type) ?? ''
      setAnnouncement(announced)
      if (outcome.kind === 'published') {
        // The draft is gone: so is its view.
        setViews((current) => {
          const next = new Map(current)
          next.delete(session)
          return next
        })
        return
      }
      if (outcome.kind === 'refused') {
        setView(session, {
          ...EMPTY_VIEW,
          problems: outcome.problems,
          basis: problemBasis(session.draftRef.current),
        })
      } else if (outcome.kind === 'upload-failed') {
        // Every field named; when none is, the field a draft of this type shows its images in.
        const fallback: ImageField = session.draftRef.current.type === 'post' ? 'media' : 'cover'
        const fields = outcome.fields.length > 0 ? outcome.fields : [fallback]
        setView(session, { ...EMPTY_VIEW, uploadFailed: fields })
      } else {
        setView(session, {
          ...EMPTY_VIEW,
          notice: announced,
          uploadsPending: outcome.kind === 'uploads-pending',
          clearOnSave: outcome.kind === 'not-saved',
        })
      }
      setFocusRequest({ session })
    },
    [setView],
  )

  const publish = useCallback(
    (session: DraftSession) => {
      setAnnouncement('Publishing…')
      void runPublish({
        session,
        lock: () => locks.lock(session),
        unlock: () => locks.unlock(session),
        localProblems: (draft) =>
          localPublishProblems(draft, { spaces, spacesState: state, images: session.images }),
        uploads,
        pauseSaving: (id) => store.pauseSaving(id),
        copyRemoved: (id) => store.whenCopyRemoved(id),
        send: (input, signal) => client.post.publish.mutate(input, { signal }),
        published: (id, answer) => {
          markDraftPublished(id, Links.post({ username: answer.username, ...answer.post }))
          removeFromDraftList(queryClient, trpc, id)
        },
      }).then(
        (outcome) => {
          if (outcome.kind === 'busy') return
          if (outcome.kind !== 'conflict') {
            show(session, outcome)
            return
          }
          // After the lock is released (runPublish releases it before it answers): the saved copy
          // replaces the session in place, which the lock would refuse.
          void showLatestAfterPublishConflict(
            session,
            (id) => client.draft.get.query({ id }),
            (id) => client.asset.listForDraft.query({ draftId: id }).then(listingOf),
          ).then((shown) => {
            show(session, outcome, shown ? PUBLISH_CONFLICT_LOADED : undefined)
          })
        },
        (error: unknown) => {
          // A defect, not an answer: reported as an uncaught error would be, without the draft.
          reportError(error)
          show(session, { kind: 'no-answer' })
        },
      )
    },
    [client, locks, queryClient, show, spaces, state, store, trpc, uploads],
  )

  // One modal at a time: a conflict met while the confirmation is open closes it, and the conflict
  // dialog (#72) is the only one up.
  useEffect(() => {
    if (!confirm) return
    return confirm.subscribe(() => {
      if (!isConflictStopped(confirm)) return
      // A close as any other: it begins its own record, so nothing of an earlier one is used.
      confirmCloseRef.current = { refocus: null }
      setConfirm(null)
    })
  }, [confirm])

  const requestPublish = useCallback(() => {
    const session = activeRef.current
    if (!session || locks.isLocked(session)) return
    // Saving stopped at a newer saved copy: the conflict is answered first. Never silent: the
    // dialog is asked for again (its code may have failed to load), and the notice says why.
    if (isConflictStopped(session)) {
      wantConflictDialog()
      show(session, { kind: 'not-saved', why: 'stopped', stop: 'conflict' })
      return
    }
    const problems = localPublishProblems(session.draftRef.current, {
      spaces,
      spacesState: state,
      images: session.images,
    })
    if (problems.length > 0) {
      show(session, { kind: 'refused', problems, local: true })
      return
    }
    setView(session, EMPTY_VIEW)
    const draft = session.draftRef.current
    const article = draft.type === 'article'
    setConfirmWords({
      title: article ? 'Publish this?' : 'Post this?',
      description: draft.scheduledAt ? CONFIRM_SCHEDULED_TEXT : CONFIRM_TEXT,
      confirmLabel: article ? 'Publish' : 'Post',
    })
    // A new confirmation: nothing of an earlier close is left over.
    confirmCloseRef.current = null
    setConfirm(session)
  }, [activeRef, locks, setView, show, spaces, state])

  const handleConfirmOpenChange = (open: boolean) => {
    if (open) return
    confirmCloseRef.current = { refocus: null }
    setConfirm(null)
  }

  // The close has ended, and an outcome asked for focus during it: focus stays on the page. Where
  // the dialog held focus (a sheet travelling out), the outcome's focus is asked for again; the
  // default return is prevented only when focus is then on the page, else the close gives it back.
  const handleConfirmCloseAutoFocus = (event: Event) => {
    const close = confirmCloseRef.current
    confirmCloseRef.current = null
    if (!close?.refocus) return
    if (!focusIsOnPage()) close.refocus()
    if (focusIsOnPage()) event.preventDefault()
  }

  const handleConfirm = () => {
    const session = confirm
    confirmCloseRef.current = { refocus: null }
    setConfirm(null)
    if (session) publish(session)
  }

  const value = useMemo(
    () => ({ views, requestPublish, registerField }),
    [registerField, requestPublish, views],
  )

  return (
    <PublishRequestContext value={value}>
      {children}
      <ConfirmPostDialog
        open={confirm !== null}
        onOpenChange={handleConfirmOpenChange}
        onConfirm={handleConfirm}
        onCloseAutoFocus={handleConfirmCloseAutoFocus}
        {...confirmWords}
      />
      <div role="status" className="sr-only" data-component="publish-announcer">
        {announcement}
      </div>
    </PublishRequestContext>
  )
}
