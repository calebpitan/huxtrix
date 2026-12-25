# Error pages

## Purpose

The pages a person sees when a request can't be served: a missing page or profile (404), a page they
may not see (403), a page that needs them to sign in (401), a server failure (500), a failure of the
root layout itself. Each one says what happened in plain words and offers a way forward.

## Implementation

### Routes

| Status | File                                        | Rendered when                                                                                       |
| ------ | ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 404    | `apps/www/src/app/not-found.tsx`            | A path of two or more segments matches no route, or a page calls `notFound()` outside `[username]`. |
| 404    | `apps/www/src/app/[username]/not-found.tsx` | `[username]/page.tsx` calls `notFound()`: any one-segment path with no account behind it.           |
| 403    | `apps/www/src/app/forbidden.tsx`            | A page calls `forbidden()`: the post page, for a members-only post the viewer may not read.         |
| 401    | `apps/www/src/app/unauthorized.tsx`         | A page or layout calls `unauthorized()`: `create/layout.tsx` for a signed-out visitor.              |
| 500    | `apps/www/src/app/error.tsx`                | A route segment throws while rendering.                                                             |
| 500    | `apps/www/src/app/global-error.tsx`         | The root layout itself throws.                                                                      |

- `apps/www/src/app/[username]/[segment]/not-found.tsx` renders when the post page calls
  `notFound()`: the page, profile or post 404, see [Posts](posts.md).
- `forbidden()` and `unauthorized()` need `experimental.authInterrupts` in
  `apps/www/next.config.ts`, which is on. `apps/www/src/app/create/layout.tsx` calls
  `unauthorized()` when there is no session, for `/create` and every route under it. The post page
  calls `forbidden()` for a members-only post (`routeRefusal` and `classifyRefusal` answer
  `FORBIDDEN` the same way).
- A not-found file gets no params, so `[username]/not-found.tsx` and
  `[username]/[segment]/not-found.tsx` read the path from the `x-pathname` header that `proxy.ts`
  sets, through `readPathSegments` (`apps/www/src/lib/path-segments.ts`): it splits the path on `/`
  first and then decodes each segment, so `%2F` stays inside its segment; a malformed escape is
  `''`. `ProfileNotFoundState` drops a leading `@`, and an empty name gives "Nobody here goes by
  that name".
- `[username]` catches every one-segment path, including the app's own (`/search`, `/bookmarks`,
  `/settings`, …) until they have pages. `isReservedPath` in `apps/www/src/lib/reserved-paths.ts`
  lists those first segments, and for them `[username]/not-found.tsx` renders the page 404
  (`PageNotFoundState`) instead of "Nobody here goes by @search".
- The profile 404's title comes from the `generateMetadata` branch in `[username]/page.tsx`
  ("Profile not found — Huxtrix", or "Page not found — Huxtrix" for a reserved path).
  `global-error.tsx` can't export metadata, so it renders a `<title>`.
- The 401 title lives once, as `unauthorizedMetadata` in
  `apps/www/src/compositions/error/metadata.ts`. `unauthorized.tsx` exports it, and the create pages
  return it from `generateMetadata` through `signedInMetadata`
  (`apps/www/src/app/create/sign-in.ts`) when no one is signed in.
- The page 404's title lives once too, as `notFoundMetadata` in the same file. `not-found.tsx`
  exports it. `/create/<id>` returns it, or `unauthorizedMetadata`, from `generateMetadata` when the
  page is refused, and calls `notFound()` or `unauthorized()` from the page and both slots, so each
  answer is one 404 or 401 page without the create chrome. See the draft route in
  [Drafts](drafts.md).
- A refused API call in a Server Component goes through `routeRefusal` or `classifyRefusal`
  (`apps/www/src/lib/trpc/refusal.ts`); any other failure is a `ServerCallError`, whose message is
  `API call failed: <code>` with no cause, so the 500 page and Next's log hold no text from the
  procedure. `getSessionUser`, which runs around every page, only ever throws the latter.
- `error.tsx` and `global-error.tsx` use the `retry` prop (stable since Next 16.3, recommended over
  `reset`). They show the error's `digest` to the person when there is one. `getErrorDigest` in
  `apps/www/src/lib/errors.ts` reads it from the `unknown` error.

### Shared pieces

- `apps/www/src/compositions/error/` (barrel `@/compositions/error`):
  - `ErrorState`: the centred column: illustration, eyebrow, `<h1>` title, description, an optional
    `status` line, the actions, and `children` below them. Below `sm` the actions stack at full
    width.
  - `ErrorPanel`: from `lg` up, the rounded `bg-muted/40` panel that fills the main column. Below
    `lg` there is no panel; the content is centred between the top bar and the bottom bar.
  - `ErrorPageLayout` (server): `PageLayout` + `PageAppBar` + `ErrorPanel`. The 404, 403 and 401
    pages use it. The right context column is hidden so the panel takes the whole main area.
  - `ErrorReference` (client): the error code with a copy button. It is a pill from `sm` up and a
    card below `sm`.
  - `ErrorShortcuts`: the "Or pick up somewhere else" tiles (Home, Bookmarks, Create), from `sm` up.
    The items are in `compositions/data/error-shortcuts.tsx`.
  - `SignInActions` (client): the 401 page's Sign in and Create account buttons, with the current
    path and query as `callbackUrl`.
  - `GoBackButton` (client): goes back in history, or to `fallbackHref` (`/`) when there is none.
  - `PageNotFoundState`: the "Poof! This page vanished" state, shared by the root 404 and the
    reserved-path case of the profile 404.
  - `StandaloneErrorLayout`: the wordmark header and a raised card, with no app shell. Only
    `global-error.tsx` uses it.
