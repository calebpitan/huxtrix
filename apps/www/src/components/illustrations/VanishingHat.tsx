import type { ComponentProps } from 'react'

import { Sparkle } from '@/components/illustrations/Sparkle'
import { TopHat } from '@/components/illustrations/TopHat'

type VanishingHatProps = ComponentProps<'svg'>

/** A magician's hat, a puff of smoke, and nothing inside. Used on the 404 page. */
export function VanishingHat(props: VanishingHatProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 240 200"
      width={240}
      height={200}
      aria-hidden="true"
      {...props}
    >
      <g className="fill-foreground opacity-10">
        <circle cx={120} cy={70} r={30} />
        <circle cx={90} cy={84} r={22} />
        <circle cx={150} cy={84} r={22} />
        <circle cx={104} cy={48} r={20} />
        <circle cx={138} cy={46} r={18} />
        <circle cx={120} cy={100} r={18} />
      </g>
      <TopHat />
      <path
        d="M176 178 L204 140"
        className="stroke-foreground/25"
        strokeWidth={7}
        strokeLinecap="round"
      />
      <path
        d="M199 147 L204 140"
        className="stroke-foreground"
        strokeWidth={7}
        strokeLinecap="round"
      />
      <g className="fill-highlight">
        <Sparkle cx={56} cy={52} r={10} />
        <Sparkle cx={190} cy={40} r={12} />
        <Sparkle cx={214} cy={97} r={7} />
        <circle cx={40} cy={112} r={4} />
        <circle cx={172} cy={112} r={3} />
      </g>
    </svg>
  )
}
