import type { SlateElementProps } from 'platejs/static'
import { SlateElement } from 'platejs/static'

import type { TEquationElement } from 'platejs'

import { katexHtml } from './katex-html'

/** An equation inside a line of text. When KaTeX fails, the source is shown as code. */
export function StaticInlineEquationElement(props: SlateElementProps<TEquationElement>) {
  const tex = typeof props.element.texExpression === 'string' ? props.element.texExpression : ''
  const html = tex === '' ? null : katexHtml(tex, false)

  return (
    <SlateElement {...props} as="span" className="inline-block max-w-full overflow-x-auto align-middle">
      {html === null ? (
        <code className="font-mono text-sm">{tex}</code>
      ) : (
        <span contentEditable={false} dangerouslySetInnerHTML={{ __html: html }} />
      )}
      {props.children}
    </SlateElement>
  )
}
