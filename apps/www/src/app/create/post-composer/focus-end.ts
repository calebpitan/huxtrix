/**
 * Asks the short post's composer, when one is mounted, to take focus with the caret after its
 * text: what is typed next follows it. The composer cancels the event when it does; otherwise the
 * caller focuses the page another way. Sent once a conflict's choice has closed the dialog (#72).
 */
export const FOCUS_COMPOSER_END = 'hux:focus-composer-end'

/** Sends the request; answers whether a composer took focus. */
export function focusComposerEnd(): boolean {
  const event = new Event(FOCUS_COMPOSER_END, { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}
