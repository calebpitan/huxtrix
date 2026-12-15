# Error pages

## Purpose

The pages a person sees when a request can't be served: a missing page or profile (404), a page they
may not see (403), a page that needs them to sign in (401), a server failure (500), a failure of the
root layout itself, and planned maintenance (503). Each one says what happened in plain words and
offers a way forward.

## Implementation

### Routes

| Status | File                                        | Rendered when                                                                                       |
| ------ | ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 404    | `apps/www/src/app/not-found.tsx`            | A path of two or more segments matches no route, or a page calls `notFound()` outside `[username]`. |
| 404    | `apps/www/src/app/[username]/not-found.tsx` | `[username]/page.tsx` calls `notFound()`: any one-segment path with no account behind it.           |
| 403    | `apps/www/src/app/forbidden.tsx`            | A page calls `forbidden()`.                                                                         |
| 401    | `apps/www/src/app/unauthorized.tsx`         | A page calls `unauthorized()`.                                                                      |
| 500    | `apps/www/src/app/error.tsx`                | A route segment throws while rendering.                                                             |
| 500    | `apps/www/src/app/global-error.tsx`         | The root layout itself throws.                                                                      |
| 503    | `apps/www/src/proxy.ts`                     | `MAINTENANCE_MODE` is on (see Maintenance).                                                         |

- `forbidden()` and `unauthorized()` need `experimental.authInterrupts` in
  `apps/www/next.config.ts`, which is on. No page calls them yet.
- `[username]/not-found.tsx` gets no params, so it reads the username from the first segment of the
  `x-pathname` header that `proxy.ts` sets. It URI-decodes it and drops a leading `@`. If decoding
  fails, the title falls back to "Nobody here goes by that name".
- `[username]` catches every one-segment path, including the app's own (`/search`, `/bookmarks`,
  `/settings`, …) until they have pages. `isReservedPath` in `apps/www/src/lib/reserved-paths.ts`
  lists those first segments, and for them `[username]/not-found.tsx` renders the page 404
  (`PageNotFoundState`) instead of "Nobody here goes by @search".
- The profile 404's title comes from the `generateMetadata` branch in `[username]/page.tsx`
  ("Profile not found — Huxtrix"). `global-error.tsx` can't export metadata, so it renders a
  `<title>`.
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

### Maintenance

- `apps/www/src/lib/maintenance/config.ts` reads `MAINTENANCE_MODE` (`true` or `1` turns it on) and
  `MAINTENANCE_UNTIL` (free text, such as `2:30 PM WAT`) from `process.env` on every request.
- When it is on, `proxy.ts` answers every matched request with `renderMaintenancePage` from
  `apps/www/src/lib/maintenance/page.ts`: a self-contained HTML document, status 503,
  `cache-control: no-store` and `retry-after: 300`. `/api/...`, `/_next/static`, `/_next/image` and
  the metadata files are outside the proxy's matcher, so they keep working. Files from `public/`
  (`/icons/…`, `/images/…`) go through the proxy and get the maintenance page too.
- The page has inline CSS built from the token values in `globals.css`, and follows the system's
  light or dark setting. The card-fan drawing is inline SVG in the same file. The "Back by …" pill
  appears only when `MAINTENANCE_UNTIL` is set; its value is HTML-escaped. "Check again" reloads the
  current URL.
- Both variables are in `apps/www/.env.example` and in `turbo.json`'s `globalEnv`, so `turbo dev`
  passes them through. Changing them takes a server restart.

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
- **Maintenance doesn't render React.** During maintenance the database, and with it the root
  layout's `auth()` and tRPC calls, may be down. So the proxy returns a static document that needs
  nothing from the app. That is also why its styles are inline values rather than Tailwind classes.
- **Sign-in comes back to the page.** The 403 and 401 pages send the current path and query as
  `callbackUrl` (`Links.signin`, `Links.signup`), now URL-encoded so a callback with two query
  parameters isn't cut at the `&`. `/signin` and `/signup` read it through `getSafeCallbackUrl`
  (`apps/www/src/lib/links.ts`), which accepts only a path on this site, and pass it to `SignIn` /
  `SignUp` as `redirectTo`. The bottom bar's signed-out Profile link benefits too.
- **The error files are sent with every page.** Next includes the root `not-found.tsx`,
  `forbidden.tsx` and `unauthorized.tsx` in the response of every route under them, not only when
  they are used, and loads their Client Components there. Because each one renders the app shell,
  that adds about 5 KB gzipped to every page (measured on `/` in dev). The shell was kept so these
  pages match the rest of the app; the alternative is a lighter page without the sidebar and bars.
- **The profile slot answers for app paths.** The app's own paths live in the same one-segment space
  as usernames, so `isReservedPath` keeps them from reading as missing people.

## Limits

- No page calls `forbidden()` or `unauthorized()` yet. Likely places: `[username]/edit` (401 signed
  out, 403 for someone else's profile) and `/create` (401 signed out).
- `/search` and `/bookmarks` have no routes yet, so "Find people", "Search Huxtrix", the Bookmarks
  tile and those bottom-bar tabs lead to the page 404.
- A one-segment typo that isn't in the reserved list (`/abuot`) shows the profile 404, since it
  could be a username.
- `isReservedPath` must grow with every new top-level route, and signup should refuse those names as
  usernames; it doesn't yet.
- When a page calls `notFound()`, `forbidden()` or `unauthorized()`, the server sends Next's error
  shell (`<html id="__next_error__">`) and the page renders in the browser. The status code and
  title are still correct. This also happens on `main` with Next's default 404 page, so it isn't
  caused by these pages; unmatched URLs render on the server normally.
- `error.tsx` can't fill the bottom bar itself: the items come from `PageAppBar`, which an error
  boundary can't render. When the error happens on first load the bar can be empty (seen in dev).
- The maintenance page loads DM Sans from Google Fonts and falls back to `system-ui` when that
  fails.
