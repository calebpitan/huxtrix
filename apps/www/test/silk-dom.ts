/**
 * The two browser calls `@silk-hq/components`' `Sheet` makes on mount that jsdom lacks. With them
 * the real sheet renders its view, title and description, so a test can find it by role and name.
 * Its travel still never runs without layout: for focus, use `silk-sheet.tsx`. Import this module
 * for its effect, before rendering.
 */
if (!('visualViewport' in window) || window.visualViewport === null) {
  const viewport = Object.assign(new EventTarget(), {
    width: 375,
    height: 700,
    offsetTop: 0,
    offsetLeft: 0,
    pageTop: 0,
    pageLeft: 0,
    scale: 1,
    onresize: null,
    onscroll: null,
    onscrollend: null,
  })
  Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true })
}
if (!('scrollTo' in Element.prototype)) {
  Object.defineProperty(Element.prototype, 'scrollTo', { value: () => undefined })
}

export {}
