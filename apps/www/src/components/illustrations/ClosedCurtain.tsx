import type { ComponentProps } from 'react'

import { CurtainValance } from '@/components/illustrations/CurtainValance'

type ClosedCurtainProps = ComponentProps<'svg'>

/** A closed stage curtain with an "OOPS" sign hanging in front. Used on the fatal error page. */
export function ClosedCurtain(props: ClosedCurtainProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 240 200"
      width={240}
      height={200}
      aria-hidden="true"
      {...props}
    >
      <path d="M20 26 H124 C120 80 116 130 122 186 H20 Z" className="fill-brand" />
      <path d="M220 26 H116 C120 80 124 130 118 186 H220 Z" className="fill-brand" />
      <path
        d="M120 34 C118 90 118 140 120 186"
        className="stroke-background/45"
        strokeWidth={3}
        fill="none"
      />
      <path
        d="M46 34 C46 90 42 140 48 186 M80 34 C78 90 74 140 84 186 M194 34 C194 90 198 140 192 186 M160 34 C162 90 166 140 156 186"
        className="stroke-background/28"
        strokeWidth={3}
        fill="none"
      />
      <CurtainValance />
      <path
        d="M96 44 L90 98 M144 44 L150 98"
        className="stroke-foreground"
        strokeWidth={2.5}
        strokeLinecap="round"
      />
      <g transform="rotate(-4 120 116)">
        <rect x={74} y={96} width={92} height={40} rx={8} className="fill-foreground" />
        <text
          x={120}
          y={124}
          textAnchor="middle"
          fontSize={20}
          fontWeight={700}
          letterSpacing={2}
          className="fill-background font-sans"
        >
          OOPS
        </text>
      </g>
    </svg>
  )
}