- `apps/www/src/components/illustrations/`: one SVG component per page (`VanishingHat`,
  `EmptySpotlight`, `VelvetRope`, `AdmitOneTicket`, `BackfiredTrick`, `ClosedCurtain`), plus the
  shared `Sparkle`, `TopHat` and `CurtainValance`. Every colour is a theme token (`fill-brand`,
  `stroke-foreground`, …), so they work in both themes.
- `apps/www/src/components/icons/HomeIcon.tsx`: the app's home icon, used on these pages, in the
  sidebar and in the bottom bar.

## Decisions

- **One shared state, one page per error.** Every page is `ErrorState` with its own illustration and
  copy. Changing the layout means changing one component, and adding an error means adding one file.
- **A stage-magic theme.** The illustrations and copy follow the "Hoax & Tricks" tagline. The status
  code sits in a small eyebrow, so the title can speak to the reader instead.
- **Buttons follow the repo's `Button`.** The designs drew 48px pill buttons. The pages use
  `size="lg"` (40px) with `rounded-full`, because the shared `Button` heights are not restyled per
  screen.
- **`error.tsx` composes the shell itself.** An error boundary is a client component, and
  `PageAppBar` is an async server component, so `error.tsx` renders `PageLayout`, `PageTopBar` and
  `ErrorPanel` directly. It imports by file path, not through the `@/compositions/error` barrel,
  because the barrel also exports the server-only `ErrorPageLayout`.
- **Sign-in comes back to the page.** The 403 and 401 pages send the current path and query as
  `callbackUrl` (`Links.signin`, `Links.signup`), now URL-encoded so a callback with two query
  parameters isn't cut at the `&`. `/signin` and `/signup` read it through `getSafeCallbackUrl`
  (`apps/www/src/lib/links.ts`), which accepts only a path on this site, and pass it to `SignIn` /
  `SignUp` as `redirectTo`. The bottom bar's signed-out Profile link benefits too. The switch links
  between the two pages ("Create account" on `/signin`, "Sign into your account" on `/signup`) pass
  `redirectTo` on with `Links.signup` and `Links.signin`, so going from one to the other keeps the
  way back.
- **The 401 page builds its links in the browser.** The error pages are sent with the page that came
  before them (see the next decision), so after a client navigation (the sidebar's Create link, for
  one) a callback built on the server would name the earlier page. `SignInActions`
  (`apps/www/src/compositions/error/SignInActions.tsx`) reads the current path and query with
  `useCallbackPath` (`apps/www/src/hooks/use-callback-path.ts`), which joins them with
  `getCallbackPath` in `apps/www/src/lib/links.ts`. The 403 page's actions do the same in
  `ForbiddenActions`: "Sign in" when no one is signed in, "Switch account" when someone is.
- **A page that may be refused returns the error's title itself.** The page's own metadata is
  resolved even when its layout calls `unauthorized()`, and the browser takes the title from it
  ("Create — Huxtrix" over "Sign in needed — Huxtrix"). Calling `unauthorized()` from a layout's
  `generateMetadata` instead was tried and leaves no title at all. So, as `[username]/page.tsx` does
  for the 404, the create pages choose the title in `generateMetadata`.
- **The error files are sent with every page.** Next includes the root `not-found.tsx`,
  `forbidden.tsx` and `unauthorized.tsx` in the response of every route under them, not only when
  they are used, and loads their Client Components there. Because each one renders the app shell,
  that adds about 5 KB gzipped to every page (measured on `/` in dev). The shell was kept so these
  pages match the rest of the app; the alternative is a lighter page without the sidebar and bars.
- **The profile slot answers for app paths.** The app's own paths live in the same one-segment space
  as usernames, so `isReservedPath` keeps them from reading as missing people.

## Limits

- `/search` and `/bookmarks` have no routes yet, so "Find people", "Search Huxtrix", the Bookmarks
  tile and those bottom-bar tabs lead to the page 404.
- A one-segment typo that isn't in the reserved list (`/abuot`) shows the profile 404, since it
  could be a username.
- `isReservedPath` must grow with every new top-level route. The profile forms and the API refuse
  those names as usernames (see [Profile](profile.md)).
- When a page calls `notFound()`, `forbidden()` or `unauthorized()`, the server sends Next's error
  shell (`<html id="__next_error__">`) and the page renders in the browser. The status code is still
  correct. The tab title is the error page's only when the refused page exports no title of its own
  or returns the error's title from `generateMetadata`: in the browser, the refused page's own title
  wins over the one in the error shell. This also happens on `main` with Next's default 404 page, so
  it isn't caused by these pages; unmatched URLs render on the server normally. The post page's 404
  and 403 arrive the same way, as an empty document the browser then draws. Rendering in the browser
  also makes React log a dev-only warning about the inline `<script>` that `next-themes` renders in
  `ThemeProvider`; the theme is still applied. Drawing a thrown 404, 401 or 403 page on the server
  is deferred: only an address that matches no route is drawn there, which is how Next sends an
  error a page throws while it renders (follow-up: “bug: a page that throws a 404, 401 or 403 is
  drawn in the browser, not on the server”).
- There is no maintenance (503) page. One served from the app would only work while the app is
  healthy, so it is planned at the edge instead (#60).
- `error.tsx` can't fill the bottom bar itself: the items come from `PageAppBar`, which an error
  boundary can't render. When the error happens on first load the bar can be empty (seen in dev).
