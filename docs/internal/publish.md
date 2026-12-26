# Publish

## Purpose

An article draft opens a page that sets space, cover, tags, visibility, rewards, and an optional
time, then confirms and publishes. A short post does not stay on this page: it is published from its
composer on `/create`.

Both publish through `post.publish` (#78), which checks a draft against every publish rule and, in
one transaction, writes it as a post and deletes the draft. The app's side, from the press to the
post's page, is under "Publishing from the app".

## Implementation

[`publish/page.tsx`](../../apps/www/src/app/create/publish/page.tsx) renders
[`PublishStep`](../../apps/www/src/app/create/publish/step.tsx) inside the create layout, so the
draft, `@appbar`, and `@sidebar` are the ones from `/create`. The step is a `max-w-4xl` column.
Below `xl` that column scrolls. At `xl` the window scrolls.

A post draft calls `router.replace('/create')` in a layout effect and renders nothing, so the form
does not paint.

[`PublishHeader`](../../apps/www/src/app/create/publish/header.tsx) is `hidden` below `lg`, the same
breakpoint as the create header. Back to editing routes to the draft's address
(`useDraftPaths().edit`). Draft saved is the session's save status, as in the editor's header: a
green dot and those words, with no word count, only while the server holds everything on the page
(see [Drafts](drafts.md), "Autosave").
[`SaveDraftButton`](../../apps/www/src/app/create/save-draft-button.tsx) is the same control as on
`/create`. Publish calls `requestPublish()`; it is disabled, `aria-busy` and says “Publishing…”
while this tab publishes the draft.

[`@appbar/page.tsx`](../../apps/www/src/app/create/@appbar/page.tsx) is the phone bar, via
[`@appbar/default.tsx`](../../apps/www/src/app/create/@appbar/default.tsx). On `/create/publish` the
left control is Back, which routes to `/create`, and the right control is Publish. Save draft and
the saved marker stay on the wide header.

[`PublishRequestProvider`](../../apps/www/src/app/create/publish/request.tsx) sits on the create
layout, inside `TextEditorProvider`, because the page and the phone bar are siblings. It is the one
publish for every surface; see "Publishing from the app" below. It also loads `space.list` for the
local check. Errors come from the last press, not from a check of the live draft: one goes when its
field changes, and none is added before the next press (see "Problems on the page"). The title and
the body have no control on this page, so their problems sit in the summary under the header.

The form, top to bottom:

- [`PublishSpaceField.tsx`](../../apps/www/src/app/create/publish/PublishSpaceField.tsx) is a
  `radiogroup` of the spaces from
  [`useSpaces()`](../../apps/www/src/compositions/editor/use-spaces.ts) (`space.list`). While they
  load, the group is `aria-busy` with three skeleton pills and a visually hidden “Loading spaces…”.
  An empty list says “No spaces yet.”. A failed list replaces the group with “Couldn't load spaces.”
  and Try again. The space message shows only when no space is chosen, never while the list is still
  loading. A refusal of the space (`space-missing`, `space-not-found`) shows under the group, which
  is `aria-invalid` and described by it. Each option is a `Button` at `font-semibold`. The selected
  one is `variant="default"` with a check. The others are `variant="outline"`. Arrow keys move the
  selection. The pills are names only. The heading is `text-base`. The helper says the article
  appears in this space’s feed.
- [`cover-field.tsx`](../../apps/www/src/app/create/publish/cover-field.tsx) is a drop zone and a
  browse button over [`useCover`](../../apps/www/src/compositions/editor/use-cover.ts), the same
  cover as the editor's chip. A chosen or dropped image uploads (see
  [Image uploads](uploads.md#the-editors-uploads)); the box shows its preview with
  [`ImageStatus`](../../apps/www/src/components/images/ImageStatus.tsx) over it: the progress bar,
  "Processing…", or why it failed with Retry. Replace keeps the cover a save writes until the new
  one is ready, and Remove on a replacement that never finished brings the earlier cover back.
  Remove moves focus to Browse files, Retry to Remove. A drop of several images uses the first and
  says "A post has one cover. N other images weren't used." The field's live region says that and
  the cover's failures once. A draft whose body could not be opened shows no Browse files and
  ignores a drop.
- [`tags-field.tsx`](../../apps/www/src/app/create/publish/tags-field.tsx) is a combobox. Chips sit
  in the field, and each has a remove button. Every tag goes through `normalizeTag` from
  `@hux/content`, so a chip holds the normalized value. Typing asks `tag.suggest` through
  [`use-suggested-tags.ts`](../../apps/www/src/app/create/publish/use-suggested-tags.ts) (debounced
  150 ms) and lists the catalog tags that start with the normalized text, then tags created this
  session that match. A normalized text that is none of those is offered as Create. A failed request
  adds a “Suggestions unavailable” status beside the list (outside the listbox), and Create still
  works. Space commits the current text. Enter chooses the highlighted row: the field controls
  cmdk's `value` so that whenever the rows change, including when suggestions arrive after the text,
  the first row is highlighted, unless the author moved the highlight with the arrow keys or the
  pointer since their last keystroke. A duplicate is ignored. The input takes at most
  `TAG_MAX_LENGTH` (40) characters. A sixth tag (`TAG_LIMIT`) is refused and the field says you can
  add up to 5. The counter reads `n of 5`.
- [`visibility-field.tsx`](../../apps/www/src/app/create/publish/visibility-field.tsx) is an inset
  `rounded-full` track with radio semantics. In dark mode the fill is `foreground/20`, lighter than
  the Post | Article track. Everyone and Space members write `everyone` and `space`.
- [`rewards-field.tsx`](../../apps/www/src/app/create/publish/rewards-field.tsx) binds the shadcn
  Switch to `rewardsEnabled`. The draft already defaults that on.
- [`schedule-field.tsx`](../../apps/www/src/app/create/publish/schedule-field.tsx) opens a popover
  with the existing Calendar and a time input. A date and a time together become an ISO string on
  `scheduledAt`. Clear sets it back to null. With a value, the row shows that local date and time.
  Nothing is sent to a scheduler.

[`option-row.tsx`](../../apps/www/src/app/create/publish/option-row.tsx) is the shared icon, title,
and description row for visibility, rewards, and schedule.

[`@sidebar/publish/page.tsx`](../../apps/www/src/app/create/@sidebar/publish/page.tsx) renders
[`PublishAside`](../../apps/www/src/app/create/publish/aside.tsx).
[`@sidebar/default.tsx`](../../apps/www/src/app/create/@sidebar/default.tsx) and the `/create`
sidebar are unchanged. The aside slot stays hidden below `xl`.

The aside stacks [`FeedPreviewCard`](../../apps/www/src/compositions/card/FeedPreview.tsx) and
[`PublishChecklist`](../../apps/www/src/app/create/publish/checklist.tsx). The heading row is “In
the feed” and
[`PublishPreviewButton`](../../apps/www/src/app/create/publish/PublishPreviewButton.tsx), an outline
pill. Preview turns the draft to preview mode if it is not already, then routes to `/create`, so the
article column is the read-only view. The card uses the signed-in author, `draftExcerpt`,
`previewSpaceLabel`, and the cover's address while it can be drawn (`useDrawableSrcs`).
[`PublishFeedNote`](../../apps/www/src/app/create/publish/feed-note.tsx) sits under the card when
the subtitle is empty or `cover` is null, and hides when both are set. The same checklist renders
under the form with `xl:hidden`. The card and the note stay in the aside.

The checklist is a status list. A done row is a filled green disc with a check. An open row is a
dashed circle. A row is done only when its value is present. Title and subtitle are both non-empty.
Space names the chosen space (`useChosenSpace()`). Tags show the count once there is at least one.
Cover is done only when `cover` is set, uploading or not, and an empty cover is not an error.

### The server: `post.publish` (#78)

`post.publish({ draftId, revision })` is a protected mutation
([`routers/post/publish.ts`](../../packages/trpc/src/server/routers/post/publish.ts)) over
[`publishPostUseCase`](../../packages/trpc/src/usecases/post/publish.ts). The input is strict: an
`ID` and an integer revision of at least 1. The app calls it from `runPublish` (see "Publishing from
the app").

It runs in the mutation's one transaction, so it is all of it or none:

1. `DraftRepository.lockForPublish(draftId, authorId, revision)`, `SELECT ... FOR UPDATE`. With no
   row: the author's draft at another revision is `CONFLICT publish-conflict`; a post the author
   published from that draft id (`PostRepository.findByDraftId`) is the answer; anything else is
   `NOT_FOUND draft-not-found`. A retry, a second press and the loser of a race all take this path
   and answer the same post. A post found but soft-deleted is `draft-not-found`.
2. Every problem, collected in one pass (below). Image statuses come from
   `AssetRepository.statusesForDraft(ids, ownerId, draftId)`, which locks the owner's rows of that
   draft, on no post, `FOR SHARE` in id order.
3. The values: an article's title and subtitle trimmed (`String.prototype.trim`, which covers
   Unicode whitespace); the body exactly as the draft holds it; `body_text` from
   `publishedBodyText`; `excerptOf`; `publishedWordCount`; for an article, `articleSlug(title)`. A
   short post stores no title, subtitle, cover or tags. With no space it is stored as `everyone`
   whatever the draft said; in a space it keeps the draft's visibility.
4. `PostRepository.createUnlessSlugTaken`: a new ULID, the draft's id in `draft_id`. On a taken slug
   (`on conflict (author_id, slug) where slug IS NOT NULL do nothing`) one new suffix is drawn; a
   second loss (odds 2^-80) is a defect.
5. `TagRepository.ensure(slugs)`: the missing tags inserted in UTF-8 byte order, a soft-deleted tag
   reused as it is; then `PostTagRepository.replaceForPost` in the author's order.
6. `AssetRepository.attachToPost`: the marked ids must equal the asked ones; they were locked in
   step 2, so a difference is a defect.
7. `DraftRepository.deleteOwned`. The foreign key sets `draft_id` to null on the draft's other
   assets, which the image cleanup then removes.

It answers `{ status: 'published', post: { id, type, slug }, username }`. The username is read in
the same transaction, so the address the app routes to is the current one. A short post's slug is
`null`.

**Locks, in order:** the draft row; the images (`FOR SHARE`); the post insert; the tags, made in
byte order; the image update; the draft delete. Two authors making the same new tags in the opposite
order wait on the first, not on each other (`tag.race.test.ts`, `publish.race.test.ts`). A save that
arrives during publish waits on the draft row and then answers `draft-published`; a first save on
the id waits on the deleted row and creates nothing (the retired id).

**Refusals.** A problem is `{ field, reason, block? }`, all from closed lists in
[`errors/reasons.ts`](../../packages/trpc/src/server/errors/reasons.ts): `PUBLISH_FIELDS`,
`PUBLISH_PROBLEMS` and `PUBLISH_BLOCKS` (equal to `UNSUPPORTED_BLOCKS` in `@hux/content`, a test
keeps them so). Every problem is one `PostNotPublishableError`,
`UNPROCESSABLE_CONTENT post-not-publishable` (422). The error formatter adds `data.problems` through
`publishProblemsOf`, which reads only that error, drops anything not on the lists, keeps each
`field reason block` once in the order found, and stops at 50 (`PUBLISH_PROBLEM_LIMIT`). Every other
answer has `problems: null`. The body check returns node paths; the answer sends codes only.

| Field              | Reason                                 | When                                                                                                                                  |
| ------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| author             | `author-no-username`                   | The author has no username yet                                                                                                        |
| title              | `title-missing`                        | An article's title is blank (`isBlank`)                                                                                               |
| space              | `space-missing`                        | An article with no space                                                                                                              |
| space              | `space-not-found`                      | The space is unknown or soft-deleted                                                                                                  |
| tags               | `tags-too-many`                        | More than 5 once normalized and without repeats                                                                                       |
| cover, media, body | `image-not-usable`                     | Another author's, missing, refused, on a post, of another draft, or an `img` with no asset                                            |
| cover, media, body | `image-uploading`                      | The author's own image of this draft, still `pending`                                                                                 |
| media              | `media-too-many`                       | A short post with more than 10 gallery images                                                                                         |
| media              | `article-has-gallery`                  | An article still holding gallery images                                                                                               |
| body               | `body-too-many-images`                 | More than 200 images in all (`POST_IMAGE_LIMIT`, the reader's read limit)                                                             |
| body               | `body-empty`                           | No text that is not blank, and no image; only when nothing else is wrong with the body                                                |
| body               | `body-unreadable`                      | Unknown format, or a body the editor cannot open                                                                                      |
| body               | `body-unsupported-block`, with `block` | A node the reader cannot draw: `toggle`, `callout`, `toc`, `columns`, `date`, `list`, `table`, `embed`, `heading` (h4 to h6), `other` |
| body               | `body-has-suggestions`                 | The body holds suggestion marks or nodes                                                                                              |
| body               | `body-link-invalid`                    | A link that is not http, https or mailto, has credentials, is over 2,048 characters, or has blank text                                |
| body               | `body-too-deep`                        | Nesting past `PUBLISH_MAX_DEPTH` (30)                                                                                                 |
| body               | `body-too-long`                        | More than 5,000 nodes                                                                                                                 |
| body               | `body-equation-too-long`               | One equation over 4,000 characters                                                                                                    |
| body               | `body-too-many-equations`              | More than 200 equations, or 10,000 characters of them                                                                                 |
| body               | `post-too-long`                        | A short post over 280 graphemes                                                                                                       |
| body               | `post-body-not-short`                  | A short post whose body is not the composer's one paragraph                                                                           |

The order is that of `PUBLISH_FIELDS`: author, title, space, tags, the cover's image, the gallery
(its count, then its images), the body (its nodes' problems, then its images', then the image
budget). An indent-style list is refused as `list` before any indent is read, so no list indent is
checked.

**Blank** is one function, `isBlank` in `@hux/content`: whitespace, every
`\p{Default_Ignorable_Code_Point}` (zero-width spaces and joiners, the soft hyphen, the Hangul
fillers, variation selectors) and U+2800, the Braille blank. It decides `title-missing`,
`body-empty` and a link's blank text. An emoji made with a joiner and a variation selector is not
blank.

**The log.** One `info` line, `post publish`, with `draftId`, `postId` when there is one, `outcome`
(`published`, `repeated`, `refused`, `conflict`, `not-found`), `problems` as counts by reason for a
refusal, and `durationMs`. Never a title, a tag, a body or an input value. The line is written when
the use case ends, inside the mutation's transaction and before it commits: a commit that then fails
leaves a `published` line for a post that was not written, and the call answers 500.

**Tests**, on the Postgres container ([Testing](testing.md)):

- `publish.test.ts` (rollback mode): every rule above, the stored values, retries and conflicts.
- `publish.race.test.ts` (commit mode): two publishes of one draft, the opposite-order tag race, and
  the retired id.
- `publish.atomic.test.ts` (rollback mode): a failure at each write leaves no post, no new tag, and
  the draft and its images as they were; and the image cleanup after publish.
- `publish.logging.test.ts`: a marker in the title, a tag and the body is in no log line or answer,
  over the caller and over HTTP.
- `errors/problems.test.ts`: the lists, the validator, repeats, the cap and the client type.
- `@hux/content`: `body/publishable.test.ts`, its property test, `slug.test.ts` and
  `excerpt.test.ts`; the editor walk in
  `apps/www/src/compositions/editor/editor-publish-walk.test.tsx` runs every item the editor offers
  through the check.

**Test triggers.** The all-or-nothing tests make a raising trigger inside the test's own
transaction, which is rolled back when the test ends, whatever its outcome: no other test sees it.
The retired-id test runs in commit mode, so its `AFTER DELETE ON drafts` trigger fires only
`WHEN (OLD.id = '<that draft>')`, holds an advisory lock key no other test uses, and is dropped in
`onTestFinished`.

### Publishing from the app (#78)

One publish serves every surface: the page's Post (`create-primary-button.tsx`), the phone bar
(`CreatorAppBar`), the column header (`PublishHeader`) and the phone bar's Publish on this route.
Each calls `requestPublish()` from
[`PublishRequestProvider`](../../apps/www/src/app/create/publish/request.tsx), which sits on the
create layout. There is one confirm dialog, “Publish this?” for an article and “Post this?” for a
short post. Its words are set when it opens and kept until it has closed, so its closing animation
never shows the other type's words. Confirming runs
[`runPublish`](../../apps/www/src/app/create/publish/run-publish.ts), a plain function with its
dependencies passed in, in this order:

1. **The lock.** [`PublishLocks`](../../apps/www/src/compositions/editor/publish-lock.ts) lives on
   the `TextEditorProvider` value, keyed by session. `lock()` answers `false` when the session is
   already held, and the run answers `busy`: two presses on two surfaces send one request. While the
   session is locked, `DraftScope` drops every `updateDraft` and `setContent` from any scope (title,
   subtitle, body, composer, gallery, cover, space, tags, visibility), and `useDraftReadOnly()` is
   true, so the article editor, the title editors and the composer are read-only and the publish
   step's `<fieldset>` is disabled. Nothing typed can fall between the last save and the request.
   `useDraftPublishing()` is the lock alone; the buttons read it for “Publishing…”, `disabled` and
   `aria-busy`.
2. **The local check.**
   [`localPublishProblems`](../../apps/www/src/app/create/publish/local-check.ts) runs the server's
   rules from `@hux/content` on the draft as this tab holds it: `isBlank` for the title, the space
   (missing for an article; not found only once the space list has loaded), tags after
   `normalizeTag` against `TAG_LIMIT`, a gallery on an article (`article-has-gallery`),
   `MEDIA_LIMIT`, `checkPublishableBody` over the body as `toSavedBody` makes it (images still only
   in this browser left out, as the save leaves them out) and `POST_IMAGE_LIMIT`. `requestPublish()`
   runs it before the dialog opens, and the run runs it again under the lock, on the draft as it is
   at the confirm. Nothing in publish writes the body: it publishes the body as written, or refuses
   it. A short post whose body is more than the composer's one paragraph (an article switched to
   Post) is refused as `post-body-not-short`, beside the composer, with the body unchanged. A
   problem is shown at once: no save, no request. The server still decides the author, the space's
   existence when the list is not loaded, membership, the assets and the revision.
3. **The uploads.**
   [`PublishUploads.settle(draftId, signal)`](../../apps/www/src/compositions/editor/publish-uploads.ts)
   is where the uploads join publish; `TextEditorProvider` gives it from `DraftStore.settleImages`
   (see [Image uploads](uploads.md)). It answers `SettledImages`,
   `{ failed: number; fields: ImageField[] }`: how many uploads the draft shows will not be saved,
   and where (`cover`, `media` for a post's gallery, `body`), without repeats. It rejects with a
   `DOMException` named `AbortError` when the signal aborts, which ends the wait, never the uploads.
   Outside the provider the default, `NO_UPLOADS`, answers `{ failed: 0, fields: [] }` at once. The
   run bounds the wait at `PUBLISH_UPLOADS_TIMEOUT_MS` (30 s, the save request's timeout: an upload
   still going after that is a large file on a slow link, and the author is better told with the
   draft unlocked), racing the answer against its own signal, so a value that ignores the signal
   cannot hold a publish. On the bound the outcome is `uploads-pending`, “An image is still
   uploading. Wait for it to finish, then publish.” A `failed` above 0 stops the run
   (`upload-failed`) with “An image didn’t upload. Remove it or try again.” on every field in
   `fields`; with none named, on the gallery of a post or the cover of an article. A failed field
   this page does not show is listed in the summary by `uploadFailedText`: for the body, “An image
   in the article didn’t upload. Go back to editing to see why.” (a refused file has no Retry, so it
   offers none), and the announcement of an article whose only failures are in the body says the
   same. The server's `image-uploading` and `image-not-usable` stay the backstop.
4. **The last save.** `session.flush({ timeoutMs: PUBLISH_FLUSH_TIMEOUT_MS })`, 30 s, the save
   request's own timeout (`REQUEST_TIMEOUT_MS`). Every answer that is not `ok` has its own outcome
   (`not-saved` with `why`): `stopped` with each `StopReason`, `failed`, `offline`, `timeout`,
   `paused` and `disposed`, through an exhaustive switch. `ok` with `id: null` is a new draft with
   nothing saved: “There’s nothing to publish yet.” The run never calls `ensureStored`.
5. **The pause.** `store.pauseSaving(id)`, which waits for a save in flight (at most
   `REQUEST_TIMEOUT_MS`). If `paused.hasUnsavedChanges()` is still true, saving resumes for one more
   flush and pauses again, at most `PUBLISH_FLUSH_RETRIES` (2) times; after that the outcome is
   `still-unsaved`, “Your latest changes couldn’t be saved, so nothing was published.”
6. **The request.** `post.publish({ draftId, revision })` at the revision of `session.getSnapshot()`
   read after the pause, with a signal that aborts at `PUBLISH_REQUEST_TIMEOUT_MS` (30 s). The wait
   is raced against that signal too, so a request with no answer ends as `no-answer` at the timeout.
   Both bounds are timers of the page (`setTimeout`), which a test's fake timers run.

Before the request, the run answers on its own: `busy`, `refused` (local), `upload-failed`,
`uploads-pending`, `not-saved` and `nothing`. Each releases the lock; none paused saving except
`not-saved` after the pause, which resumes it.

What the server answers:

| Answer                                 | Outcome      | Saving     | The lock |
| -------------------------------------- | ------------ | ---------- | -------- |
| `published`                            | `published`  | `drop()`   | kept     |
| `post-not-publishable` with `problems` | `refused`    | `resume()` | released |
| `publish-conflict`                     | `conflict`   | `resume()` | released |
| `draft-not-found`                      | `not-found`  | `drop()`   | released |
| `UNAUTHORIZED`                         | `signed-out` | `resume()` | released |
| no answer, a timeout, any other error  | `no-answer`  | `resume()` | released |

No answer is safe to retry: the server answers the same post for a draft it already published (“Try
again: it won’t publish twice.”). A save that meets `draft-published` (another tab published the
draft) is the save alert's, with Open the post; the run names it `not-saved` `stopped`. A save that
meets a newer saved copy is the conflict dialog's (#72): the run answers `not-saved` `stopped`
`conflict` with the lock already released, so the dialog's choices (which refuse under the lock)
work at once, and the notice says only "Nothing was published. Choose which version to keep, then
publish." A Publish or Post pressed while saving is already stopped at a conflict does not publish
and is not silent: it asks for the conflict dialog again (`wantConflictDialog()`, as its Try again
does when its code failed to load) and shows that same notice. A `conflict` outcome
(`publish-conflict`) loads the saved copy in place from `request.tsx`, once the run has answered and
released the lock; see "Conflicts" in [Drafts](drafts.md).

A `publish-conflict` means another tab or device saved the draft since this tab's copy, and this tab
has nothing unsaved. When reading the copy fails, or the author changed something meanwhile, the
notice says nothing was published and to reload the page to see the latest version, then publish.

A throw that is no answer (a defect in the run or the uploads value) is reported with the browser's
`reportError`, as an uncaught error would be, and shown as no answer. It carries the error only,
never the draft. The save queue has no reporter of its own: a throw from its transport is a retry.

None of this depends on a page being there. The provider lives on the layout and the run holds no
component, so a page that has gone before the answer still has its draft dropped on a late success
(with no navigation), and saving resumed on any other answer. Saving is never left paused.

**After a success.** `published` marks the draft in
[`published-drafts.ts`](../../apps/www/src/compositions/drafts/published-drafts.ts) with the post's
address (`Links.post`), and removes its row from the cached drafts list with `removeFromDraftList`
(`DraftListSync` only listens to saves, so this line is what takes the row away; the list is not
read again). The draft stays locked, so the editor stays read-only until the page has gone.
[`usePublishedDraftExit`](../../apps/www/src/app/create/published-draft-exit.ts), in `CreatorMain`
and `PublishStep`, reads the mark with `useSyncExternalStore`: on render (Back to a published draft,
served from Next's client cache) and while mounted (the mark landing), it calls `router.replace` to
the post and the page renders nothing. The mark lasts for the tab, like the deleted drafts'
(`deleted-drafts.ts`).

**Problems on the page.** The provider keeps each session's last refusal (`PublishView`: the
problems, the fields of failed uploads, and a notice that belongs to no field). A view leaves when
its draft is dropped (`store.onDrop`) or published. A notice that the changes could not be saved
(`not-saved`) also leaves when the draft is saved again (`store.subscribeSaved`). The focus
registrations and the locks are weak maps keyed by session, so a dropped session leaves them with
it. Copy is in [`problem-copy.ts`](../../apps/www/src/app/create/publish/problem-copy.ts) (per
reason, per block for `body-unsupported-block`, and “This one is N over.” for `post-too-long`) and
[`publish-notice.ts`](../../apps/www/src/app/create/publish/publish-notice.ts) (per outcome, per
stop reason). A field reads its share with `usePublishField(field, focus)`, which gives
`aria-invalid` and `aria-describedby` to the id of its
[`PublishFieldProblems`](../../apps/www/src/app/create/publish/PublishFieldProblems.tsx). The space
group, the tags input, the cover's Browse button and the composer show theirs. Focus on the composer
puts the caret after its text (`edge: 'endEditor'`). What a page has no control for goes in
[`PublishProblemSummary`](../../apps/www/src/app/create/publish/PublishProblemSummary.tsx): on the
step, the author, the title, the body and the gallery; on a short post's page, everything but the
body. After any outcome that leaves something to read, focus goes to the first problem's control on
the page, in the server's field order, or to the summary: a refusal with no field on the page, and
every notice (nothing saved, no answer, a conflict). The summary is a `region` named “Why this
wasn’t published”, so the move says what it is. Focus moves once per outcome: a later change of what
is shown (the texts following the uploads, a view that leaves, another draft's) never moves it. When
an outcome asks for focus while the confirmation is closing, focus is on the outcome's target once
the close has ended, in both forms: the float form's focus lands at once, a sheet holds focus while
it travels out, and at its end (`onCloseAutoFocus`) the target is focused again; the close gives
focus back as usual only when the target cannot take it. A problem is shown only while every value
its check read is still the draft's: the view keeps a `ProblemBasis` (the type, and each checked
field's value) taken when the refusal is shown, and `usePublishView()` filters with `liveProblems`
([`problem-basis.ts`](../../apps/www/src/app/create/publish/problem-basis.ts)). Every check reads
the type, so a change of `type` removes every problem. Otherwise a problem reads its own field's
value, except for these reasons, which read a second value (`valuesRead`):

| Reason                 | Type    | Values read   | Why                                                    |
| ---------------------- | ------- | ------------- | ------------------------------------------------------ |
| `body-empty`           | post    | body, gallery | the body check drops it when the post has a gallery    |
| `body-too-many-images` | post    | body, gallery | the budget counts the gallery's images with the body's |
| `body-too-many-images` | article | body, cover   | the budget counts the cover with the body's images     |

`space-not-found` also reads the space list, which is not the draft's and is not followed: the
message stays until the space changes or the next press. A change to any value a problem read
removes it (its text, `aria-invalid`, `aria-describedby`, and its line in the summary). The filter
has no memory: a value changed back to the one refused brings its problems back, because they hold
again (the title emptied again, or Article to Post and back). Values are compared by content, so a
save that gives the draft back rebuilt changes nothing. The cover and each picture of the gallery
are compared as image references (`sameRef`): the same upload or the same stored asset. The body is
compared block by block, by reference first (the editor keeps the blocks it did not change), so only
the blocks that differ are serialised. The answer is kept per basis for the last body compared, so
every reader of the view filtering on a render compares the body once. Nothing is checked on the
fly: a new problem appears only at the next press. The summary goes with its last problem, and
nothing is announced again. The texts about images follow the uploads, not a basis: a Retry that
succeeds changes no value. `followUploads` in
[`request.tsx`](../../apps/www/src/app/create/publish/request.tsx) reads the session's
`uploadState()` (what `leaveRisk` reads, without building images) on every change of the draft or of
its images. A field's failed text stays only while that field shows an upload that is not ready (on
its way, failed, canceled, unknown to this page); the uploading notice (`uploads-pending`) only
while a shown upload is on its way. What ends goes from the view, with nothing said, and does not
come back by itself: the next press checks again. A tree with no images (a fake `PublishUploads`)
keeps the texts until the next press. The other notices keep their own rules (above). The provider's
`role="status"` region says “Publishing…”, then the outcome; the field texts are not live regions,
so a refusal is announced once.

## Decisions

- **Publish confirms, and the button stays enabled until a publish runs.** A missing title or space
  is a message after the press; disabling Publish before would hide that press. While this tab
  publishes, every publish button is disabled and says “Publishing…”.
- **One publish on the layout.** The phone bar, the column header and the page are siblings. The
  provider holds the dialog and the refusals; the lock is the store's, keyed by session, so no
  surface can start a second publish.
- **Read-only comes first.** The lock is taken before the uploads, the save and the request, so
  nothing typed after the press is left out of the post or saved after it.
- **Publish never writes the body.** It publishes the body as written, or refuses it, as the server
  does. An article switched to Post holds more than the composer's one paragraph until the author
  changes it: it is refused (`post-body-not-short`), not cut down to that paragraph, so no writing
  is lost without the author seeing it, and none goes with the deleted draft.
- **With a time set in Schedule, the confirmation says it publishes now.** Scheduling does not exist
  yet; the description reads “Scheduling isn’t available yet. This publishes now, not at the time
  you set. Cancel leaves the draft as it is.” (`CONFIRM_SCHEDULED_TEXT` in `request.tsx`).
- **The local check runs the server's code.** `@hux/content` is the server's own check, run on the
  body as the save sends it, so the page refuses what the server would refuse, at once and with no
  request. The server stays the authority.
- **A success keeps the lock and leaves.** The draft is dropped and marked; the pages that show it
  replace to the post. Until they have, the editor is read-only.
- **The run holds no page.** A page that goes before the answer never leaves saving paused, and a
  late success still drops the draft.
- **The title and the body's problems sit in the summary on this page.** This page does not edit
  them. The space's sits on the radio group, which is the field.
- **Space pills are buttons with radio semantics.** shadcn Radio Group is a list of circles. The
  design is a wrap of name pills, with a check on the selected one. The names are semibold. The list
  is `space.list`, in its order, and the pills do not repeat the menu’s member counts.
- **Section titles sit above the helpers.** Space, Cover image, Tags, and Options are `text-base`.
  The helper, the tag count, and Required or Optional stay `text-sm`.
- **Visibility reuses the inset track.** It is the same capsule of buttons as the Post | Article
  control, with `role="radiogroup"`. Its dark-mode fill is lighter, so the track reads against the
  page. Rewards use the shadcn Switch as the CLI wrote it. The checked color is the switch’s own
  primary, not a one-off green.
- **A schedule needs a date and a time.** The calendar is date-only. The time input sits in the same
  popover. The draft changes only when both are set. `scheduledAt` is the ISO string of that local
  selection. Clear writes null. No job reads it.
- **Preview on this aside opens the article.** The chip matches the design, an outline pill beside
  “In the feed”. This page has no editor, so the button sets preview mode and returns to `/create`,
  where that mode already hides the writing controls. The short-post Preview button still toggles in
  place.
- **The checklist under the form is the same component.** The aside is already hidden below `xl`.
  There is no second mobile layout. The feed card stays in the aside.
- **Tags are a combobox over the tag catalog.** Autocomplete asks `tag.suggest`, which matches by
  prefix. Every tag the field writes is normalized by the same function the server uses, so two
  spellings that differ in case, surrounding spaces, or a leading `#` are one tag. A tag the catalog
  does not hold is created on the draft and stays suggestable for the session; the catalog only
  gains it when the article is published (#78). A sixth tag is an inline limit, not a silent drop.
  See [Spaces and tags](spaces-and-tags.md).
- **Publish never rewrites the body.** The post stores the draft's nodes byte for byte, ids and all.
  What the reader cannot draw is refused, never removed. Suggestions are refused with
  `body-has-suggestions` rather than accepted or rejected for the author; revisit when suggesting
  ships.
- **Every way an image is wrong is `image-not-usable`.** Another author's id and an id that does not
  exist answer the same, so the answer tells nothing about someone else's assets. Only the author's
  own image, still uploading, is `image-uploading`.
- **A link may carry `target`.** The link plugin writes `target: '_blank'` on every pasted link. It
  is stored and not drawn. A key set to `undefined`, which the editor leaves on links, is ignored.
- **h4 to h6 are refused as `heading`.** The reader draws h1 to h3; a deeper heading would be shown
  as something it is not.
- **The depth limit is below the reader's.** `PUBLISH_MAX_DEPTH` is `READABLE_MAX_DEPTH - 2`, so an
  accepted body is never flattened to text on the page.
- **`body_text` is collapsed.** Whitespace runs are one space: it is for search and the excerpt, not
  for display.
- **Tags and gallery limits are checked again.** The database caps them on drafts, but a check that
  is dropped or changed would then publish past the limit; the publish rules do not lean on it.
- **An article with a gallery is refused.** The gallery is not shown on an article. The app's text:
  "This article has images that were added as a post and aren't shown here. Switch to Post and
  choose Turn this into an article to bring them along, or remove them there."
- **A user with no username cannot publish.** Auth.js's `DrizzleAdapter` creates the user with none;
  [`Root.tsx`](../../apps/www/src/compositions/layout/Root.tsx) opens the non-dismissible
  [`ProfileSetup`](../../apps/www/src/compositions/profile/ProfileSetup.tsx) dialog while `username`
  is null, and `user.update` sets it. The app has a way out, but an API caller can reach publish
  without one, and a post needs a username for its address.
- **Code over the colouring budget is accepted, drawn plain.** The other reader budgets refuse:
  depth, nodes and equations, because the reader would cut or flatten them. A code block over
  `CODE_HIGHLIGHT_MAX_BLOCK` (5,000 characters), or a post over `CODE_HIGHLIGHT_MAX_POST` (10,000),
  loses only its colours: all of the code is shown. A `lang` the picker does not offer is also drawn
  plain. Refusing an author for colours would be harsher than the cost.
- **The answer names each problem once, with no id or index.** `data.problems` holds one entry per
  field, reason and block. It names no node and no asset id, so nothing about the body's shape or
  another author's images leaves the server. The app finds each node by running
  `checkPublishableBody` on its own value, which returns node paths, and knows each upload's state
  itself. The log keeps the count of each reason.
- **A tag the site removed is hidden wherever it is linked.** `TagRepository.ensure` reuses the row
  as it is and never restores it, so publishing with a removed tag's slug succeeds and links it.
  `PostTagRepository.tagNamesOf`, which the reader uses, leaves out a tag with `deleted_at` set, as
  `TagRepository.suggest` does: on new posts and old, and it shows again if restored. It still
  counts towards the five.
- **A post deleted after publish is `draft-not-found` on retry.** The draft is gone and so is the
  post; answering `published` would route to a page that is not there.
- **A slug is the title folded, then eight random characters.** `slugBase` folds Latin letters (ß to
  ss, æ to ae, marks dropped) and keeps `[a-z0-9-]`, at most 111 characters, cut at a word; a title
  with none of those is `post`. The suffix is 8 characters of `0123456789abcdefghjkmnpqrstvwxyz`. A
  slug always has a hyphen, so it never equals an id or `edit`. Patterns that run on a title or a
  link are checked against backtracking in `node:vm` with a timeout.
- **A short post leaves before paint.** The step replaces to `/create` and returns null. A press of
  the phone bar's Publish in that moment publishes the post, as Post on `/create` would.

## Limits

The page schedules nothing. The cover and a short post's pictures upload to the draft and are
published with it once stored (see [Image uploads](uploads.md)). A post of pictures alone publishes
with its pictures: the check drops `body-empty` for a post with media. The chosen time is not saved,
and Publish publishes now. There is no highlights control. The local check does not know membership:
the server's refusal shows. The phone bar is Back and Publish. Save draft, the saved marker, and the
feed card are on the wide layout only. Below `xl` the aside is hidden and the checklist sits under
the form.

- A divider that holds text, made by the `---` shortcut before the menus fix, is refused as
  `body-unsupported-block` `other`. The author deletes that divider and adds it again, from the
  insert menu or by typing `---`, which now leaves an empty one.
- A list made with the slash menu before the menus fix is indent-style and refused as
  `body-unsupported-block` `list`. The author deletes the list and makes it again from the toolbar
  or the slash menu, which now make the classic lists.
- A pasted image from a link is not added: the paste drops it and a note says "Images from links
  can't be added. Upload the file instead." A pasted table is flattened into a paragraph.
- A retry costs three indexed reads: the lock, the own-draft check and the post.
- **Scheduling is deferred.** The Schedule control keeps the chosen moment in this tab only, as a
  UTC instant (`schedule-field.tsx`), and nothing saves it. The rule is decided: store the local
  date and time plus an IANA time zone name, and derive the UTC instant (follow-up: “feat: schedule
  a post to publish at a chosen local time”).
- **Rewards are deferred.** `rewards_enabled` is stored on drafts and posts from the Rewards switch,
  and nothing reads it (follow-up: “feat: reward the author of a published post”).
- While Publish waits for uploads, up to `PUBLISH_UPLOADS_TIMEOUT_MS` (30 s), the button says only
  "Publishing…" (follow-up: “feat: say that publish is waiting for an image while it waits”).
- The announcer keeps its last words after the message it repeated has gone (follow-up: “bug: the
  publish announcer keeps saying what is no longer true”).
- The checklist ticks “Cover image (optional)” as soon as a cover is chosen, also while its upload
  has failed or is unfinished: the row reads `draft.cover`, not the upload's state (follow-up: “bug:
  the publish checklist ticks the cover while its upload has failed or is unfinished”).
