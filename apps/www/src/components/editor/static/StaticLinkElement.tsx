import type { SlateElementProps } from 'platejs/static'
import { SlateElement } from 'platejs/static'

import type { TLinkElement } from 'platejs'

/**
 * A link an author wrote, drawn as is: the address must already be checked (only absolute
 * `http:`, `https:` and `mailto:` ones reach here, see `readableBody`). It opens in a new tab, and
 * `ugc nofollow` says the author chose it, not Huxtrix. Nothing else of the node is copied.
 */
export function StaticLinkElement(props: SlateElementProps<TLinkElement>) {
  return (
    <SlateElement
      {...props}
      as="a"
      className="font-medium text-primary underline decoration-primary underline-offset-4"
      attributes={{
        ...props.attributes,
        href: props.element.url,
        target: '_blank',
        rel: 'ugc nofollow noopener noreferrer',
      }}
    >
      {props.children}
    </SlateElement>
  )
}
