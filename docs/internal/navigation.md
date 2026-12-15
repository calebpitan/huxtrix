# Navigation

## Purpose

The bottom bar is the app's primary navigation: Home, Bookmarks, Create, Search, and the person's
profile. It is the only navigation below `lg`; from `lg` up the sidebar sits beside it.

## Implementation

- `apps/www/src/compositions/data/nav-items.tsx` holds the items and builds them for a request.
  - `navItems` lists the five items in order. Each has a `kind`, an `href`, a `label` (the link's
    accessible name), and an `icon`.
  - `kind` is `tab` for an icon link (Home, Bookmarks, Search), `action` for the Create pill, and
    `avatar` for the profile slot.
  - `getNavItems(user, { pageUrl })` resolves the profile `href`: `/<username>` for a signed-in
    person with a username, `/profile/edit` for one without, and the sign-in page with a
    `callbackUrl` of the current page's path and query when signed out. It passes the path, not the
    full URL, because `/signin` accepts only a path on this site. It also attaches `avatar` to the
    `avatar` item: `{ image, initials }` from the user, or `null` when signed out.
  - The user it reads is `NavUser`: `username`, and optionally `avatar` and `names.first` /
    `names.last`. The tRPC `user.getByID` result, which `getSessionUser` returns, fits it as is.
    Initials come from `previewAuthorInitials` in `compositions/card/preview.ts`, the same rule the
    composer preview uses.
- `apps/www/src/compositions/layout/PageAppBar.tsx` loads the session user and the page URL on the
  server, calls `getNavItems`, and passes the items to `PageBottomBar`.
- `apps/www/src/compositions/layout/PageBottomBar.tsx` portals `BottomBarItems` into the `bottombar`
  slot in `RootLayout` (hidden at `lg` only) and the `bottombar-lg` slot in `PageLayout` (shown at
  `lg` only, inside the main column). Only pages that render `PageAppBar` get the bar.
- `apps/www/src/compositions/appbar/BottomBarItems.tsx` (client) renders the list. Its cva holds
  every class: the bar surface, the 48px tap targets, the 22px icons, the pill, and the avatar.
  - A `tab` is a `Link` with only its icon. It is `text-foreground` when its `href` is the current
    pathname (`usePathname`), `text-foreground/50` otherwise, and carries `aria-current="page"` when
    active.
  - The `action` item is `<Button asChild size="lg" className="rounded-full">` around the `Link`, so
    the pill takes the primary button's colours, hover, and focus ring.
  - The `avatar` item renders `@/components/ui/avatar` at 28px with a 1.5px `border-foreground/20`,
    and `border-foreground` when the profile page is open. The fallback shows the initials on
    `bg-foreground/15`. With no `avatar` (signed out) it renders its `icon`, lucide `User`, like a
    `tab`.
- From `md` up the list becomes a floating pill: centred, rounded, with a gap between items instead
  of equal columns.
- The Home icon, here and in `compositions/data/sidebar-items.tsx`, is the app's own `HomeIcon`
  (`components/icons/HomeIcon.tsx`).

## Decisions

- **Icon-only.** The bar shows no text labels. Each link keeps an `aria-label` (Home, Bookmarks,
  Create new hack, Search, Profile), so screen readers still name it. The icons grew from 20px to
  22px, and each link is 48px tall to keep the tap target.
- **Item kinds, not label checks.** The component and `getNavItems` branch on `kind`. Renaming an
  item's label no longer changes how it renders or where it links.
- **Create is a pill.** Writing is the main action, so it is the one filled control in the bar. It
  uses the default `Button` at `size="lg"` (54x40) rather than a hand-sized element; the design drew
  it at 56x38.
- **The profile slot shows the avatar.** A picture of the person is easier to find than a generic
  icon. The active state cannot change its colour, so its border goes to full strength instead.
  Signed out, there is no avatar to show, and the generic `User` icon stands in.
- **The border sits inside the 28px.** The design draws the avatar's outline as a border within its
  28px circle, so the component uses `border` rather than an outer `ring`, which would draw outside
  it.
- **Explore is removed, Bookmarks added.** Search covers finding content, and Bookmarks matches the
  sidebar's second item.
- **`getNavItems` takes a structural user.** It accepts anything with `username` and, optionally,
  `avatar` and `names`, so callers pass the tRPC user without mapping it, and a caller with only a
  username still compiles.

## Limits

- `/bookmarks` and `/search` have no route yet. Both links fall through to `/[username]`.
- The bar has no badge or unread count.
- Active state is an exact pathname match. A subpage, such as `/<username>/edit`, does not mark its
  parent item active.
- `isActive` from `getNavItems` is computed on the server and is not what the bar uses: the bar
  compares with `usePathname` so the active item follows client-side navigation.
