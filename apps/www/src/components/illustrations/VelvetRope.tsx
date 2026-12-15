import type { ComponentProps } from 'react'

import { CurtainValance } from '@/components/illustrations/CurtainValance'

type VelvetRopeProps = ComponentProps<'svg'>

interface StanchionProps {
  /** Horizontal centre of the post. */
  x: number
}

function Stanchion({ x }: StanchionProps) {
  return (
    <g className="fill-foreground">
      <rect x={x - 4} y={134} width={8} height={48} rx={3} />
      <circle cx={x} cy={132} r={7} />
      <rect x={x - 12} y={180} width={24} height={6} rx={3} />
    </g>
  )
}

/** A stage curtain with a velvet rope across it. Used on the 403 page. */
export function VelvetRope(props: VelvetRopeProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 240 200"
      width={240}
      height={200}
      aria-hidden="true"
      {...props}
    >
      <rect x={20} y={20} width={200} height={166} rx={6} className="fill-background" />
      <path d="M20 26 H100 C96 70 92 120 108 186 H20 Z" className="fill-brand" />
      <path d="M220 26 H140 C144 70 148 120 132 186 H220 Z" className="fill-brand" />
      <path
        d="M44 34 C44 90 40 140 46 186 M72 34 C70 90 66 140 78 186 M196 34 C196 90 200 140 194 186 M168 34 C170 90 174 140 162 186"
        className="stroke-background/28"
        strokeWidth={3}
        fill="none"
      />
      <CurtainValance />
      <Stanchion x={70} />
      <Stanchion x={170} />
      <path
        d="M76 138 Q120 172 164 138"
        className="stroke-highlight"
        strokeWidth={6}
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  )
}
