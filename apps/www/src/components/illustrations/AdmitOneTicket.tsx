import type { ComponentProps } from 'react'

import { Sparkle } from '@/components/illustrations/Sparkle'

type AdmitOneTicketProps = ComponentProps<'svg'>

/** An "admit one" ticket. Used on the 401 page. */
export function AdmitOneTicket(props: AdmitOneTicketProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 240 200"
      width={240}
      height={200}
      aria-hidden="true"
      {...props}
    >
      <g transform="rotate(-10 120 100)">
        <path
          d="M44 60 H196 A6 6 0 0 1 202 66 V84 A16 16 0 0 0 202 116 V134 A6 6 0 0 1 196 140 H44 A6 6 0 0 1 38 134 V116 A16 16 0 0 0 38 84 V66 A6 6 0 0 1 44 60 Z"
          className="fill-highlight"
        />
        {/* The ticket stays yellow in both themes, so its ink is always the dark token. */}
        <path
          d="M162 68 V132"
          className="stroke-foreground/35 dark:stroke-background/35"
          strokeWidth={3}
          strokeDasharray="6 6"
        />
        <text
          x={100}
          y={94}
          textAnchor="middle"
          fontSize={13}
          fontWeight={700}
          letterSpacing={3}
          className="fill-foreground dark:fill-background font-sans"
        >
          ADMIT
        </text>
        <text
          x={100}
          y={122}
          textAnchor="middle"
          fontSize={28}
          fontWeight={700}
          className="fill-foreground dark:fill-background font-sans"
        >
          ONE
        </text>
        <Sparkle cx={182} cy={100} r={10} className="fill-foreground dark:fill-background" />
      </g>
      <g className="fill-brand">
        <Sparkle cx={40} cy={40} r={10} />
        <Sparkle cx={204} cy={160} r={10} />
        <circle cx={214} cy={40} r={3} />
      </g>
    </svg>
  )
}
