import 'server-only'

import katex from 'katex'

/**
 * KaTeX's HTML for an author's TeX, or `null` when KaTeX fails anyway, for the caller to show the
 * source instead. `trust: false` emits nothing that links or sets classes or data from the source
 * (`\href`, `\url`, `\htmlClass`, `\htmlData`, `\includegraphics`); `maxSize` and `maxExpand` bound
 * what one expression can draw and expand; `strict: 'ignore'` writes nothing to the console, so an
 * author's source never reaches a log. A parse error is drawn by KaTeX with the source escaped.
 */
export function katexHtml(tex: string, displayMode: boolean): string | null {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      trust: false,
      strict: 'ignore',
      maxSize: 20,
      maxExpand: 500,
      output: 'htmlAndMathml',
    })
  } catch {
    return null
  }
}
