import {
  FlaskConical,
  Hammer,
  House,
  Laptop,
  type LucideIcon,
  Sprout,
  Utensils,
  Zap,
} from 'lucide-react'

export interface ChannelChoice {
  id: string
  name: string
  icon: LucideIcon
  members?: string
}

// Display strings copied from the home categories. This list is not a channel catalog.
export const channelChoices: ChannelChoice[] = [
  { id: 'Tech', name: 'Tech', icon: Laptop, members: '289k members' },
  { id: 'Food', name: 'Food', icon: Utensils, members: '142k members' },
  { id: 'DIY', name: 'DIY', icon: Hammer, members: '96k members' },
  { id: 'Productivity', name: 'Productivity', icon: Zap, members: '210k members' },
  { id: 'Home', name: 'Home', icon: House, members: '74k members' },
  { id: 'Life', name: 'Life', icon: Sprout, members: '188k members' },
  { id: 'Maths & Science', name: 'Maths & Science', icon: FlaskConical, members: '115k members' },
]

export function channelChoice(id: string | null) {
  if (!id) return undefined
  return channelChoices.find((choice) => choice.id === id)
}
