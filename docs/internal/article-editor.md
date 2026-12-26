# Article editor

## Purpose

`/create` and `/create/publish` share one in-memory draft. The header on `/create` switches that
draft between an article and a short post, shows how long the article is, and previews it in the
same column.

## Implementation

[`TextEditorProvider`](../../apps/www/src/compositions/editor/TextEditorProvider.tsx) lives on
[`create/layout.tsx`](../../apps/www/src/app/create/layout.tsx) and wraps
[`CreatePlateController`](../../apps/www/src/app/create/plate-controller.tsx). It holds the
controller and a draft store
([`draft-store.ts`](../../apps/www/src/compositions/editor/draft-store.ts)): one session per draft,
keyed by the draft's id, or `null` for the new draft of `/create`. A session holds the draft, the
saved snapshot, the edit/preview mode, the draft's id and revision, the stored asset ids, and how
many scopes show it. The store is made by the provider, never at module level, so two providers
never share a session. A refresh clears it.

Each route renders its page, its app bar and its sidebar inside a
[`DraftScope`](../../apps/www/src/compositions/editor/DraftScope.tsx) with the route's draft id
(`null` on `/create` and `/create/publish`). The scope opens the draft's session in a lazy
`useState` initialiser, reads it with `useSyncExternalStore`, and provides what `useTextEditor()`
returns: the draft and its writers as before, plus `draftId`, `revision`, `bodyIssue` and
`scopeKey`. The scope is keyed by its id, so another draft mounts a fresh subtree. The page, the app
bar and the sidebar of one route read the one session, so a write in the page shows in the other two
at once; both `/create` routes open the `null` session, so they share the draft, mode, and saved
snapshot as before. The app bar and sidebar slots are server pages wrapping a scope around
[`CreatorAppBar`](../../apps/www/src/app/create/CreatorAppBar.tsx) and
[`CreatorSidebar`](../../apps/www/src/app/create/CreatorSidebar.tsx).

`/create/<id>` opens the stored draft `<id>` the same way, its page, app bar and sidebar each in a
scope for `<id>` given the server's copy; see the draft route in [Drafts](drafts.md). The app bar
slot falls back to one page for every route, so `CreatorAppBar` reads the step from the URL with
`createRouteOf(pathname)` from [`create/paths.ts`](../../apps/www/src/app/create/paths.ts) (`edit`
or `publish`, and the draft id), not by comparing paths: a short post on `/create/<id>` shows Post
and opens its dialog, as on `/create`.

Every move between the editor and the publish step (Next, Back, Back to editing, Preview, and the
publish step sending a short post back) goes to `createPaths(scopeKey)` from the same file:
`/create` and `/create/publish` for the new draft, `/create/<id>` and `/create/<id>/publish` for a
stored one, so a stored draft never lands on the new draft's routes.

