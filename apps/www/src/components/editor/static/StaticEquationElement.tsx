import type { SlateElementProps } from 'platejs/static'
import { SlateElement } from 'platejs/static'

import type { TEquationElement } from 'platejs'

import { katexHtml } from './katex-html'

/**
 * A display equation, rendered on the server with KaTeX's safe options (`katexHtml`). A wide one
 * scrolls in its own box. When KaTeX fails, the source is shown as code.
 */
export function StaticEquationElement(props: SlateElementProps<TEquationElement>) {
  const tex = typeof props.element.texExpression === 'string' ? props.element.texExpression : ''
  const html = tex === '' ? null : katexHtml(tex, true)

  return (
    <SlateElement {...props} className="my-4">
      <div className="overflow-x-auto py-1" contentEditable={false}>
        {html === null ? (
          <code className="font-mono text-sm">{tex}</code>
        ) : (
          <span dangerouslySetInnerHTML={{ __html: html }} />
        )}
      </div>
      {props.children}
    </SlateElement>
  )
}
