import type { ComponentProps } from 'react'

interface HomeIconProps extends ComponentProps<'svg'> {
  size?: number | string
  strokeWidth?: number | string
}

/** The app's Home icon, drawn to lucide's grid so it sits beside lucide icons. */
export function HomeIcon({ size = 24, strokeWidth = 2, ...props }: HomeIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
    </svg>
  )
}
