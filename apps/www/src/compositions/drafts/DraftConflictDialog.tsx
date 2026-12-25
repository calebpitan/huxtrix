'use client'

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { formatExactTime } from '@hux/content'
import { useTRPCClient } from '@hux/trpc/react'

import * as AppDialog from '@/components/dialog/app-dialog'
import { useImagesVersion } from '@/components/images/image-session'
import { Button } from '@/components/ui/button'
import { DialogFooter } from '@/components/ui/dialog'
import {
  useDraftPublishing,
  useDraftStore,
  useTextEditor,
} from '@/compositions/editor/TextEditorProvider'
import {
  type SavedCopy,
  fieldsOfCopy,
  isCopyOpenable,
  keepBothOffer,
} from '@/compositions/editor/conflict-copy'
import { draftBodyNodes } from '@/compositions/editor/draft-body'
import {
  CONFLICT_COPY,
  CONFLICT_FIELD_LABELS,
  STOP_REASON_COPY,
} from '@/compositions/editor/draft-save-copy'
import { type ConflictChoiceResult, savedFieldsOf } from '@/compositions/editor/draft-store'
import { copyFromSaved, listingOf } from '@/compositions/editor/loaded-draft'
import { useCurrentBreakpoint } from '@/hooks/use-breakpoint'
import { useMounted } from '@/hooks/use-mounted'

import { ConflictField } from './ConflictField'
import { DraftBodyDiff } from './DraftBodyDiff'
import { useEditedClock } from './RenderClock'
import { differingFields } from './draft-compare'

export interface DraftConflictDialogProps {
  /** `false` once a choice is done: the dialog closes, still showing the copy */
  open: boolean
  /** The saved copy the last save met */
  copy: SavedCopy
  /** Set when the saved copy changed again while the dialog was open */
  changedAgain: boolean
  /** Called once a choice is decided, with what the line under the header says of it */
  onDone: (done: ConflictDone) => void
  /** Called as the dialog closes, to move focus into the page (it has no trigger) */
  onCloseAutoFocus: (event: Event) => void
}

type Choice = 'keep' | 'use-saved' | 'keep-both'

/** What the polite line says of a choice: only what is true when it is said. */
export interface ConflictDone {
  /** Said as the dialog closes; empty for nothing */
  now: string
  /** Said once this draft's next save is confirmed, in place of `now` */
  afterSave?: string
  /** The draft now shows the saved copy (a new editor), not this device's text */
  replaced?: boolean
}

const TITLE_SELECTOR = '[data-component="conflict-title"]'

function failureText(result: Exclude<ConflictChoiceResult, { ok: true }>): string {
  // A refusal says what the save alert would: its own reason, and only the way out it has.
  if (result.reason === 'stopped') return STOP_REASON_COPY[result.stop].message
  if (result.reason === 'offline') return CONFLICT_COPY.failed.offline
  if (result.reason === 'failed' || result.reason === 'timeout') return CONFLICT_COPY.failed.failed
  if (result.reason === 'publishing') return CONFLICT_COPY.failed.publishing
  return CONFLICT_COPY.failed.other
}

function focusTitle() {
  document.querySelector<HTMLElement>(TITLE_SELECTOR)?.focus()
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item, index) => item === b[index])

const imagesText = (count: number) =>
  count === 0 ? 'No images' : count === 1 ? '1 image' : `${count} images`

/**
 * The conflict dialog (#72): what differs between this device's draft and the saved copy a save
 * met, and the three ways out. It must be answered: Escape, a press outside and a swipe do not close
 * it. Nothing here writes while this tab publishes the draft.
 */
