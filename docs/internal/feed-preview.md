# Feed preview

## Purpose

The short-post panel and the publish step share a compact card in the shape of a feed post. The
short-post aside mounts it. The publish aside mounts it too. See [Publish](publish.md).

## Implementation

[`FeedPreviewCard`](../../apps/www/src/compositions/card/FeedPreview.tsx) is the compact card. The
header is a smaller avatar, `author.name`, and, when `space` is non-empty, that space. The middle
dot is drawn only when the name is non-empty too. The title renders only when it has text. The
excerpt is `summary`, with no lorem paragraph. A title makes that excerpt muted. An empty title, as
on a short post, makes the excerpt the body text. `media`, when it has items, uses
[`PostMediaGallery`](../../apps/www/src/compositions/card/PostMediaGallery.tsx): one image is full
width at 4:3, two to four sit in a two-column grid of squares, and five or more scroll sideways.
That gallery replaces `coverUrl`. `coverUrl` is one 16:9 image, used when `media` is empty or
absent. The card takes addresses: its callers resolve the draft's references first and pass only the
images that can be drawn now. An empty cover renders no image. The three action buttons use the same
classes as the home card and show no counts. The footer is `inert`. The overflow menu lists Share,
Copy link, and Report, and those items do nothing.

[`PostCard`](../../apps/www/src/compositions/card/Post.tsx) is only the home feed card: full-bleed,
the lorem paragraph after `summary`, and `media` through
[`PostImage`](../../apps/www/src/components/images/PostImage.tsx).
[`LatestHacks.tsx`](../../apps/www/src/compositions/section/LatestHacks.tsx) still renders it. It
does not take a space, a cover, or a preview flag.

[`preview.ts`](../../apps/www/src/compositions/card/preview.ts) is what the later screens import
alongside the card:

- `draftExcerpt` returns the trimmed subtitle when it is non-empty. Otherwise it returns the plain
  text of the first Plate `p` that has text, using `platePlainText` from
  [`draft-text.ts`](../../apps/www/src/compositions/editor/draft-text.ts).
- `previewAuthorName` returns the trimmed first name, then the trimmed username, then `''`.
- `previewAuthorInitials` returns the first letter of the first name and the first letter of the
  last name. When one of those is missing, it returns the first two characters of the remaining
  name, then of the username.
- `previewSpaceLabel` returns `null` when `spaceId` is null, and the id otherwise.

The preview card does not read the session. Callers pass `author.name` from `previewAuthorName`. An
empty avatar uses `author.initials` when the caller passes it, and otherwise the first two
characters of `author.name`.

## Decisions

- **The preview is its own component.** The home card and the compact card are different layouts. A
  `preview` flag on `PostCard` kept both in one return and made the feed props carry space and
  cover. `FeedPreviewCard` owns the compact card. `PostCard` stays the home card.
- **The cover is a plain image.** `coverUrl` is a preview made in this tab while the cover uploads,
  or the image host's address once it is ready. `PostImage` uses `next/image`, which does not render
  a preview. The preview uses `img`. The feed still uses `PostImage`. A short-post gallery uses the
  same `img`, for the same reason.
- **A gallery replaces the cover.** The short-post aside passes the gallery's drawable images. When
  that list has items, the card shows the gallery and leaves `coverUrl` out. The publish aside
  passes only `coverUrl`, so an article cover stays one 16:9 image.
- **Preview actions are inert without `disabled`.** `disabled` fades a button to half opacity. The
  footer uses `inert`, so Works for me, Bookmark, and Reward stay at full color and cannot be
  activated. Counts stay off the preview. The overflow items have no handlers.
- **The excerpt skips empty paragraphs.** Plate often stores an empty `p` before the text the person
  wrote. The first paragraph with text is the excerpt. Headings and other blocks are not. A subtitle
  that trims to something wins over the body. Empty or invalid JSON yields `''`.
- **The author is a first name, then a username.** The design’s sample name is not stored on the
  card. Space ids are already the display names, so the label is the id, and a null id omits the
  space segment. The middle dot is only the separator between a name and a space, so an empty name
  leaves the space with no leading dot.

## Limits

The card is mounted in the short-post aside and on the publish step. Nothing here removes the lorem
paragraph from the home feed. The overflow menu does not share, copy, report, or open a post. Counts
are not live.

- A long word with no spaces runs out of the card: the title and text have no `overflow-wrap`
  (follow-up: “bug: a long unbroken word runs out of the feed preview card”).
- The short-post aside passes the draft's title whatever its type (`post-context/in-the-feed.tsx`),
  so after an article is switched to Post the card still shows its title (follow-up: “bug: the feed
  preview shows the article's title after a switch to Post”).
