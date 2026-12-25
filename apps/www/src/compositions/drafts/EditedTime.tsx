'use client'

import { formatEdited, formatExactTime } from '@hux/content'

import { useEditedClock } from './RenderClock'

export interface EditedTimeProps {
  /** When the draft was last saved: the server's `updated_at`. */
  updatedAt: Date
  className?: string
}

/**
 * "Edited 2 hours ago", worded against the shared clock (see `useEditedClock`), in a `<time>` with
 * the exact instant for machines and the exact local time as its tooltip.
 */
export function EditedTime({ updatedAt, className }: EditedTimeProps) {
  const { now, timeZone } = useEditedClock()

  return (
    <time
      className={className}
      dateTime={updatedAt.toISOString()}
      title={formatExactTime(updatedAt, timeZone)}
    >
      {formatEdited(updatedAt, new Date(now), timeZone)}
    </time>
  )
}
