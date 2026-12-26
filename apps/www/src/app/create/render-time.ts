import 'server-only'

/**
 * When the server renders a create page, in milliseconds. The layout passes it to `RenderClock`
 * as a prop, so it travels with the HTML and the browser's hydration words "Edited …" against the
 * same instant. A dynamic page renders per request, so this is the request's time.
 */
export function renderTime(): number {
  return Date.now()
}
