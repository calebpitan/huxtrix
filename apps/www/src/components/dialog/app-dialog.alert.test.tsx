// What the alert float form asks of Radix's content. jsdom does not deliver a press outside to
// Radix's dismissable layer, so the handlers it is given are called here as Radix would call them.
import type { ComponentProps } from 'react'

import { render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import type { DialogContent } from '@/components/ui/dialog'

import * as AppDialog from './app-dialog'

const given = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }))
vi.mock('@/components/ui/dialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/dialog')>()
  function CapturingContent(props: ComponentProps<typeof DialogContent>) {
    given.props = props as Record<string, unknown>
    return <actual.DialogContent {...props} />
  }
  return { ...actual, DialogContent: CapturingContent }
})

test.for(['onPointerDownOutside', 'onInteractOutside', 'onEscapeKeyDown'] as const)(
  'the alert float form cancels %s, so nothing outside closes it',
  async (handler) => {
    render(
      <AppDialog.Root type="float" alert open onOpenChange={vi.fn()} title="Choose one">
        <button type="button">Answer</button>
      </AppDialog.Root>,
    )
    await screen.findByRole('alertdialog', { name: 'Choose one' })

    const event = new Event('outside', { cancelable: true })
    const call = given.props?.[handler]
    if (typeof call !== 'function') throw new Error(`No ${handler}`)
    ;(call as (event: Event) => void)(event)

    expect(event.defaultPrevented).toBe(true)
  },
)