export function DraftConflictDialog({
  open,
  copy,
  changedAgain,
  onDone,
  onCloseAutoFocus,
}: DraftConflictDialogProps) {
  const breakpoint = useCurrentBreakpoint()
  const ready = useMounted()
  const type = ready && breakpoint !== 'base' ? 'float' : 'swipe'
  const { session, draft } = useTextEditor()
  const store = useDraftStore()
  const publishing = useDraftPublishing()
  const { draftId } = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  )
  const client = useTRPCClient()
  // What this device would save for its cover and gallery follows its uploads.
  useImagesVersion(session.images)
  const { timeZone } = useEditedClock()
  const [running, setRunning] = useState<Choice | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const keepId = useId()
  const useSavedId = useId()
  const keepBothId = useId()
  // A failure belongs to the copy it was met with: a newer copy clears it.
  const [failedFor, setFailedFor] = useState<SavedCopy | null>(null)

  const openable = isCopyOpenable(copy)
  const offer = useMemo(() => keepBothOffer(copy), [copy])
  // This device's side is what its next save would write, pictures included: a ready upload as
  // its asset, one on its way not yet. The cover and the gallery are said in words below.
  const deviceFields = savedFieldsOf(draft, session.images)
  const savedFields = useMemo(() => fieldsOfCopy(copy), [copy])
  const fields = differingFields(deviceFields, savedFields).filter(
    (name) => name !== 'coverAssetId' && name !== 'media',
  )
  const deviceBody = useMemo(() => draftBodyNodes(draft.body), [draft.body])
  const coverChanged = deviceFields.coverAssetId !== copy.coverAssetId
  const galleryChanged = !sameList(deviceFields.media, copy.media)

  useEffect(() => {
    if (changedAgain) focusTitle()
  }, [changedAgain, copy])
  const shownFailure = failedFor === copy ? failure : null

  // The copy a choice is running or was decided for. From the deciding press until the dialog is
  // gone (it travels closed, and the sheet stays in the page a while), no button acts again: read
  // from a ref, so a second press before the next render is refused too. A newer copy is a new
  // conflict, and its choices act.
  const takenRef = useRef<SavedCopy | null>(null)
  const [decidedFor, setDecidedFor] = useState<SavedCopy | null>(null)
  const decided = decidedFor === copy
  const take = () => {
    if (takenRef.current === copy) return false
    takenRef.current = copy
    return true
  }

  const run = async (
    choice: Choice,
    act: () => Promise<ConflictChoiceResult>,
    done: ConflictDone,
  ) => {
    if (!take()) return
    setRunning(choice)
    setFailure(null)
    const result = await act()
    if (result.ok) {
      setDecidedFor(copy)
      setRunning(null)
      onDone(done)
      return
    }
    takenRef.current = null
    setRunning(null)
    // A newer saved copy came back: the dialog shows it, and says so.
    if (result.reason === 'stopped' && result.stop === 'conflict') return
    setFailure(failureText(result))
    setFailedFor(copy)
  }

  // Decided at the press: the dialog closes, and this draft's queue saves it as any save, with
  // the save alert's states. Only a newer saved copy opens the dialog again.
  const handleKeepThisVersion = () => {
    if (!take()) return
    setDecidedFor(copy)
    void session.keepThisVersion(copy)
    onDone({ now: '', afterSave: CONFLICT_COPY.done.keep })
  }
  const handleUseSavedCopy = () => {
    const takeSavedCopy = async () => {
      const result = await session.replaceWithCopy(copyFromSaved(copy), copy.updatedAt)
      // The copy came without its images' listing: an image this page never knew is unknown
      // ("can't be shown right now", never "no longer available") until it reads them again.
      if (result.ok && draftId !== null) {
        void session.relistImages(() =>
          client.asset.listForDraft.query({ draftId }).then(listingOf),
        )
      }
      return result
    }
    void run('use-saved', takeSavedCopy, { now: CONFLICT_COPY.done.useSaved, replaced: true })
  }
  // Step 1 (the copy's first save) is sent by this press alone; once it is saved, this version
  // goes on as Keep this version does.
  const handleKeepBoth = () => {
    if (!offer.offered) return
    void run('keep-both', () => store.keepBoth(session, copy, offer.fields), {
      now: CONFLICT_COPY.done.keepBoth,
      afterSave: CONFLICT_COPY.done.keepBothSaved,
    })
  }
  const handleOpenAutoFocus = (event: Event) => {
    event.preventDefault()
    focusTitle()
  }

  // While a choice runs, and once one is decided, the buttons are marked unavailable but keep
  // focus where it is (a disabled button would drop it to the page's body inside the modal).
  const busy = running !== null || decided
  const disabled = publishing
  const keepBothLine = offer.offered
    ? offer.withoutImages
      ? CONFLICT_COPY.keepBoth.withoutImages
      : CONFLICT_COPY.keepBoth.line
    : offer.reason === 'unopenable'
      ? CONFLICT_COPY.keepBoth.unopenable
      : CONFLICT_COPY.keepBoth.noText

  const footer = (
    <DialogFooter className="flex flex-col gap-3 sm:flex-col">
      {publishing ? <p className="text-sm">{CONFLICT_COPY.publishing}</p> : null}
      {shownFailure ? (
        <p role="alert" className="text-destructive text-sm">
          {shownFailure}
        </p>
      ) : null}
      <div className="flex flex-col gap-1">
        <Button
          size="lg"
          disabled={disabled}
          aria-disabled={busy || undefined}
          className="aria-disabled:opacity-50"
          aria-describedby={keepId}
          onClick={handleKeepThisVersion}
        >
          {CONFLICT_COPY.keep.label}
        </Button>
        <p id={keepId} className="text-muted-foreground text-xs">
          {CONFLICT_COPY.keep.line}
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <Button
          size="lg"
          variant="secondary"
          disabled={disabled}
          aria-disabled={busy || undefined}
          className="aria-disabled:opacity-50"
          aria-describedby={useSavedId}
          onClick={handleUseSavedCopy}
        >
          {CONFLICT_COPY.useSaved.label}
        </Button>
        <p id={useSavedId} className="text-muted-foreground text-xs">
          {openable ? CONFLICT_COPY.useSaved.line : CONFLICT_COPY.useSaved.unopenable}
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <Button
          size="lg"
          variant="secondary"
          disabled={disabled || !offer.offered}
          aria-disabled={busy || undefined}
          className="aria-disabled:opacity-50"
          aria-describedby={keepBothId}
          onClick={handleKeepBoth}
        >
          {CONFLICT_COPY.keepBoth.label}
        </Button>
        <p id={keepBothId} className="text-muted-foreground text-xs">
          {keepBothLine}
        </p>
      </div>
    </DialogFooter>
  )

  return (
    <AppDialog.Root
      type={type}
      alert
      open={open}
      title={
        <AppDialog.Title
          type={type}
          data-component="conflict-title"
          tabIndex={-1}
          className="focus:outline-none"
        >
          {CONFLICT_COPY.title}
        </AppDialog.Title>
      }
      description={CONFLICT_COPY.description}
      onOpenAutoFocus={handleOpenAutoFocus}
      onCloseAutoFocus={onCloseAutoFocus}
      Footer={footer}
      FloatContentProps={{ className: 'flex max-h-[90dvh] flex-col sm:max-w-2xl' }}
      SwipeContentProps={{ className: 'rounded-t-4xl' }}
    >
      {/* Scrolls on its own in the float form: reachable by keyboard, and named. */}
      <div
        role="region"
        aria-label={CONFLICT_COPY.compared}
        tabIndex={0}
        className="flex min-h-0 flex-col gap-4 overflow-y-auto"
        data-component="conflict-body"
      >
        {changedAgain ? <p className="text-sm font-medium">{CONFLICT_COPY.changedAgain}</p> : null}
        <p className="text-muted-foreground text-sm">
          {CONFLICT_COPY.savedAt}{' '}
          <time dateTime={copy.updatedAt.toISOString()}>
            {formatExactTime(copy.updatedAt, timeZone)}
          </time>
        </p>
        {fields.length > 0 || coverChanged || galleryChanged ? (
          <dl className="flex flex-col gap-3">
            {fields.map((name) => (
              <ConflictField key={name} name={name} device={deviceFields} saved={savedFields} />
            ))}
            {coverChanged ? (
              <div
                className="flex flex-col gap-1"
                data-component="conflict-field"
                data-field="cover"
              >
                <dt className="text-sm font-medium">{CONFLICT_FIELD_LABELS.coverAssetId}</dt>
                <dd className="text-sm">Cover changed</dd>
              </div>
            ) : null}
            {galleryChanged ? (
              <div
                className="flex flex-col gap-1"
                data-component="conflict-field"
                data-field="media"
              >
                <dt className="text-sm font-medium">{CONFLICT_FIELD_LABELS.media}</dt>
                <dd className="grid grid-cols-[auto_1fr] gap-x-3 text-sm">
                  <span className="text-muted-foreground">{CONFLICT_COPY.device}</span>
                  <span>{imagesText(deviceFields.media.length)}</span>
                  <span className="text-muted-foreground">{CONFLICT_COPY.saved}</span>
                  <span>{imagesText(copy.media.length)}</span>
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        <section className="flex flex-col gap-2" aria-label={CONFLICT_COPY.body}>
          <h3 className="text-sm font-medium">{CONFLICT_COPY.body}</h3>
          {openable ? (
            <DraftBodyDiff saved={copy.body} device={deviceBody} />
          ) : (
            <p className="text-sm">{CONFLICT_COPY.newerEditor}</p>
          )}
        </section>
      </div>
    </AppDialog.Root>
  )
}
