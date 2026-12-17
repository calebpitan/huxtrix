import {
  FlaskConical,
  Hammer,
  House,
  Laptop,
  type LucideIcon,
  Shapes,
  Sprout,
  Utensils,
  Zap,
} from 'lucide-react'

export interface SpacePresentation {
  icon: LucideIcon
  /** A fixed display string. Not a membership count: membership is not built (#79). */
  members?: string
}

/**
 * How the app draws a space, keyed by slug: the spaces table has no icon column, and member counts
 * are display strings until membership exists. This is not the list of spaces: that comes from
 * `space.list`, and a slug here with no row is never shown.
 */
const PRESENTATION: Partial<Record<string, SpacePresentation>> = {
  tech: { icon: Laptop, members: '289k members' },
  food: { icon: Utensils, members: '142k members' },
  diy: { icon: Hammer, members: '96k members' },
  productivity: { icon: Zap, members: '210k members' },
  home: { icon: House, members: '74k members' },
  life: { icon: Sprout, members: '188k members' },
  'maths-and-science': { icon: FlaskConical, members: '115k members' },
}

/** A space the app has no entry for still renders, with this icon and no member string. */
const FALLBACK: SpacePresentation = { icon: Shapes }

export function spacePresentation(slug: string): SpacePresentation {
  return PRESENTATION[slug] ?? FALLBACK
}

/** The posting row leaves out the member string for Maths & Science; the menu shows it. */
export function showsMembersInPanel(slug: string): boolean {
  return slug !== 'maths-and-science'
}
