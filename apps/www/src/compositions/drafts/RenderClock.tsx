'use client'

import { type ReactNode, createContext, use, useMemo, useSyncExternalStore } from 'react'

import { type ClockReading, getBrowserClock } from './clock'

/** The server's reading: when it rendered the page, in UTC. `null` outside a {@link RenderClock}. */
const RenderedAtContext = createContext<ClockReading | null>(null)

export interface RenderClockProps {
  /** When the server rendered the page, in milliseconds: it travels with the HTML as a prop. */
  renderedAt: number
  children: ReactNode
}

/**
 * Gives the rows below the time the server rendered them at, so the browser's first render (the
 * hydration) words every time exactly as the server's HTML did. Without it the two renders would
 * read two clocks, and a minute boundary between them would make them differ.
 */
export function RenderClock({ renderedAt, children }: RenderClockProps) {
  // One object for the render: React asks the server snapshot more than once and wants it stable.
  const reading = useMemo(() => ({ now: renderedAt, timeZone: 'UTC' }), [renderedAt])
  return <RenderedAtContext value={reading}>{children}</RenderedAtContext>
}

/**
 * The time to word "Edited …" against. On the server and during hydration: the server's render
 * time, in UTC. Right after: the browser's clock and zone, moving every {@link CLOCK_TICK_MS}.
 * Outside a {@link RenderClock} the server snapshot is the browser's own reading.
 */
export function useEditedClock(): ClockReading {
  const renderedAt = use(RenderedAtContext)
  const clock = getBrowserClock()
  return useSyncExternalStore(
    clock.subscribe,
    clock.getSnapshot,
    () => renderedAt ?? clock.getSnapshot(),
  )
}
