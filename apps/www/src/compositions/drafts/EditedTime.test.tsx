import { act } from 'react'

import { render, screen } from '@testing-library/react'

import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { EditedTime } from './EditedTime'
import { RenderClock } from './RenderClock'
import { CLOCK_TICK_MS } from './clock'

const renderedAt = new Date('2026-12-17T20:00:00Z').getTime()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
})

afterEach(() => {
  vi.useRealTimers()
})

test('hydration words the time as the server did, then the browser moves it on', async () => {
  // Saved 59 s before the server rendered; the browser hydrates 61 s after it, across a minute.
  const updatedAt = new Date(renderedAt - 59_000)
  const tree = (
    <RenderClock renderedAt={renderedAt}>
      <EditedTime updatedAt={updatedAt} />
    </RenderClock>
  )
  const container = document.createElement('div')
  container.innerHTML = renderToString(tree)
  document.body.append(container)
  expect(container.textContent).toBe('Edited just now')

  vi.setSystemTime(renderedAt + 61_000)
  const onRecoverableError = vi.fn()
  let root: ReturnType<typeof hydrateRoot> | undefined
  await act(async () => {
    root = hydrateRoot(container, tree, { onRecoverableError })
  })

  expect(onRecoverableError).not.toHaveBeenCalled()
  expect(container.textContent).toBe('Edited 2 minutes ago')
  act(() => root?.unmount())
  container.remove()
})

test('a row stays right as the page sits open', () => {
  vi.setSystemTime(renderedAt)
  render(<EditedTime updatedAt={new Date(renderedAt - 30_000)} />)
  expect(screen.getByText('Edited just now')).toBeTruthy()

  act(() => {
    vi.advanceTimersByTime(4 * CLOCK_TICK_MS)
  })
  expect(screen.getByText('Edited 1 minute ago')).toBeTruthy()
})

test('a <time> with the instant for machines and the exact time as its tooltip', () => {
  vi.setSystemTime(renderedAt)
  const updatedAt = new Date(renderedAt - 2 * 3_600_000)
  render(<EditedTime updatedAt={updatedAt} />)

  const time = screen.getByText('Edited 2 hours ago')
  expect(time.tagName).toBe('TIME')
  expect(time.getAttribute('dateTime')).toBe('2026-12-17T18:00:00.000Z')
  expect(time.getAttribute('title')).toMatch(/^Dec 17, 2026, \d{1,2}:00 (AM|PM)$/)
})
