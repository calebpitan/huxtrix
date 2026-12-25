# Posts

## Purpose

A published post is read at `/<username>/<segment>`: an article at `/<username>/<slug>`, a short
post at `/<username>/<ID>`. This file covers how one is read, who may read it, how its body is drawn
safely, and what each refusal answers. A post is created by `post.publish` from a draft: a new id,
the draft's body as it was, and for an article a slug of the title and eight random characters; see
[Publish](publish.md). The tables are in [Drafts, posts, and assets](drafts.md).

## Implementation

### The route

- `apps/www/src/app/[username]/[segment]/page.tsx` is the page; `generateMetadata` is in the same
  file and builds its answer with `postMetadata` (`post-metadata.ts`).
- `post-route.ts` holds `readPostRoute(username, segment)`, the one read of a request. The params
  arrive percent-encoded; it decodes each and calls `readDecodedPostRoute`, which React's `cache`
  shares between the metadata, the page and `not-found.tsx`, so `post.get` runs at most once a
  request. Its outcomes: `post` (with the canonical and the requested address), `reserved`,
  `no-author`, `no-post`, `forbidden`. Any other failure is a `ServerCallError`, which holds nothing
  of the post.
- A reserved first segment (`isReservedPath`, `packages/content/src/reserved.ts`) or a name that can
  never be a username is answered with no call at all: the sidebar's links to pages that do not
  exist yet (`/bookmarks`, `/settings`, …) are prefetched on every view.
- The page answers before it renders anything, so the status is the response's: `forbidden()` (403),
  `notFound()` (404), or `permanentRedirect(canonical)` (308) when the requested address is not the
  post's one address. The post renders with `PostView` (`apps/www/src/compositions/post/`).
- `[segment]/not-found.tsx` reads the path through `readPathSegments`, then the same cached outcome:
  the page 404 for a reserved path, `ProfileNotFoundState` when the author is not found, and
  `PostNotFoundState` ("This post isn't here", with a link to the author's profile) otherwise.
- `/<username>/edit` stays the profile editor: Next matches the static segment first.

### Metadata

| Outcome    | Title                                                                             | Other                   |
| ---------- | --------------------------------------------------------------------------------- | ----------------------- |
| article    | `<title> — Huxtrix`                                                               | excerpt, canonical path |
| short post | `<author name>: “<first 60 characters>” — Huxtrix`, or `Post by <name> — Huxtrix` | excerpt, canonical path |
| no post    | `Post not found — Huxtrix`                                                        |                         |
| no author  | `Profile not found — Huxtrix`                                                     |                         |
| reserved   | `Page not found — Huxtrix` (`notFoundMetadata`)                                   |                         |
| forbidden  | `Private — Huxtrix` (`forbiddenMetadata`)                                         |                         |

A short post's title is computed from its text only for a viewer who may read it (`shortPostTitle`,
`packages/content/src/title.ts`). `alternates.canonical` is relative: the app has no `metadataBase`,
and Next writes it as the path.

### `post.get`

- `packages/trpc/src/server/routers/post/get.ts`, on `publicProcedure`: the viewer is the session's
  user, or nobody; never an id from the input. The input is `{ username, segment }`.
