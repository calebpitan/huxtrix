// What the alert float form asks of Radix's content. jsdom does not deliver a press outside to
// Radix's dismissable layer, so the handlers it is given are called here as Radix would call them.
import type { ComponentProps } from 'react'

import { act, render, screen } from '@testing-library/react'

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
// Silk's sheet, as the stand-in draws it, with what the swipe form gives its root kept.
const sheet = vi.hoisted(() => ({ root: null as Record<string, unknown> | null }))
vi.mock('@silk-hq/components', async () => {
  const standIn = await import('../../../test/silk-sheet')
  function CapturingRoot(props: ComponentProps<typeof standIn.Sheet.Root>) {
    sheet.root = props as Record<string, unknown>
    return <standIn.Sheet.Root {...props} />
  }
  return { ...standIn, Sheet: { ...standIn.Sheet, Root: CapturingRoot } }
})
vi.mock('@/hooks/use-mounted', () => ({ useMounted: () => true }))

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

test('a1: when Silk itself reports the alert sheet as no longer presented, the caller is not told to close it', async () => {
  const onOpenChange = vi.fn()
  render(
    <AppDialog.Root type="swipe" alert open onOpenChange={onOpenChange} title="Choose one">
      <button type="button">Answer</button>
    </AppDialog.Root>,
  )
  await screen.findByRole('alertdialog', { name: 'Choose one' })

  const report = sheet.root?.onPresentedChange
  if (typeof report !== 'function') throw new Error('No onPresentedChange')
  act(() => {
    ;(report as (presented: boolean) => void)(false)
  })

  expect(onOpenChange).not.toHaveBeenCalled()
  expect(screen.getByRole('alertdialog', { name: 'Choose one' })).toBeTruthy()
})
