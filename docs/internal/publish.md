# Publish

## Purpose

An article draft opens a page that sets space, cover, tags, visibility, rewards, and an optional
time, then confirms before the existing post handler. A short post does not stay on this page.

`post.publish` (#78) is the server side: it checks a draft against every publish rule and, in one
transaction, writes it as a post and deletes the draft. The page does not call it yet.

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
`/create`. Publish stays enabled and calls `requestPublish()`.

[`@appbar/page.tsx`](../../apps/www/src/app/create/@appbar/page.tsx) is the phone bar, via
[`@appbar/default.tsx`](../../apps/www/src/app/create/@appbar/default.tsx). On `/create/publish` the
left control is Back, which routes to `/create`, and the right control is Publish. Save draft and
the saved marker stay on the wide header.

[`PublishRequestProvider`](../../apps/www/src/app/create/publish/request.tsx) sits on the create
layout, inside `TextEditorProvider`, because the page and the phone bar are siblings.
`requestPublish()` reads `draftRef`. A non-article returns without posting. An empty trimmed title
or no chosen space sets `attempted` and does not call `controller.post()`. "Chosen" is
`resolveChosenSpace` over `space.list`, which the provider also loads, so an id the loaded list does
not hold counts as no space. Both present opens
[`ConfirmPostDialog`](../../apps/www/src/app/create/confirm-post-dialog.tsx) with “Publish this?”
and a Publish label. Confirm still calls `controller.post()` and stays on the page. Cancel leaves
the draft as it is. The short-post call sites keep “Post this?” and Post.

Errors render only while `attempted` is set and the field is still invalid. The title message sits
under the intro in [`intro.tsx`](../../apps/www/src/app/create/publish/intro.tsx), because this page
has no title input. The space message sits on the radio group.

The form, top to bottom:

- [`PublishSpaceField.tsx`](../../apps/www/src/app/create/publish/PublishSpaceField.tsx) is a
  `radiogroup` of the spaces from
  [`useSpaces()`](../../apps/www/src/compositions/editor/use-spaces.ts) (`space.list`). While they
  load, the group is `aria-busy` with three skeleton pills and a visually hidden “Loading spaces…”.
  An empty list says “No spaces yet.”. A failed list replaces the group with “Couldn't load spaces.”
  and Try again. The space message shows only when no space is chosen, never while the list is still
  loading. Each option is a `Button` at `font-semibold`. The selected one is `variant="default"`
  with a check. The others are `variant="outline"`. Arrow keys move the selection. The pills are
  names only. The heading is `text-base`. The helper says the article appears in this space’s feed.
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
`ID` and an integer revision of at least 1. The page does not call it yet; that is part C.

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

## Decisions

- **Publish confirms, and the button stays enabled.** The missing title or space is an inline
  message after the press. Disabling Publish would hide that press. Confirm is the existing dialog,
  with article labels, and it still calls `controller.post()`.
- **The attempt lives on the layout.** The phone bar and the column header are siblings, so neither
  can own the other’s error flag. The provider holds `attempted` and the dialog. Errors are derived
  from that flag and the live draft, so a field clears its message as soon as it becomes valid.
- **The title message sits under the intro.** This page does not edit the title. The space message
  sits on the radio group, which is the field.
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
- **A short post leaves before paint.** The step replaces to `/create` and returns null.
  `requestPublish()` also ignores a non-article, so the phone bar cannot post one from this URL.

## Limits

The page uploads, stores and schedules nothing: Publish still logs through `controller.post()`, and
`post.publish` is not called until part C. There is no highlights control and no membership check.
The inline errors are the title, the space, and a sixth tag. The phone bar is Back and Publish. Save
draft, the saved marker, and the feed card are on the wide layout only. Below `xl` the aside is
hidden and the checklist sits under the form.

- A divider that holds text, made by the `---` shortcut before the menus fix, is refused as
  `body-unsupported-block` `other`. The author deletes that divider and adds it again, from the
  insert menu or by typing `---`, which now leaves an empty one.
- A list made with the slash menu before the menus fix is indent-style and refused as
  `body-unsupported-block` `list`. The author deletes the list and makes it again from the toolbar
  or the slash menu, which now make the classic lists.
- A pasted image arrives as an address, not an upload, and is refused as `image-not-usable`. A
  pasted table is flattened into a paragraph.
- A retry costs three indexed reads: the lock, the own-draft check and the post.
