import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

type CurtainValanceProps = Omit<ComponentProps<'path'>, 'd'>

/** The scalloped valance across the top of the stage curtain, in the 240x200 illustration grid. */
export function CurtainValance({ className, ...props }: CurtainValanceProps) {
  return (
    <path
      d="M16 16 H224 V34 Q211 48 198 34 Q185 48 172 34 Q159 48 146 34 Q133 48 120 34 Q107 48 94 34 Q81 48 68 34 Q55 48 42 34 Q29 48 16 34 Z"
      className={cn('fill-highlight', className)}
      {...props}
    />
  )
}
