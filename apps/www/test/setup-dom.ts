import { cleanup } from '@testing-library/react'

import { afterEach } from 'vitest'

import { resetNavigation } from './next-navigation'

// jsdom has no layout. cmdk scrolls the selected item into view, and Radix popovers measure their
// content; both only need the calls to exist.
if (!('ResizeObserver' in globalThis)) {
  globalThis.ResizeObserver = class {
    observe = () => undefined
    unobserve = () => undefined
    disconnect = () => undefined
  }
}
if (!('scrollIntoView' in Element.prototype)) {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: () => undefined })
}

// Vitest globals are off, so Testing Library cannot register its own cleanup.
afterEach(() => {
  cleanup()
  resetNavigation()
})
