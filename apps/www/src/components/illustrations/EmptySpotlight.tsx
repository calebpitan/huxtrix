import type { ComponentProps } from 'react'

import { Sparkle } from '@/components/illustrations/Sparkle'

type EmptySpotlightProps = ComponentProps<'svg'>

/** A spotlight on an empty stool. Used when a profile does not exist. */
export function EmptySpotlight(props: EmptySpotlightProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 240 200"
      width={240}
      height={200}
      aria-hidden="true"
      {...props}
    >
      <path d="M108 30 L132 30 L186 180 L54 180 Z" className="fill-highlight/10" />
      <ellipse cx={120} cy={180} rx={66} ry={12} className="fill-highlight/22" />
      <rect
        x={102}
        y={10}
        width={36}
        height={24}
        rx={7}
        className="fill-card stroke-foreground"
        strokeWidth={3}
      />
      <path d="M120 4 V10" className="stroke-foreground" strokeWidth={3} strokeLinecap="round" />
      <path
        d="M100 134 L94 180 M140 134 L146 180 M98 160 L142 160"
        className="stroke-foreground"
        strokeWidth={3}
        strokeLinecap="round"
        fill="none"
      />
      <ellipse
        cx={120}
        cy={132}
        rx={28}
        ry={7}
        className="fill-card stroke-foreground"
        strokeWidth={3}
      />
      <text
        x={120}
        y={110}
        textAnchor="middle"
        fontSize={44}
        fontWeight={700}
        className="fill-brand font-sans"
      >
        ?
      </text>
      <g className="fill-highlight">
        <Sparkle cx={52} cy={72} r={10} />
        <Sparkle cx={194} cy={94} r={10} />
        <circle cx={208} cy={148} r={3} />
      </g>
    </svg>
  )
}