Readers above every scope (the navigation guard, the publish request and its dialog) use
`useDraftStore()` and `useActiveSessionRef()`: the session of the page's scope, read in a handler.
Only the scope marked `page` (the one around the route's page) sets it, and clears it when it
unmounts; an app bar or sidebar scope that remounts on its own never moves it. Publish's last
refusal is held per session (see [Publish](publish.md), "Publishing from the app"). The Plate
editors take their id from the scope's key: `article:<key>` and `post:<key>` (`new` for `null`), and
the outline asks for `article:<key>` with `useEditorRef(id)`, so it never reads another draft's
editor that is still registered. [`creator.tsx`](../../apps/www/src/app/create/creator.tsx)
registers no controller action: Post and Publish go through `requestPublish()`, and nothing logs the
body.

[`create/layout.tsx`](../../apps/www/src/app/create/layout.tsx) calls `requireSignIn()` from
[`create/sign-in.ts`](../../apps/www/src/app/create/sign-in.ts), which reads the session with
`auth()` and calls `unauthorized()` when there is none. `/create`, `/create/publish`, both slots,
and any route added under `create/` then answer 401 with the sign-in page,
[`unauthorized.tsx`](../../apps/www/src/app/unauthorized.tsx). `page.tsx` and `publish/page.tsx` set
their titles through `signedInMetadata()` from the same file, which returns the 401 page's metadata
when no one is signed in, so the tab reads "Sign in needed — Huxtrix" and not "Create — Huxtrix". A
page added under `create/` with a title does the same. See [Error pages](error-pages.md).

`draft.body` is the serialized Plate value. An editor with no text and no image node stores `''`.
Title and subtitle are `draft.title` and `draft.subtitle`. `spaceId` is the id (a ULID) of a row
from `space.list`, or null. See [Spaces and tags](spaces-and-tags.md). `cover` is a reference:
`{ assetId }` for a stored cover, `{ uploadId, replaces }` for one uploading in this session, or
null. `media` is the short-post gallery of references, documented in [Short post](short-post.md).
Neither holds an address; see [Image uploads](uploads.md#the-editors-uploads).

[`creator.tsx`](../../apps/www/src/app/create/creator.tsx) puts the header and the article editor in
one `max-w-4xl` column. When `draft.type` is `post`, that column is the short post composer instead.
See [Short post](short-post.md).
[`ArticleEditor.tsx`](../../apps/www/src/compositions/editor/ArticleEditor.tsx) lays the space chip,
the cover chip, the title, the subtitle, and the body inside it.
[`ImageKit`](../../apps/www/src/components/editor/plugins/image-kit.tsx) mounts `ImagePlugin` with
`disableUploadInsert: true` and `disableEmbedInsert: true`, and
[`ImageSessionPlugin`](../../apps/www/src/components/editor/plugins/image-session-kit.tsx), whose
`session` option the article editor keeps equal to the draft's `ImageSessionContext`. A body image
node is `{ type: 'img', assetId }` or `{ type: 'img', uploadId }` with no address
([`image-ref.ts`](../../apps/www/src/components/editor/image-ref.ts)).
[`ImageElement`](../../apps/www/src/components/editor/ImageElement.tsx) resolves each node of its
run through the session and draws what it resolves to: a stored image's `src`, an upload's preview
and then its stored image, an empty frame for a missing, unknown, or canceled one, and
[`ImageStatus`](../../apps/www/src/components/images/ImageStatus.tsx) over it (the states are in
[Image uploads](uploads.md#the-editors-uploads)). A node with no reference, a stored node from
before uploads with only a `url`, is never drawn from that `url`: it shows "This image isn't
uploaded and won't be kept." with Remove; a save leaves it out
([`saved-images.ts`](../../apps/www/src/compositions/editor/saved-images.ts)). Retry and Remove are
named by the image's place among the body's images, as the announcer says it: "Retry image 2",
"Remove image 2". [`image-run.ts`](../../apps/www/src/components/editor/image-run.ts) walks
immediate sibling `img` nodes. The first node in a run draws the frame. Each later node draws an
empty `PlateElement` with no height, so the run is one frame and the nodes stay in the document. One
picture uses [`LandscapeImage`](../../apps/www/src/components/images/LandscapeImage.tsx): a
full-width 4:3 [`ImageFrame`](../../apps/www/src/components/images/ImageFrame.tsx) (`rounded-lg`,
`bg-muted/40`) and `object-contain`. Two or more use
[`ImageGrid`](../../apps/www/src/components/images/ImageGrid.tsx) in that same frame.
[`image-grid-layout.ts`](../../apps/www/src/components/images/image-grid-layout.ts) picks the
largest square that fits, with a 4px gap, and prefers fewer empty cells when two layouts share that
size. The cell floor is 72px, or the frame width when the column is narrower. Past that floor the
frame scrolls vertically and its height stays 4:3. A cell opens
[`ImageViewer`](../../apps/www/src/components/images/ImageViewer.tsx), portaled to `document.body`
at `z-50`. Chevrons, ArrowLeft, ArrowRight, and a horizontal swipe move through that run. Escape,
the backdrop, and Close dismiss it. A single picture does not open the viewer. While the editor is
not read-only, [`image-edit.ts`](../../apps/www/src/components/editor/image-edit.ts) removes a
picture, inserts pictures after the last one in the run, and moves one picture onto another. The run
is read again when the editor value changes, so removing the first picture lets the next one draw
the frame. Remove and Add are ghost icon buttons on the frame. Each cell in
[`ImageGridCell`](../../apps/www/src/components/images/ImageGridCell.tsx) has its own remove button,
and dragging a cell reorders the run. A cell's React key is its reference, so a moved picture keeps
its DOM node; a reference that repeats in the run, as after a paste, gets its occurrence appended.
An unknown image has no Remove: it is kept, and the listing may know it later. Preview passes no
callbacks, so those controls stay off. Add uses
[`pickImageFiles`](../../apps/www/src/components/editor/insert-image.ts), the same picker as the
insert menu, and does not insert at the caret. Remove is an ordinary edit, saved and undoable, and
moves focus back to the writing.
[`BlockDraggable`](../../apps/www/src/components/ui/block-draggable.tsx) skips a trailing image in a
run. Captions, resize handles, video, audio, files, and embeds are not mounted. The insert menu's
and the slash menu's Image items call
[`insertImageFiles`](../../apps/www/src/components/editor/insert-image.ts), which opens a file
picker (`accept` is `IMAGE_ACCEPT`); `insertImageUploads` starts one upload per file and inserts its
node. It does not ask for a URL. Every way in goes through the session:

- **A drop of files** on a block uploads them there.
  [`dnd-kit.tsx`](../../apps/www/src/components/editor/plugins/dnd-kit.tsx)'s `onDropFiles` called
  `PlaceholderPlugin`'s insert transform, from a plugin the editor never mounted, so every file drop
  threw a TypeError; it now calls `insertImageUploads` at the drop target.
- **A paste of files** uploads them, as a pick does (`ImageSessionPlugin`'s `insertData`).
- **Pasted HTML** keeps its text and loses every image element: `htmlWithoutImages`
  ([`image-paste.ts`](../../apps/www/src/components/editor/image-paste.ts)) reads it with
  `DOMParser`, in a document that loads nothing, and removes `img` (the parser makes `<image>` one),
  `picture`, `source`, SVG's `image`, and `input type="image"` before Plate reads it. A line pinned
  to the bottom of the window (`fixed`, so it is in sight wherever the caret is; under the writing a
  long article kept it out of view;
  [`ArticleImageNotes`](../../apps/www/src/components/editor/ArticleImageNotes.tsx), 8 s) reads
  "Images from links can't be added. Upload the file instead.", and the article's live region says
  it once. A pasted address is a link, never an image (`disableEmbedInsert`).
- **A pasted fragment** (from this or another editor) keeps each image node as its reference only:
  its `url` is dropped, so the editor never loads an address a node carries. A node the session
  drops on paste (`dropsOnPaste`: an upload of another tab or page load, an image the complete
  listing does not have) or one with no reference is left out, with a note. An unknown image is
  kept.

[`image-uploads-in.ts`](../../apps/www/src/components/editor/image-uploads-in.ts) compares the
`uploadId`s the document shows before and after each change: an upload no node shows any more, by
Remove, cut, or any other edit, is canceled (a ready one keeps its asset and lets its preview go).
The walk goes into every element, so an image inside a list or a quote counts. Undo brings the node
back showing its upload's state then: a canceled upload shows "Upload canceled." with Retry, and a
file refused for good shows why, with Remove and no Retry. `ArticleImageNotes` holds the article's
one live region, fed the uploads the body shows with their places among its images
(`placedUploadsIn`), so a failure is said as "Image 2: …". From `lg`, that writing is inset `px-28`.
[`SpaceChip`](../../apps/www/src/compositions/editor/SpaceChip.tsx) and
[`CoverChip`](../../apps/www/src/compositions/editor/cover-chip.tsx) render while editing. Preview
hides them and keeps the title, subtitle, and body on that same left edge. The body is
[`PlainEditor`](../../apps/www/src/compositions/editor/PlainEditor.tsx) with `variant="none"`, so
the editor's centering padding is not applied. `ps-6` stays on the editor as the gutter for the
existing drag handle. From `lg` the editor shifts back by that same 24px so the text still lines up
with the title.

[`PlainEditorToolbar`](../../apps/www/src/compositions/editor/PlainEditor.tsx) is the same Radix
toolbar as before, drawn as a capsule. From `lg` the row is `px-8` and the capsule is `w-full`, with
its groups spread so the last control sits at the right end. It renders only while `type` is
`article` and `mode` is not `preview`. The row is a direct child of the article column, `sticky`
from `lg` at `--create-header-height` (at the top below `lg`), which
[`CreateTop`](../../apps/www/src/app/create/CreateTop.tsx) writes onto their shared parent: the
height of the header and the notices under it (the save alert, the conflict's lines), which stick
together as one block. The old 40px grid row is gone: a sticky box cannot leave its parent, and that
row was only the toolbar tall.

The body has three menus, and each offers only blocks that `ArticleEditorKit` registers. The slash
menu ([`slash-node.tsx`](../../apps/www/src/components/ui/slash-node.tsx), `slashMenuGroups`) offers
Text, Heading 1 to 3, the three lists, Code Block, Image, Blockquote, Equation, and Inline Equation.
The toolbar's insert menu
([`insert-toolbar-classic-button.tsx`](../../apps/www/src/components/ui/insert-toolbar-classic-button.tsx),
`insertMenuGroups`) offers Paragraph, Heading 1 to 3, Code, Quote, Divider, the three lists, Image,
Equation, Link, and Inline Equation. Turn into
([`turn-into-toolbar-classic-button.tsx`](../../apps/www/src/components/ui/turn-into-toolbar-classic-button.tsx),
`turnIntoMenuItems`, built from `turnIntoItems` in `turn-into-toolbar-button.tsx`) offers Text,
Heading 1 to 3, the three lists, Code, and Quote. All three go through
[`transforms-classic.ts`](../../apps/www/src/components/editor/transforms-classic.ts), whose maps
hold only those entries, so a list made from the slash menu is the same `ul`, `ol`, or `taskList` of
`li` and `lic` as one made from the insert menu, with the cursor in its item. The insert menu's
Divider leaves the cursor on an empty paragraph after the `hr`, reusing an empty one that is already
there, as the `---` shortcut does: a cursor left on the void `hr` dropped every key typed. The
divider and that paragraph are one undo step. With the cursor in a list item, at any depth and in
any of the three lists, or in a code line, a block from the slash or insert menu goes after the
outermost list or after the code block, at that block's own level (which can be inside a quote),
with the cursor in it; the item or code line is left as it was, empty or not. Inserted inside, it
was torn apart: `normalizeListItem` in `@platejs/list-classic` moves any child of an `li` that is
not a `lic` or a list in front of the `lic`'s text, and Slate then drops that text. A list chosen in
a list still nests in the item. A list chosen in a code line is a new list after the code block,
with one empty item. Turn into from a code line first turns the code block into paragraphs, one per
line, with `unwrapCodeBlock`, and then applies to the line the cursor is in; Turn into Code toggles
the block back as before. Link and Inline Equation do nothing in a code line, which holds plain
text. A quote is left as it is: a block inserted in a quoted paragraph goes after it, inside the
quote. Each choice is one undo step. Both toolbar menus focus the editor in the content's
`onCloseAutoFocus`, once the menu has gone: focusing it in `onSelect` lost focus when the closing
menu shrank from under the pointer, because Radix then focused the menu content just before it
unmounted. An insert entry with `focusEditor: false` (Equation, Inline Equation, and Link) opens an
input of its own, so it runs only then, after the editor has focus: the equation popover or the link
box opens with its input focused. Run from `onSelect`, the closing menu took focus from that input,
which closed the equation popover and left typing in the paragraph under the link box.
[`toolbar-menus-focus.test.tsx`](../../apps/www/src/compositions/editor/toolbar-menus-focus.test.tsx)
holds the closing menu on screen as a browser does while it animates, focuses its content as the
pointer leave does, and checks where focus is once it has gone.
[`editor-menus.test.tsx`](../../apps/www/src/compositions/editor/editor-menus.test.tsx) runs every
entry of the three exported lists in an editor built from `ArticleEditorKit`: none may throw, open
`prompt`, `alert` or `confirm`, or leave an element type the editor has no plugin for. It reads the
entries and the registered types from the code, not from a list of its own.

[`CreateHeader`](../../apps/www/src/app/create/create-header.tsx) is rendered from `creator.tsx`, so
it exists on `/create` only, from the `lg` breakpoint up. It composes
[`DraftTypeToggle`](../../apps/www/src/app/create/draft-type-toggle.tsx),
[`DraftStatus`](../../apps/www/src/app/create/draft-status.tsx),
[`PreviewButton`](../../apps/www/src/app/create/preview-button.tsx),
[`SaveDraftButton`](../../apps/www/src/app/create/save-draft-button.tsx), and
[`CreatePrimaryButton`](../../apps/www/src/app/create/create-primary-button.tsx). Below that,
[`@appbar/page.tsx`](../../apps/www/src/app/create/@appbar/page.tsx) keeps Cancel and one primary
button. On `/create` that button is Next or Post, matching `draft.type`. On `/create/publish` it is
Back and Publish. See [Publish](publish.md).

[`@sidebar/page.tsx`](../../apps/www/src/app/create/@sidebar/page.tsx) renders the article context
panel while `draft.type` is `article`. A short post renders the short-post panel in that slot. See
[Short post](short-post.md).
[`@sidebar/default.tsx`](../../apps/www/src/app/create/@sidebar/default.tsx) renders nothing.
`/create/publish` uses its own sidebar page instead of this panel. See [Publish](publish.md). The
panel is `sticky top-0` inside the existing aside. On create that aside’s first child is `w-100`.
Other pages keep `w-64`. It stays hidden below `xl`.

The panel is [`article-context/panel.tsx`](../../apps/www/src/app/create/article-context/panel.tsx).
It stacks Posting to, space guidelines, the outline, and drafts.
[`SpaceMenu`](../../apps/www/src/compositions/editor/SpaceMenu.tsx) is the same popover the
writing-column chip opens. Change is a second trigger and sets `spaceId`. The chip, the posting row,
and the guidelines read `useChosenSpace()`
([`use-spaces.ts`](../../apps/www/src/compositions/editor/use-spaces.ts)), so an id that the loaded
list does not hold counts as no space. The posting row shows the space icon, name, and member
string. Maths & Science (`maths-and-science`) omits the count. Joined is a static label. Guidelines
render only after a space is chosen. Tech (`tech`) uses three fixed lines. Every other space uses
one shared placeholder. The outline reads top-level `h1`, `h2`, and `h3` nodes from the article
editor. Drafts lists the author's three latest drafts other than the open one; see “Where drafts are
listed” in [Drafts](drafts.md).

[`draft-text.ts`](../../apps/www/src/compositions/editor/draft-text.ts) turns the title, subtitle,
and Plate body into a word count and the status string. Preview passes `readOnly` to Plate, hides
[`PlainEditorToolbar`](../../apps/www/src/compositions/editor/PlainEditor.tsx), and renders the
title and subtitle as text.
[`ArticleEditor.tsx`](../../apps/www/src/compositions/editor/ArticleEditor.tsx) only does that while
`type` is `article`.

[`ConfirmPostDialog`](../../apps/www/src/app/create/confirm-post-dialog.tsx) is the `AppDialog` that
`PublishRequestProvider` opens for every Post and Publish button; its confirm calls `onConfirm`.

[`CreateNavigationGuard`](../../apps/www/src/app/create/navigation-guard.tsx) uses
`useNavigationGuard` from `next-navigation-guard`. It asks before leaving create only when work
would be lost (`store.leaveRisk`, see [Drafts](drafts.md), "Leaving"). Routes under `/create` stay
inside the draft, so `/create/publish` does not ask.
[`NavigationGuardProvider`](../../apps/www/src/compositions/layout/Root.tsx) owns the interception.

## Decisions

- **A menu offers only what the kit registers.** The menus were fetched whole from Plate and listed
  AI, table, toggle, callout, table of contents, columns, embeds, and date, none of which the editor
  registers. Plate inserts a node of any type and draws an unknown one as a plain line, so those
  entries threw, opened the browser's prompt, or saved a block the author could not see and publish
  cannot show. They are removed, not registered: each is a later feature, and Date waits for #55,
  which needs the body table. `editor-menus.test.tsx` holds the rule, so an entry added without its
  plugin fails there.
- **The divider shortcut is the app's own rule.** Typing `---` or `___` on an empty line makes a
  divider on the third character, with an empty text and the cursor on the line after it, the same
  node as the insert menu's Divider. Plate's `HorizontalRuleRules` sets the type without deleting
  what was typed, so the divider kept `--` as hidden text that was saved and publish refuses, and
  its `___` fired only on a following space. `dividerRule` in
  [`basic-blocks-kit.tsx`](../../apps/www/src/components/editor/plugins/basic-blocks-kit.tsx)
  deletes the typed characters first. It fires only in a paragraph that is a direct child of the
  editor: a divider stands between top-level blocks, and in a code line (front matter and diffs
  start with `---`), a list item, a quote, or a heading the characters stay as typed. Plate's rule
  had no such check: it turned a heading into a divider, put one inside a quote, and swallowed the
  characters in a list item or a code line. The third character goes in as ordinary typing, and the
  conversion runs in `editor.tf.withNewBatch`, its own undo step after it. One undo right after the
  divider gives back the line with all three characters and the cursor at its end, which is how an
  author keeps a literal `---` line: the rule matches only the two characters before the one typed,
  so typing on adds to the line. A second undo takes the characters away as any typing is undone,
  and redo after the first makes the divider again.
  [`basic-blocks-kit.test.tsx`](../../apps/www/src/components/editor/plugins/basic-blocks-kit.test.tsx)
  types each case a character at a time.
- **The menus share one transform module.** The slash menu used `transforms.ts`, written for the
  indent lists of `@platejs/list`, while the editor registers `@platejs/list-classic`. Its lists
  were paragraphs with `indent` and `listStyleType`, drawn without a bullet, number, or checkbox,
  and the author lost focus after one. It now uses `transforms-classic.ts`, as the insert menu and
  Turn into do. `transforms.ts` is left for the menus Plate fetched and the app does not mount.
- **Old drafts are not migrated.** A draft saved with a removed block (`toggle`, `callout`, `toc`,
  `column_group`, a block `date`) or with the slash menu's old indent-style lists (`listStyleType`)
  opens as before: Plate draws each with its default element or as a paragraph, and it can be edited
  and deleted. Nothing rewrites it. The same test opens such a draft.
- **Sign-in is checked in the create layout.** The options were a redirect in `proxy.ts` or
  `unauthorized()` in `create/layout.tsx`. The layout was chosen: the 401 page says why the editor
  is closed and offers Sign in and Create account with the way back, where a redirect would skip
  that explanation. `unauthorized()` cannot be called from the root layout, and `create/layout.tsx`
  is not the root layout.
- **The check is not the security boundary.** It keeps a signed-out visitor out of an editor that
  cannot save. Each draft procedure checks the session itself (#69).
- **Saved comes from the save queue.** The header shows the session's save status
  (`useSaveStatus()`), which mirrors its queue: Saved only while every saved field is confirmed by
  the server, so a trip to `/create/publish` keeps it and any real change drops it. See
  [Drafts](drafts.md), "Autosave".
- **Words come from plain text.** Title, subtitle, and the text nodes in the Plate body are joined,
  then split on whitespace. Adjacent blocks are separated so two paragraphs stay separate words.
  Read time is `max(1, round(words / 200))` once there is a word, and omitted at zero.
- **Preview stays on `/create`.** The same column is read-only, and the button label switches to
  Edit. Choosing Post while previewing returns the column to edit, because the Post header has no
  Preview control.
- **Article Next opens the draft's publish step** (`useDraftPaths().publish`: `/create/<id>/publish`
  once the draft has an id, `/create/publish` before). The navigation guard treats it as staying
  inside create, so the draft remains and the unsaved-changes dialog stays closed. Publishing
  belongs to the Post button.
- **The guard package is `next-navigation-guard` 0.2.** 0.1.2 only wrapped `router.push`. Next.js
  15.3 `Link` no longer navigates that way, so those clicks left create without asking. 0.2
  intercepts them in the provider. The create page only decides when the guard is enabled. The 0.1.2
  `crypto.randomUUID` patch is gone; 0.2 already uses `Math.random` for history tokens.
- **Post confirms first.** Confirm publishes (see [Publish](publish.md)) and goes to the post.
  Cancel leaves the draft in place.
- **Title and subtitle are draft fields.** The status line and the preview both read them.
- **One column lines the header, the pill, and the writing up.** They share `max-w-4xl`. From `lg`
  the header controls sit on the column edges, the pill is inset `px-8` (32px), and the writing is
  inset `px-28` (112px). Chips, title, subtitle, and the first body line share that inner edge. The
  drag handle still sits `absolute` and fully to the left of each block, inside an editor that clips
  overflow on x, so the editor keeps a 24px `ps-6` gutter and shifts left by the same amount from
  `lg`. Below `lg` the writing keeps the smaller padding. The old split between `max-w-3xl` and
  `max-w-[896px]` is gone.
- **The slash hint is two placeholders with one sentence.** On an empty body, Plate’s editor
  placeholder is the only hint, so that prop carries “Type / to insert a heading, image, code
  block…”. The block placeholder uses the same sentence, and Plate only shows it on an empty
  paragraph once the body already has text and that paragraph is focused. Typing `/` still opens
  `SlashKit`.
- **Code block chrome shares the panel grid.** The language control and the copy button occupy the
  same cell as the code, aligned to the top end. Safari drops `top` on an absolutely positioned
  control inside the editable and paints those controls under the panel. The overlay ignores pointer
  events except on the two controls.
- **The community an article belongs to is a space.** The owner chose the name (#66). The rename
  came before the spaces table (#67), so the table, its `space_id` columns, and the `space` router
  never carry another name, and no migration renames a column. The draft lives only in React state,
  so no value stored under the old name needed migrating.
- **`spaceId` is the space's id.** The menu lists `space.list`, in its order (the ids' order, which
  the seed chose to match the old written list). An empty search shows the first twenty, which
  stands in for frequently used, because nothing records access. A search filters the whole list.
  Icons and member strings are not in the table: they live in
  [`space-presentation.ts`](../../apps/www/src/compositions/editor/space-presentation.ts), keyed by
  slug, and a slug without an entry gets a fallback icon. See [Spaces and tags](spaces-and-tags.md).
- **The space and cover chips are 40px.** Both triggers are `Button` `size="lg"` (`h-10`) with
  `rounded-full`. Their fill is transparent, so the page color shows through the border. The outline
  variant’s dark fill is a tint, and the article screen does not use it. The empty cover chip stays
  dashed. The remove control stays a ghost icon button.
- **The cover uploads.** Choosing a file starts an upload and stores `{ uploadId, replaces }` on
  `cover`. The chip shows the preview, then a line that is the progress bar ("Uploading cover"),
  "Processing…", or the failure with Retry when it can help; the chip's live region says the failure
  once. Remove moves focus to the chip, Retry to Remove. The rules for replacing and removing are in
  [Image uploads](uploads.md#the-editors-uploads). A draft whose body could not be opened shows no
  Add cover.
- **An image node keeps the body.** `serializePlateBody` stores `''` only when the plain text is
  empty and the value has no `img` node. A short post that is only pictures would otherwise be wiped
  on the next edit. Turning a post into an article writes those pictures as `img` nodes after the
  paragraph. See [Short post](short-post.md).
- **Insert image picks a file.** Plate’s `insertMedia` opens `window.prompt` for a URL. The insert
  menu’s and the slash menu's Image items open a file picker instead. Each file uploads, and its
  node holds the upload's reference, never an address.
- **No image comes from an address.** An image by address alone could point anywhere, change, or
  vanish, and the stored post would load it for every reader. So a pasted `<img>` keeps only its
  text, a pasted image node keeps only its reference, and a stored node with only a `url` is shown
  as not uploaded; a save leaves it out.
- **Removing the last node of an upload cancels it.** The body is the only record that an upload is
  wanted. Undo is still undo: the node returns, and its canceled upload offers Retry rather than
  starting again on its own. A file the server refused for good is never asked again: it returns
  showing its refusal.
- **Markdown shortcuts live on each plugin.** Plate 53 retired `@platejs/autoformat`. Headings,
  quotes, rules, marks, lists, code blocks, and links register `inputRules` on their own plugins in
  `components/editor/plugins/`. `AutoformatKit` keeps only the text substitutions: arrows,
  fractions, legal marks, smart quotes, and math symbols. The substitutions stay off inside a code
  block. Typing `[text](url)` makes a link, and a URL becomes a link on paste, space, or Enter. The
  equation shortcuts (`$…$` and `$$`) are not registered, so a price written with `$` stays text.
- **A quote holds blocks.** A blockquote stores paragraphs as its children, not text. Plate
  normalizes an older flat quote when the body loads, so a saved draft opens without a migration.
  Turning a block into a quote wraps it. A block already inside a quote is left as it is.
- **Adjacent images share one frame.** The nodes stay separate, so a paragraph between pictures
  splits them into two frames, and removing one picture leaves the rest. The frame is 4:3,
  `bg-muted/40`, and it does not grow. One picture is `object-contain`, so a portrait picture
  letterboxes on that wash. Two or more are `object-cover` squares, packed as large as they fit and
  centered when they do not fill the frame. The cell floor is 72px so a long run can add rows
  without the squares becoming unreadably small. Past that floor the frame scrolls inside the same
  box. The viewer belongs to a grid only. The grip stays on the first picture. Dragging that grip
  moves only that node, which can split the group. Dragging a cell moves that picture within the
  run. `next/image` does not render `blob:` previews, so the frame uses `img`.
- **Editing controls stay off in preview.** Remove and Add use `Button` `variant="ghost"`
  `size="icon"` `rounded-full` with `bg-background/80`. Remove sits at the top end of a single
  picture and of each cell. A cell under 120px gets a 24px remove button with a 14px icon, so the
  36px icon button does not cover half of a 72px square. Add sits at the bottom end of the frame and
  appends the chosen files after that run, in picker order. Files that are not images are skipped.
  One picture left in a group becomes the landscape frame. The last picture removed leaves no frame.
  A drag does not open the viewer. A drag that ends without a move, cancelled or dropped back on its
  own cell, does not re-render the grid, so `dragend` clears the click guard on the next tick and
  the next click opens the viewer. Preview keeps the frames and the viewer.
- **Header chrome uses `Button`.** The mode control is a local inset track, because shadcn Toggle
  Group is a row of separate buttons and Radio Group is a circle list. The track is `bg-muted/40`
  with a 1px border and 4px of padding, lighter than a solid muted fill. The active option is
  `variant="default"` `size="lg"` (40px). The inactive option is `variant="ghost"`. The border sits
  outside that padding, so the track is 50px tall. Preview, Edit, and Save draft are
  `variant="ghost"` at 44px (`h-11`), with an eye only on Preview. Save draft has no resting fill;
  the ghost variant supplies the hover fill. Next and Post are `variant="default"` at that same
  44px, and Next has a trailing arrow.
- **The format pill is 50px, and the header sticks with it.** Each control is `ToolbarButton`
  `size="default"` (36px), one step under the 40px Article segment. Icons stay 16px, the same size
  as the eye on Preview. The capsule is `px-2.5 py-1.5` and a 1px border, so `6 + 36 + 6 + 2 = 50`.
  Its fill is `bg-muted/30`, a light wash on the page color. Groups use a 2px gap, and
  `justify-between` spreads those groups across the capsule. The rules are 20px tall with 8px on
  either side. Outdent comes before indent. The mode track is 50px, so the 44px header buttons sit
  11px above the header’s bottom edge, and the toolbar row adds `pt-3.5` (14px) inside the sticky
  band. That leaves 25px between those buttons and the pill while the page scrolls. The header is
  `sticky` at the top of the window with `bg-background`, and it publishes its height so the pill
  sticks against its bottom on the wide layout, where the window scrolls. Below `xl` the editor
  column scrolls and the pill already sits outside that scroller. Preview and Post omit the row. The
  shared button variants are unchanged.
- **The title is one step larger than the body.** Title is
  `text-5xl font-extrabold tracking-tighter`. Subtitle stays `text-lg` and uses `font-medium` at 70%
  foreground, so it sits between the title and the body.
- **The outline reads the primary editor.** Plate only hands a sibling the unfocused editor when
  that editor is `primary`, so the article `Plate` sets `primary`. The outline subscribes to the
  value and selection versions. Plate’s tracked value and selection selectors read `editor.children`
  before that editor exists and throw. The heading list debounces the value version by 200ms, then
  reads `editor.children`. The active row does not wait. It is the last top-level heading whose
  block index is less than or equal to the caret’s block, which keeps the heading active through the
  section under it. A path-prefix check would light the row only while the caret sits inside the
  heading itself. Clicking a row selects the start of that heading and scrolls that heading into
  view, just below the sticky header and toolbar. `scrollIntoView` is not used. The editor sets
  `overflow-x: hidden`, so its vertical overflow computes to `auto`, and `scrollIntoView` scrolls
  that box. The box is as tall as its text, so the page does not move. The click scrolls the
  ancestor that can actually scroll, or the window when none can. Preview keeps the panel. The
  editor is read-only there, and the same select still moves the caret.
- **Change shares the chip’s menu.** One list supplies both triggers, including the `115k members`
  label on Maths & Science. The posting row hides that count. Joined does not send a request.
  Guidelines are placeholder copy keyed by slug, hidden until a space is chosen.
- **One function decides the chosen space.** `resolveChosenSpace` in
  [`chosen-space.ts`](../../apps/www/src/compositions/editor/chosen-space.ts) takes the draft's id,
  the list, and its state. No id is none. An id the list holds is chosen. An id while the list loads
  is pending, and the chip reads “Loading space…” rather than “Choose a space”, which would be
  false. An id a loaded (or failed) list does not hold is none, so a draft that names a removed
  space asks for a space again. The chip, the posting row, the guidelines, the checklist, the feed
  card, and the publish check all use it.
- **The create aside is wider than the home one.** The shared layout still defaults the right-hand
  slot to `w-64`. Create passes `contextClassName` so the article panel is `w-100` (400px). The
  writing column already shrinks, and the home page’s Popular list stays at the default width.
- **The panel uses the article frame’s colors.** Change is `text-cyan-600` and `dark:text-cyan-300`
  (`#67e8f9` on the dark frame). The link variant keeps the hover underline and adds no resting
  fill. The check is `text-emerald-400` (`#34d399`). The pill border is `border-primary`, which is
  `#e4e4e7` in dark mode, with no fill. The space mark is 48px at `bg-foreground/10`. The guidelines
  block is `rounded-2xl bg-muted/30`, a lighter wash than the code block’s `bg-muted/50`, not the
  bordered card. Outline rows are ghost buttons. A straight `w-0.5` rail sits flush with the
  heading. It is `bg-foreground/15` for the list, and the active row covers its own segment with
  `bg-foreground`. A left border is not used: the ghost button is `rounded-md`, so `border-l` bends
  into a curve. Section labels are `text-sm` and sit flush left. The stack is 16px under the label,
  20px before the card, then 40px before Outline and before Drafts.

## Limits

There is no `localStorage` save; saving, and the recovery copy this browser keeps, are described in
[Drafts](drafts.md). The cover and the body's images are saved once their uploads are ready; until a
new cover has finished uploading, the saved draft keeps the old one. A new draft's images ask for
its first save and wait for it. There is no alt text and no caption. Image in the menus does nothing
in a draft that cannot take images. A single picture does not open the viewer. The grip on a group
moves only the first picture. Cell drag reorders within the group. Tables, toggles, callouts,
columns, a table of contents, embeds, dates, and AI are not offered. Post does not show the format
pill. The short-post composer is documented in [Short post](short-post.md). The publish step is
documented in [Publish](publish.md). Space guidelines and Joined are not membership records. The
panel is hidden below `xl`, and there is no bottom sheet. On `/create` the phone bar has Cancel and
Next, or Cancel and Post, and leaves out the mode choice, the word count, Preview, and Save draft.
On `/create/publish` it is Back and Publish. The format pill does not dock above the keyboard. The
link box ignores an address without a scheme (`example.com`) and says nothing: Plate's default
`isUrl` refuses it, and `link-kit.tsx` sets no `transformInput` (follow-up: “bug: the link box
ignores an address without a scheme and says nothing”).

A pasted fragment from another editor keeps every node that is not an image as it came, with its
type and properties (`keepableFragment` in `image-paste.ts`): a block the article editor does not
register stays in the body, drawn as plain text or as an empty line, and publish refuses it
(`body-unsupported-block`) (follow-up: “bug: a pasted fragment keeps blocks and properties the
editor does not have”). On a long article (400 paragraphs), opening it and Use the saved copy were
seen in Chrome to block the page for up to 1.5 s, and the first keystroke after for 0.75 s. No bound
is set (follow-up: “chore: measure and bound the editor's long tasks on a long article”).

The sign-in check runs when a request loads the page or a navigation enters `/create` from outside
it. Next does not render a layout again when the visitor moves between the routes under it, so a
session that ends during a visit is noticed only by the next save or the next full load. When the
layout refuses, the pages and slots under `create/` still run on the server, and their output is in
the 401 response. A page or slot that reads data on the server must check the session in that read.
A `create/loading.tsx` would start streaming before the check runs, and the 401 would then be sent
with status 200. The pages' metadata is resolved on every navigation, so after a session ends during
a visit, moving to another route under `/create` shows the editor with the tab title "Sign in needed
— Huxtrix".

A production build run outside Vercel (`next start`) needs `AUTH_TRUST_HOST=true` or `AUTH_URL`.
Without either, Auth.js rejects the host, `auth()` returns null for everyone, and `/create` answers
401 even to a signed-in author.
