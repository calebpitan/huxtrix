import { ReactNode } from 'react'

import { Bookmark, Plus, Search, User } from 'lucide-react'

import { HomeIcon } from '@/components/icons/HomeIcon'
import { previewAuthorInitials } from '@/compositions/card/preview'
import { Links } from '@/lib/links'

/**
 * - `tab`: an icon link that turns full strength when its route is open.
 * - `action`: the Create pill.
 * - `avatar`: the profile slot; it shows the signed-in user's avatar, or `icon` when signed out.
 */
export type NavItemKind = 'tab' | 'action' | 'avatar'

export interface NavItem {
  kind: NavItemKind
  href: string
  /** The link's accessible name. The bar shows no text labels. */
  label: string
  icon: ReactNode
}

export interface NavAvatar {
  image: string | null
  initials: string
}

/** What the bar reads from the session user, such as the tRPC `user.getByID` result. */
export interface NavUser {
  username: string | null
  avatar?: string | null
  names?: { first?: string | null; last?: string | null }
}

interface GetNavItemsOptions {
  pageUrl: URL | null
  defaultItems?: Array<NavItem>
}

export const navItems: Array<NavItem> = [
  {
    kind: 'tab',
    href: '/',
    label: 'Home',
    icon: <HomeIcon />,
  },
  {
    kind: 'tab',
    href: '/bookmarks',
    label: 'Bookmarks',
    icon: <Bookmark />,
  },
  {
    kind: 'action',
    href: '/create',
    label: 'Create new hack',
    icon: <Plus strokeWidth={2.4} />,
  },
  {
    kind: 'tab',
    href: '/search',
    label: 'Search',
    icon: <Search />,
  },
  {
    kind: 'avatar',
    href: Links.signin(),
    label: 'Profile',
    icon: <User />,
  },
]

/** The avatar for a signed-in user: their picture and the initials shown when it is missing. */
export function getNavAvatar(user: NavUser | null): NavAvatar | null {
  if (!user) return null

  const initials = previewAuthorInitials({
    name: null,
    firstName: user.names?.first ?? null,
    lastName: user.names?.last ?? null,
    username: user.username,
  })

  return { image: user.avatar ?? null, initials }
}

export function getNavItems(user: NavUser | null, options: GetNavItemsOptions) {
  const { pageUrl, defaultItems = navItems } = options
  const avatar = getNavAvatar(user)

  const items = defaultItems
    .filter((item) => item.kind !== 'avatar' || user !== undefined)
    .map((item) => {
      const href =
        item.kind !== 'avatar'
          ? item.href
          : user
            ? user.username
              ? `/${user.username}`
              : Links.profile.edit
            : Links.signin(pageUrl ? pageUrl.pathname + pageUrl.search : undefined)
      const isActive = href === pageUrl?.pathname

      return { ...item, href, isActive, avatar: item.kind === 'avatar' ? avatar : null }
    })

  return items
}
