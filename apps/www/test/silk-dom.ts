/**
 * What `@silk-hq/components`' `Sheet` needs from jsdom to render, and to stay still. With the
 * two browser calls it makes on mount, the real sheet renders its view, title and description, so
 * a test can find it by role and name. Its travels would run once its state machine gets there,
 * and without layout one never ends (below): this module reports "prefers reduced motion", which
 * Silk reads as it loads, and then skips every travel. So the sheet opens and closes at once and
 * never focuses on its own: for focus and for a closing travel, use `silk-sheet.tsx`.
 *
 * It must run before Silk loads. An import sorter moves a bare import, so load it from the mock of
 * Silk, which runs first:
 *
 *   vi.mock('@silk-hq/components', async (importOriginal) => {
 *     await import('<path>/test/silk-dom')
 *     return importOriginal()
 *   })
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
// Silk reads "prefers reduced motion" once, as its module loads, and then skips its travels
// (`skip` in its animation settings). Without layout a travel's distance is NaN, and its spring
// never settles: it fills an array until V8 refuses it (`RangeError: Invalid array length`), about
// 7 s and 1 GB later, whenever a busy machine lets the sheet get that far.
const matchMedia = window.matchMedia.bind(window)
window.matchMedia = (query: string) => {
  const list = matchMedia(query)
  if (!query.includes('prefers-reduced-motion: reduce')) return list
  const reduced = Object.create(list, {
    matches: { value: true },
    media: { value: query },
  }) as MediaQueryList
  return reduced
}
if (!('scrollTo' in Element.prototype)) {
  Object.defineProperty(Element.prototype, 'scrollTo', { value: () => undefined })
}

export {}