- `queryPublishedPost` (`packages/trpc/src/services/post/query.ts`), in order:
  1. The author, by the profile's lookup: `user-not-found` (`NOT_FOUND`) for a name that cannot be
     one (no query), nobody, or a deleted account. The author is checked before the segment.
  2. The segment: a possible slug, a ULID, or both (a lower-case ULID is tried as a slug, then as an
     id). Anything else is `post-not-found` with no query.
  3. One statement, `PostRepository.findPublished`, decides whether the post is there and whether
     this viewer may read it, and selects the body only when they may
     (`CASE WHEN <may read> THEN body END`). A slug match wins over an id match.
  4. On a refusal, `post-members-only` (`FORBIDDEN`) carries nothing of the post.
  5. Only then the tags (in the author's order), the post's ready images, and the body reduced by
     `readableBody`.
- `PostReadEntity` (`packages/trpc/src/entities/post.ts`) is the output schema, so a key added by
  mistake is stripped. `body` is `z.custom` and passes through; it is safe because the reducer
  builds every object afresh, which the fuzz test checks key by key.
- An image's address comes from the runtime's storage, as `asset.listForDraft` builds it. With no
  storage configured an image has no address and is drawn as unavailable.

### The read rule

`PostReadRule` in `packages/datasource/src/repositories/post.ts`:

- Published: `deleted_at IS NULL AND published_at <= now()`, on the database's clock, not the app's.
- May read: visibility `everyone`, or the viewer is the author. A members-only post (`space`) is
  readable by its author alone until spaces have members.

### The body: what a reader may see

`readableBody(body, bodyFormat, images)` (`packages/content/src/body/readable.ts`) reduces a stored
body to an allowlist of node types and keys (`types.ts`) before anything draws it. It never throws
for any JSON value, and it is iterative where the input could be deep.

- Marks: bold, italic, underline, strikethrough, code, subscript, superscript, highlight.
- Blocks: paragraphs, h1 to h3 (drawn one level down, so the page has one `<h1>`), quotes, rules,
  code blocks with a language the editor's picker offers, block and inline equations, classic and
  indent-style lists (an indent list becomes a classic one, so no stored string reaches a `style`),
  task lists, and images by `assetId` from the post's own ready assets.
- Links: `http`, `https` and `mailto` only, at most 2,048 characters, with any user name and
  password dropped. Anything else is drawn as its text. A link opens in a new tab with
  `rel="ugc nofollow noopener noreferrer"`.
- Suggestions are accepted: a suggested removal is dropped at every level (blocks, list items, lines
  in an item, inline elements, flattened text). Comments leave plain text.
- An unknown type is shown as its text. A body format the app does not know is `unreadable`, and the
  page says so.
- Everything recursive stops at `READABLE_MAX_DEPTH` (32), including a list straight inside a list;
  deeper text is collected without recursion.

The reader kit (`apps/www/src/compositions/post/post-reader-kit.tsx`, server only) draws with
Plate's static renderer. Equations go through `katexHtml`
(`apps/www/src/components/editor/static/katex-html.ts`, server only) with `trust: false`,
`strict: 'ignore'`, `maxSize: 20`, `maxExpand: 500` and `throwOnError: false`. The reader's KaTeX is
0.19.1, pinned exactly in `apps/www/package.json`, outside GHSA-238p-pmpm-9mq7; the editor keeps the
0.16.22 that `@platejs/math` pins.

## Decisions

- **One address per post, answered with a 308.** An article read by its id, and any post read by its
  lower-case id, moves for good to `Links.post({ username, type, id, slug })`. Search engines and
  shared links converge on one address, and `alternates.canonical` names it.
- **A slug, once published, is the address.** Nothing changes a published post's slug; a later
  ticket that lets an author edit one must keep the old address answering with a 308.
- **A slug never equals `edit`, and never looks like an id.** A slug only holds `[a-z0-9-]`
  (`ck_posts_slug_format`) and always ends in `-` and eight characters (`articleSlug`), so it is
  never an id in either case, nor `edit`, the profile editor's segment.
  `[username]/slug-segments.test.ts` walks the route folders for any other segment a slug could
  match.
- **Members-only is a 403, not a 404.** The reader learns the post exists and why they cannot see
  it, which the 403 page explains with Sign in or Switch account.
- **The read is shared, not repeated.** React's `cache` keys it by the decoded segments, so the
  not-found file, which reads the path from a header, lands on the same entry as the page.
- **Every budget is paid per view.** No cache in this release; see Limits.
- **A refusal is drawn in the browser, and that stays.** A `notFound()` or `forbidden()` thrown
  inside the page answers with the right status and `noindex`, but the HTML is Next's empty error
  document (`<html id="__next_error__">`), and the browser draws the 404 or 403 page from the data
  embedded in it. Only an address that matches no route gets its 404 body in the server's HTML.
  Since `[username]/[segment]` matches `/<reserved>/<anything>`, an address such as `/settings/nope`
  moved from the second kind to the first: it had a server-drawn body before this page and has none
  now. That is accepted. Do not wrap the page, or anything above it, in `Suspense` or add a
  `loading.tsx` to get the chrome into the HTML: the shell would be sent before the interrupt, and
  the 404 or 403 would answer 200.

## Limits

### Every budget is paid per view

Nothing about a drawn post is cached in this release: each page view reduces the stored body and
draws it again. The budgets in `packages/content/src/body/limits.ts` bound that cost. They are sized
so that one view stays cheap, and `readableBody` (`packages/content/src/body/readable.ts`) is the
one function that reduces a stored body to what is drawn, so its result is what a cache would hold
(follow-up: “chore: draw a published post's body once and serve it from a cache”).

- Drawing costs about 38 µs and 190 bytes of HTML a node. `READABLE_MAX_NODES` is 5,000: about 0.26
  s and 1 MB of HTML. At 20,000 nodes it was 0.8 s and 3.9 MB. A real 10,000-word article is about
  2,000 nodes.
- Equations: at most 200 (`EQUATION_MAX_COUNT`), 4,000 source characters each
  (`EQUATION_MAX_LENGTH`), 10,000 in one post (`EQUATION_MAX_POST`). KaTeX writes about 98 bytes of
  HTML a source character: 200 equations made 4.9 MB from 61 KB of source. `maxExpand` is 500, so a
  108-character macro bomb is a 275-byte error, not 90 KB of formula.
- Coloured code: at most 5,000 characters a block (`CODE_HIGHLIGHT_MAX_BLOCK`) and 10,000 a post
  (`CODE_HIGHLIGHT_MAX_POST`); past either, a block is drawn plain. Several grammars the picker
  offers are quadratic on simple repeated input. Measured with `lowlight.highlight` and
  `createLowlight(all)` on a quiet machine:

  | lang, input                        | 5,000 chars | 10,000    | 20,000        |
  | ---------------------------------- | ----------- | --------- | ------------- |
  | `livescript`, `_a` repeated        | 184 ms      | 721 ms    | 3,013 ms      |
  | `c`, `<<EOF\n` then `a\n` repeated | 127         | 496       | 2,018         |
  | `cpp` / `arduino`, same            | 120 / 127   | 470 / 472 | 1,921 / 1,922 |
  | `graphql`, `_a`                    | 93          | 381       | 1,580         |
  | `java`, `_a`                       | 84          | 328       | 1,376         |
  | `x86asm`, ` \n`                    | 74          | 281       | 1,111         |

  At the old budgets (20,000 a block, 50,000 a post) one `arduino` post took 4.5 s to colour. At the
  new ones the worst post found costs about 0.4 s. No test asserts on elapsed time.

### Not built in the first release

- **Editing a published post.** `drafts.post_id` (a foreign key to `posts`, set null when the post
  goes) is there for the draft an edit would be. Nothing writes it yet: the draft entity strips it
  from a save (`packages/trpc/src/entities/draft.ts`). An edit keeps the slug (see Decisions)
  (follow-up: “feat: edit a published post”).
- **Version history and revert.** A post is one row, so version 1 of every post can be backfilled
  from `posts`. It should ship together with editing (follow-up: “feat: keep a published post's
  versions and revert to one”).
- **Search.** `posts.body_text` is written at publish
  (`packages/trpc/src/usecases/post/publish.ts`), so an index can be backfilled. There is no index
  or search column yet (follow-up: “feat: search published posts”).
- **Unpublishing and deleting a post.** `posts.deleted_at` exists and the read rule already leaves a
  deleted post out. Removing a post's row would leave its draft and free its images for the cleanup
  (`fk_drafts_post_id_posts` and `fk_assets_post_id_posts` are set null). A soft delete (setting
  `deleted_at`) does neither: `drafts.post_id` and `assets.post_id` stay, so the images stay
  attached and the cleanup never takes them. Freeing them is part of the follow-up. Nothing in the
  app sets `deleted_at` (follow-up: “feat: unpublish or delete a published post”).
- **Export, feeds, and email.** HTML is what the post page draws from the stored JSON with Plate's
  static renderer, and `body_text` is the plain text. Markdown would need `@platejs/markdown`, which
  is not a dependency (follow-up: “feat: export a post and send new posts by feed and email”).
- **The designed post page.** The page is the simple one described above (follow-up: “feat: the
  designed post page”).
- **Posts on the home feed and on a profile.** A post is read through one module,
  `packages/trpc/src/services/post/query.ts`, which reads one post; a list query is the part still
  to build. The home feed still shows sample cards (follow-up: “feat: list published posts on the
  home feed and on a profile”).

### Other limits

- The username is exact case and has no `@`, as on the profile page: `/Ada/<slug>` and
  `/@ada/<slug>` are the profile 404. Profile and post pages share one author lookup (#77), which is
  where a case-insensitive lookup and a redirect to the canonical address would go (follow-up:
  “feat: open a profile or post address in any letter case or with a leading @”).
- The date is the UTC calendar day, so it can be a day off for a reader near midnight.
- The space is shown as text: there is no space page yet. Tags are text too.
- With no image storage configured (local development), every image is drawn as unavailable.
- The editor loads no KaTeX stylesheet of its own; only the post page imports one.
