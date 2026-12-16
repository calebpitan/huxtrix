import type { SVGProps } from 'react'

/** Stands in for an SVG imported as a component, which SVGR does under Next. */
export default function SvgStub(props: SVGProps<SVGSVGElement>) {
  return <svg data-testid="svg-stub" {...props} />
}
