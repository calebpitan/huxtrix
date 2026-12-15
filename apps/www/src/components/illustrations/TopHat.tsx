import type { ComponentProps } from 'react'

type TopHatProps = ComponentProps<'g'>

/** A magician's top hat, brim up, in the 240x200 illustration grid. Position it with `transform`. */
export function TopHat(props: TopHatProps) {
  return (
    <g {...props}>
      <path
        d="M88 132 L96 182 Q120 190 144 182 L152 132 Z"
        className="fill-card stroke-foreground"
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <path d="M89.6 142 L150.4 142 L148.8 152 L91.2 152 Z" className="fill-brand" />
      <ellipse
        cx={120}
        cy={128}
        rx={54}
        ry={12}
        className="fill-card stroke-foreground"
        strokeWidth={3}
      />
      {/* The opening stays dark in both themes so it reads against the light brim. */}
      <ellipse cx={120} cy={128} rx={34} ry={6} className="fill-foreground dark:fill-background" />
    </g>
  )
}
