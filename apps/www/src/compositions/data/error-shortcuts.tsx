import { ReactNode } from 'react'

import { Bookmark, PenLine } from 'lucide-react'

import { HomeIcon } from '@/components/icons/HomeIcon'

export interface ErrorShortcut {
  href: string
  label: string
  description: string
  icon: ReactNode
  tone: 'brand' | 'highlight' | 'neutral'
}

export const errorShortcuts: Array<ErrorShortcut> = [
  {
    href: '/',
    label: 'Home',
    description: "See what's new",
    icon: <HomeIcon strokeWidth={1.9} />,
    tone: 'brand',
  },
  {
    href: '/bookmarks',
    label: 'Bookmarks',
    description: 'Posts you saved',
    icon: <Bookmark strokeWidth={1.9} />,
    tone: 'highlight',
  },
  {
    href: '/create',
    label: 'Create',
    description: 'Write something',
    icon: <PenLine strokeWidth={1.9} />,
    tone: 'neutral',
  },
]
