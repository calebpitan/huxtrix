import type { ComponentProps } from 'react'

interface SparkleProps extends Omit<ComponentProps<'path'>, 'd'> {
  /** Centre of the sparkle in the parent SVG's user units. */
  cx: number
  cy: number
  /** Distance from the centre to each of the four points. */
  r: number
}

/** A four-pointed sparkle with concave sides. Takes its fill from the parent `<g>` or `className`. */
export function Sparkle({ cx, cy, r, ...props }: SparkleProps) {
  const d = [
    `M${cx} ${cy - r}`,
    `Q${cx} ${cy} ${cx + r} ${cy}`,
    `Q${cx} ${cy} ${cx} ${cy + r}`,
    `Q${cx} ${cy} ${cx - r} ${cy}`,
    `Q${cx} ${cy} ${cx} ${cy - r}`,
    'Z',
  ].join(' ')

  return <path d={d} {...props} />
}
