import type { ComponentProps } from 'react'

import { TopHat } from '@/components/illustrations/TopHat'

type BackfiredTrickProps = ComponentProps<'svg'>

/** A tipped-over hat, a burst of smoke, and a snapped wand. Used on the 500 page. */
export function BackfiredTrick(props: BackfiredTrickProps) {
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
        <circle cx={152} cy={70} r={28} />
        <circle cx={180} cy={52} r={18} />
        <circle cx={128} cy={54} r={17} />
        <circle cx={176} cy={88} r={16} />
        <circle cx={140} cy={94} r={14} />
      </g>
      <path
        d="M152 42 L158 60 L176 58 L163 71 L172 86 L154 78 L143 92 L142 75 L126 69 L144 62 Z"
        className="fill-highlight"
      />
      <TopHat transform="translate(-36 4) rotate(24 120 156)" />
      <path
        d="M172 188 L192 172"
        className="stroke-foreground/25"
        strokeWidth={7}
        strokeLinecap="round"
      />
      <path
        d="M202 160 L216 146"
        className="stroke-foreground/25"
        strokeWidth={7}
        strokeLinecap="round"
      />
      <path
        d="M212 150 L216 146"
        className="stroke-foreground"
        strokeWidth={7}
        strokeLinecap="round"
      />
      <path
        d="M194 158 L190 150 M200 174 L208 176"
        className="stroke-highlight"
        strokeWidth={3}
        strokeLinecap="round"
      />
    </svg>
  )
}
