import { Bell, Bookmark, Gift, Settings } from 'lucide-react'

import { HomeIcon } from '@/components/icons/HomeIcon'
import { AppSidebarProps } from '@/compositions/sidebar/AppSidebar'

export const sidebarItems: AppSidebarProps['items'] = [
  {
    icon: <HomeIcon />,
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
