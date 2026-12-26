// The top of a create page: its height is the `--create-header-height` the toolbar sticks under.
import { render } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { CreateTop } from './CreateTop'

/** A `ResizeObserver` stand-in: it records what it observes, and a test fires its callback */
class StubResizeObserver {
  static instances: StubResizeObserver[] = []
  readonly observed: Element[] = []
  constructor(private readonly callback: ResizeObserverCallback) {
    StubResizeObserver.instances.push(this)
  }
  observe(target: Element) {
    this.observed.push(target)
  }
  unobserve(target: Element) {
    const at = this.observed.indexOf(target)
    if (at !== -1) this.observed.splice(at, 1)
  }
  disconnect() {
    this.observed.length = 0
  }
  /** The observed nodes changed size */
  resize() {
    if (this.observed.length === 0) return
    this.callback([], this)
  }
}

beforeEach(() => {
  StubResizeObserver.instances = []
  vi.stubGlobal('ResizeObserver', StubResizeObserver)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

/** Gives `node` a layout height, which jsdom has none of */
function setHeight(node: HTMLElement, height: number) {
  Object.defineProperty(node, 'offsetHeight', { configurable: true, value: height })
}

test('the header block is observed, and a later change of its height updates the variable', () => {
  const { container } = render(
    <div data-testid="page">
      <CreateTop>
        <header>The header</header>
      </CreateTop>
    </div>,
  )
  const page = container.firstElementChild
  const top = container.querySelector<HTMLElement>('[data-component="create-top"]')
  if (!(page instanceof HTMLElement) || !top) throw new Error('expected the page and its top')
  expect(page.style.getPropertyValue('--create-header-height')).toBe('0px')

  const observer = StubResizeObserver.instances[0]
  expect(observer?.observed).toEqual([top])

  // A notice appears under the header: the block grows.
  setHeight(top, 96)
  observer?.resize()
  expect(page.style.getPropertyValue('--create-header-height')).toBe('96px')
})
