# Profile

## Purpose

The profile page at `/<username>` shows one account: its name, avatar, summary, and social links,
beside that account's posts.

## Implementation

- `apps/www/src/app/[username]/page.tsx` is the route. It loads the account on the server, then
  renders `AnimatedProfileProvider` with the profile fields.
- `getUserByUsername` in `apps/www/src/lib/datasource/user.ts` fetches the account through the
  `user.getByUsername` tRPC procedure, with the in-process `caller`, so nothing is put in the query
  client the page dehydrates. It resolves to `null` when the procedure answers `NOT_FOUND`, and
  rejects on any other failure.
- `user.getByUsername` and `user.getByID` need no session. Each declares `PublicUserReadEntity`
  (`packages/trpc/src/entities/user.ts`) as its tRPC output schema: the id, the names, the username,
  the avatar, the summary, the social links, `createdAt`, and `updatedAt`. The output schema strips
  any other key. `UserReadEntity` is that shape plus the email address and the linked accounts.
  `packages/trpc/src/server/routers/user/get.test.ts` checks the body as sent, signed out and as
  another user, and `packages/trpc/src/entities/user.test.ts` checks the schema.
- When the account is `null`, the page calls `notFound()` before it renders anything, so the
  response status is 404, and `apps/www/src/app/[username]/not-found.tsx` renders the profile 404
  page (see [Error pages](error-pages.md)). `generateMetadata` returns the title
  `Profile not found — Huxtrix` for the same case.
- `apps/www/src/compositions/profile/AnimatedProvider.tsx` takes the resolved `Profile` as a prop
  and owns the scroll animation between the header and the sidebar. `Animated.tsx` registers the
  root and header refs from `AnimatedProfile`, and the anchor ref from `AnimatedProfileAnchor`,
  which also reads its `y` motion value from the provider.
- `apps/www/src/compositions/profile/ProfileEditor.tsx` is the form at `/<username>/edit`. Its Save
  and Reset buttons are enabled from react-hook-form's `formState.isDirty`.

## Decisions

- **A missing account is `null`, not an exception.** "No such user" is an expected answer for a URL
  anyone can type, so `getUserByUsername` turns only `NOT_FOUND` into `null`. Every other error
  still rejects and surfaces as a 500, so a real fault is not reported as a missing page.
- **The page awaits the account before rendering.** `notFound()` sets the 404 status only when it
  runs before the response starts streaming. The provider used to receive a promise and unwrap it
  with `use()`; a missing user then failed during render and returned a 500 (#41).

- **The editor's saved values become its defaults.** After a save, the form is reset to what was
  saved, so it reads as unchanged and Reset returns to the last save rather than to the values the
  page first loaded with. `isDirty` replaced a `watch` subscription and a `lodash.isequal` compare,
  which the React Compiler cannot memoize (#57).
- **The anchor registers itself.** `AnimatedProfile` used to `cloneElement` its child to pass it a
  ref and `y`. The anchor now gets both from the provider, so any child works and no props are
  injected.
- **A public user response holds no email address and no linked accounts.** The update procedures
  (`user.update`, `user.updateProfile`, `user.updateUsername`) are the only ones that return the
  email address, and they act on the signed-in caller alone: the user id comes from the session,
  never from the input (#64). The public shape is a named schema that the public queries use as
  their output schema, so a field added to the full entity does not reach a public response. A field
  added to `PublicUserReadEntity` is public by definition (#81).
- **A user id is public.** `user.getByUsername` returns it, and `user.getByID` stays open because
  server components call tRPC without a session. Nothing may authorize a request by an id the client
  sends.
- **One username rule, read one way only.** `isValidUsername` in
  [`packages/content/src/username.ts`](../../packages/content/src/username.ts) is the rule for the
  profile setup form, the profile editor, and `user.updateUsername`: at most 30 characters
  (`USERNAME_MAX_LENGTH`, checked first), then `USERNAME_PATTERN`, a letter followed by letters and
  digits in runs joined by single `_` or `.`. Each part of the pattern can match a character in only
  one way, so a near miss is refused in one pass. The pattern it replaced,
  `^[A-Za-z]+(?:[_.]?[A-Za-z0-9]+)*$`, accepted the same usernames but could split a run of letters
  in exponentially many ways: 28 letters and a `!` took 1.7 s through `user.updateUsername` (#85).
  `username.test.ts` checks that both patterns agree on every string of up to six characters over a
  small alphabet.
- **A reserved path is not a username.** The same three places refuse a name `isReservedPath`
  (`packages/content/src/reserved.ts`) accepts, in any case, with "That username is not available."
  (`USERNAME_NOT_AVAILABLE`). The author lookup never sends a reserved name to the database, so an
  account holding one could not be found at `/<username>`. The list holds the app's own pages, ones
  it will need, and the files a site serves at its root.
- **There is no `user.me` query yet.** Nothing in the app reads the email address. An account
  settings screen that shows it, or the linked sign-in methods, will need a query on
  `protectedProcedure`, and a server component can call that only once its tRPC calls carry the
  visitor's session.

## Limits

- Whatever a server component fetches through the shared request query client is sent to the browser
  of the visitor who asked for the page. `RootLayout` dehydrates the whole client into the page,
  pending queries included, whether or not a client component reads them. A server-side fetch must
  therefore use that visitor's identity, never a more privileged one, and must return nothing that
  visitor may not see.
- The username rule, the reserved names and the 30-character maximum are enforced in code only, not
  by a database check, and an account saved before them may break them. That is fine while the app
  is not live.
- `/<username>/edit` does not read the username from the URL. It renders the profile editor whatever
  username is in the path.
- The posts on the profile page are placeholder data from `compositions/data/latest-hacks`.
