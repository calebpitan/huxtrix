# Profile

## Purpose

The profile page at `/<username>` shows one account: its name, avatar, summary, and social links,
beside that account's posts.

## Implementation

- `apps/www/src/app/[username]/page.tsx` is the route. It loads the account on the server, then
  renders `AnimatedProfileProvider` with the profile fields.
- `getUserByUsername` in `apps/www/src/lib/datasource/user.ts` fetches the account through the
  `user.getByUsername` tRPC procedure. It resolves to `null` when the procedure answers `NOT_FOUND`,
  and rejects on any other failure.
- When the account is `null`, the page calls `notFound()` before it renders anything, so the
  response status is 404. `generateMetadata` returns the title `Profile Not Found` for the same
  case.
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

## Limits

- There is no `not-found.tsx` or `error.tsx` under `apps/www/src/app`. A missing profile shows the
  default Next.js 404 page.
- `/<username>/edit` does not read the username from the URL. It renders the profile editor whatever
  username is in the path.
- The posts on the profile page are placeholder data from `compositions/data/latest-hacks`.
