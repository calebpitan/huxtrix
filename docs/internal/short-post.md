# Short post

## Purpose

Post mode on `/create` is a compact composer. Confirming Post publishes from this page and opens the
post. It does not open the publish step.

## Implementation

[`creator.tsx`](../../apps/www/src/app/create/creator.tsx) renders
[`PostComposer`](../../apps/www/src/app/create/post-composer/composer.tsx) when `draft.type` is
`post`, and the article editor otherwise. The header stays in the `max-w-4xl` column. The composer
is a `max-w-xl` stack under it: the writing card, then the convert control.

The card is [`card.tsx`](../../apps/www/src/app/create/post-composer/card.tsx). The header is the
signed-in user’s avatar and name, from
[`useSignedInAuthor`](../../apps/www/src/app/create/signed-in-author.ts), and the existing space
chip. The name is `previewAuthorName`: first name, then username. The avatar is `user.avatar`. When
it is empty, the letters are `previewAuthorInitials`: the first letter of the first name and the
first letter of the last name.

[`plate.tsx`](../../apps/www/src/app/create/post-composer/plate.tsx) is the Plate editor: a
paragraph, the inline `code` mark, and the article editor’s link kit. It does not mount the article
toolbar. `readOnly` follows `mode === 'preview'`. Enter and Shift+Enter insert a newline in that
paragraph. A paste of several blocks is flattened into the paragraph, and link nodes and code marks
are kept. [`field.tsx`](../../apps/www/src/app/create/post-composer/field.tsx) is the editable
inside that editor.

[`body.ts`](../../apps/www/src/app/create/post-composer/body.ts) reads and writes `draft.body` as
one Plate paragraph, the same JSON string the article editor stores. An empty paragraph is stored as
`''`. The editor shows the first paragraph that has text. Opening Post does not replace `body` until
that text changes.

[`count.tsx`](../../apps/www/src/app/create/post-composer/count.tsx) is an SVG ring and
`used / 280`. `used` is [`graphemeCount`](../../apps/www/src/compositions/editor/draft-text.ts) on
the editor’s plain text. `Intl.Segmenter` uses `{ granularity: 'grapheme' }`. Past 280 the ring and
the numbers use the destructive color, and the ring stays full. Post stays enabled. The count is a
fixed box as wide as the ring plus `280 / 280`. The visible label is placed inside that box, so
typing cannot change its width. The count uses the mono face.

[`actions.tsx`](../../apps/www/src/app/create/post-composer/actions.tsx) is image, code, and link.
Those buttons hide while the text is read-only. Code toggles the `code` mark. Link opens the
existing floating link editor. Both use `Button`.
[`image-button.tsx`](../../apps/www/src/app/create/post-composer/image-button.tsx) appends session
`blob:` URLs on `draft.media`, up to 10. The file input accepts several images at once, in picker
order. Files that are not images are skipped, and files past 10 are ignored. At 10 the button is
disabled. [`image-preview.tsx`](../../apps/www/src/app/create/post-composer/image-preview.tsx) shows
them through [`PostMediaGallery`](../../apps/www/src/compositions/card/PostMediaGallery.tsx). One
image is full width at 4:3. Two to four sit in a two-column grid of squares. Five or more scroll
sideways: each slide is about three quarters of the width, at 4:3, and snaps to its start. While
editing, each image has a remove control that revokes that blob. Nothing is uploaded.

[`turn-into-article.tsx`](../../apps/www/src/app/create/post-composer/turn-into-article.tsx) sets
`type` to `article` and sets `body` to that paragraph followed by one `img` node per gallery URL.
Those nodes follow each other, so the article draws them as one grid. See
[Article editor](article-editor.md). It then sets `media` to `[]` and does not revoke those URLs,
because the body still uses them. Title, subtitle, space, tags, cover, visibility, rewards, and
`scheduledAt` stay.

[`@sidebar/page.tsx`](../../apps/www/src/app/create/@sidebar/page.tsx) renders
[`PostContextPanel`](../../apps/www/src/app/create/post-context/panel.tsx) for a post. From `xl`,
that panel stacks [`InTheFeed`](../../apps/www/src/app/create/post-context/in-the-feed.tsx), the
existing Posting to row, and the existing space guidelines. In the feed is a Preview button that
calls `toggleMode`, then [`FeedPreviewCard`](../../apps/www/src/compositions/card/FeedPreview.tsx).
The excerpt is `draftExcerpt`: the subtitle when it has text, otherwise the post paragraph. The card
receives `draft.media` and uses the same gallery when that list has items. The aside stays hidden
below `xl`.

