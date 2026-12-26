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

[`body.ts`](../../apps/www/src/app/create/post-composer/body.ts) reads and writes `draft.body`, the
same JSON string the article editor stores. The composer shows one paragraph: the first that has
text, else the first (`shownParagraphIndex`, read once when it opens, so emptying that paragraph
never moves it onto another). An edit replaces that node and keeps every other node of the body, in
order and unchanged (`serializePostBody`); a body with no paragraph gets one first. A body with no
text and no image is stored as `''`. Opening Post does not replace `body` until that text changes.

[`count.tsx`](../../apps/www/src/app/create/post-composer/count.tsx) is an SVG ring and
`used / 280`. `used` is [`graphemeCount`](../../apps/www/src/compositions/editor/draft-text.ts) on
the editor’s plain text. `Intl.Segmenter` uses `{ granularity: 'grapheme' }`. Past 280 the ring and
the numbers use the destructive color, and the ring stays full. Post stays enabled. The count is a
fixed box as wide as the ring plus `280 / 280`. The visible label is placed inside that box, so
typing cannot change its width. The count uses the mono face.

[`actions.tsx`](../../apps/www/src/app/create/post-composer/actions.tsx) is image, code, and link.
Those buttons hide while the text is read-only. Code toggles the `code` mark. Link opens the
existing floating link editor. Both use `Button`.
[`image-button.tsx`](../../apps/www/src/app/create/post-composer/image-button.tsx) uploads each
picked file and appends its `{ uploadId }` to `draft.media`, up to `MEDIA_LIMIT` (10). The file
input takes several images at once, in picker order, and offers only the types the server takes. A
file that is not an image is still added and fails at the browser's check, with Remove. Files past
10 are not uploaded, and a note says how many; the gallery's live region says it, and each image's
failure, once. Images still uploading, and failed ones not removed, count toward the 10. At 10 the
button is disabled. A draft whose body could not be opened shows no button.
[`image-preview.tsx`](../../apps/www/src/app/create/post-composer/image-preview.tsx) shows them
through [`PostMediaGallery`](../../apps/www/src/compositions/card/PostMediaGallery.tsx). One image
is full width at 4:3. Two to four sit in a two-column grid of squares. Five or more scroll sideways:
each slide is about three quarters of the width, at 4:3, and snaps to its start. Each tile draws its
preview, then the stored image, with
[`ImageStatus`](../../apps/www/src/components/images/ImageStatus.tsx) over it ("image N" in its bar
and buttons). While editing, each image has a "Remove image N" control: it cancels the upload the
gallery no longer shows and moves focus to the next Remove. Retry moves focus to that image's
Remove. See [Image uploads](uploads.md#the-editors-uploads).

[`turn-into-article.tsx`](../../apps/www/src/app/create/post-composer/turn-into-article.tsx) sets
`type` to `article` and sets `body` to every node of the body, then one image node per gallery
reference (`{ type: 'img', assetId }` or `{ type: 'img', uploadId }`, no address), in gallery order.
Those nodes follow each other, so the article draws them as one grid. See
[Article editor](article-editor.md). It then sets `media` to `[]`. An upload still in flight goes on
and resolves in the body: the node keeps its `uploadId`, and the session resolves it. Title,
subtitle, space, tags, cover, visibility, rewards, and `scheduledAt` stay. Nothing moves the other
way: the header's Post control only sets `type`, and an article's images stay where they are in its
body.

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
- **Post images are a gallery.** `draft.media` holds up to 10 references, never addresses. `cover`
  stays the article cover. The file input can add several images, and each one is appended.
  `next/image` does not render a preview, so the gallery uses `img`, as the feed preview does.
- **Five or more images scroll.** One image matches the home card: full width, 4:3. Two to four
  match its two-column grid of squares, so three images leave the last cell empty. Past four, a
  taller grid would keep growing, so the row scrolls sideways and snaps. Each slide is about three
  quarters of the width, which leaves the next image in view.
- **Turning a post into an article puts the gallery in the body.** The body's nodes stay as they are
  and first. Each reference becomes an image node after them, and those adjacent nodes render as one
  grid. `media` is cleared. `cover` is unchanged. Switching back to Post shows the paragraph, and
  editing it keeps every other node: an article toggled to Post and back loses nothing. Publish
  writes nothing to the body either, so a post whose body is more than the one paragraph is refused
  (`post-body-not-short`, by the local check and by the server) until the author switches back to
  Article.
- **Post and Article are one-way.** Turning an article back into a post moves nothing from the body
  into the gallery: an article's images sit between its paragraphs, and a round trip would move them
  to the end.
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
status only when its save failed, is offline or stopped. There is no alt text. The gallery is saved
as the asset ids of its stored images and ready uploads (see [Drafts](drafts.md), "What a save
carries"); a new draft's images wait for its first save, which they ask for. Publish waits for the
uploads first, so a post of pictures alone publishes with its pictures. A post holds at most 10
images. URLs are not shortened. The composer has no headings, lists, or code blocks, and it does not
mount the article toolbar. The aside, including Preview, is hidden below `xl`. The phone bar is
Cancel and Post. An article's images do not move into a post's gallery; editing the paragraph keeps
every other node of the body.

- An article switched to Post is refused at publish while its body holds more than the composer's
  one paragraph (`post-body-not-short`), and nothing is dropped. Posting that one paragraph, after a
  confirmation that names what is left out, is deferred (follow-up: “feat: post one paragraph of a
  longer draft as a short post”).
- The top bar's Post/Article switch does not move a post's pictures into the article, as "Turn this
  into an article" does: they are hidden, and publish says how to bring them along
  (`article-has-gallery`) (follow-up: “feat: the Post/Article switch brings a post's pictures into
  the article”).
- A post over 280 characters is saved like any draft and refused only at publish (`post-too-long`):
  the draft save does not check `POST_GRAPHEME_LIMIT`. Refusing it at save is the owner's question
  (follow-up: “feat: refuse a short post over 280 characters when it is saved”).
