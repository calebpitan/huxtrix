import { Bell, Bookmark, Gift, House, Settings } from 'lucide-react'

import { AppSidebarProps } from '@/compositions/sidebar/AppSidebar'

export const sidebarItems: AppSidebarProps['items'] = [
  {
    icon: <House />,
    label: 'Home',
    title: 'Home',
    link: '/',
  },
  {
    icon: <Bookmark />,
    label: 'Bookmarks',
    title: 'Bookmarks',
    link: '/bookmarks',
  },
  {
    icon: <Gift />,
    label: 'Rewards',
    title: 'Rewards',
    link: '/rewards',
  },
  {
    icon: <Bell />,
    label: 'Notifications',
    title: 'Notifications',
    link: '/notifications',
  },
  {
    icon: <Settings />,
    label: 'Settings',
    title: 'Settings',
    link: '/settings',
  },
]