The header is still Save draft and Post. Post calls `requestPublish()`, the one publish of the
create layout (see [Publish](publish.md), "Publishing from the app"), and does not route to
`/create/publish`. Below `lg`, the top bar is still Cancel and Post, the same publish. Publish
writes nothing to the body: what the composer typed is already in the session when the press comes.
A body that is more than the composer's one paragraph (an article switched to Post and not typed in)
is refused as `post-body-not-short`. A problem with the body shows under the composer, which is
`aria-invalid` and takes focus; the others show in the summary under the header. While publishing,
the composer is read-only. After a success the page replaces to the post.

## Decisions

- **Avatar letters come from the first and last name.** The name shown on the card is still the
  first name, then the username. The letters in an empty avatar are the first letter of each name.
  When one of those names is missing, the letters are the first two characters of the name that is
  shown.
- **The author query does not force sign-in.** `useSession({ required: true })` leaves Create for
  the sign-in page when the session is missing. This page already renders without that redirect. The
  name and avatar stay empty until the session is known.
- **The post is one paragraph in `draft.body`.** The article editor already stores Plate JSON in
  that field, so turning the post into an article does not need a second format. The composer writes
  a single `p`, including code marks and link nodes.
- **Opening Post does not rewrite the body.** The editor shows the first paragraph that has text.
  `body` changes when that text changes, or when Turn this into an article is used. The header’s
  Article control still only sets `type`, so an article that was not edited in the composer comes
  back intact.
- **Enter stays in the paragraph.** A new block would make the stored body more than one paragraph.
  Enter and Shift+Enter insert a newline. A pasted fragment of blocks is flattened into inline
  nodes, with a newline between blocks. Link nodes and code marks are copied through. Other block
  types become their text.
- **The count is graphemes of the visible text.** `Intl.Segmenter` with
  `{ granularity: 'grapheme' }` counts an emoji and an accented character as one. A URL counts in
  full. The ring reads the editor, so it matches the paragraph on screen before `body` is rewritten.
  At or under 280 the ring is cyan and the numbers are muted. Past 280 both use the destructive
  color, the ring stays full, and Post still opens the confirmation.
- **The count is a fixed-width box.** The ring is the leading item in an end-aligned row, so a wider
  label slides it. A minimum width on the number still lets the row grow. The box is as wide as the
  ring plus `280 / 280`, and the visible label is placed inside it, so the width stays that size
  while typing. The count uses the mono face because the loaded DM Sans face keeps proportional
  digits.
- **Post images are a gallery.** `draft.media` holds up to 10 session object URLs. `coverUrl` stays
  the article cover. The file input can add several images, and each one is appended. `next/image`
  does not render `blob:` URLs, so the gallery uses `img`, as the feed preview does. Nothing is
  uploaded.
- **Five or more images scroll.** One image matches the home card: full width, 4:3. Two to four
  match its two-column grid of squares, so three images leave the last cell empty. Past four, a
  taller grid would keep growing, so the row scrolls sideways and snaps. Each slide is about three
  quarters of the width, which leaves the next image in view.
- **Turning a post into an article puts the gallery in the body.** The paragraph stays first. Each
  URL becomes an `img` node after it, and those adjacent nodes render as one grid. `media` is
  cleared and those blob URLs are not revoked. `coverUrl` is unchanged. Switching back to Post still
  shows the paragraph. The image nodes stay in `body` until the post text changes, and that edit
  stores only the paragraph.
- **Code is the inline mark.** The article code block is a different node, and this composer does
  not include it. The code button toggles the same `code` mark the article toolbar uses. The link
  button uses the link kit’s floating editor. Neither mounts the article toolbar.
- **Preview lives on the aside.** The post header has no Preview button. The aside control toggles
  the same `mode`, and the composer text becomes read-only. The label is Preview, and Edit while
  previewing. Image, code, and link hide in that state. The count stays.
- **The excerpt follows the feed helper.** A subtitle that has text wins. Otherwise the card shows
  the post paragraph. An empty title leaves that text as the body of the card.

## Limits

The post saves itself as an article does (see [Drafts](drafts.md), "Autosave"); its header shows a
status only when its save failed, is offline or stopped. There is no upload or alt text. A post
holds at most 10 images. URLs are not shortened. The composer has no headings, lists, or code
blocks, and it does not mount the article toolbar. The pictures are not saved with the draft, so a
published post has none until #76 (uploads), and a post of pictures alone is refused by the server
as empty. The aside, including Preview, is hidden below `xl`. The phone bar is Cancel and Post.
Returning to Post and editing the paragraph drops the image nodes that were written into the article
body.
