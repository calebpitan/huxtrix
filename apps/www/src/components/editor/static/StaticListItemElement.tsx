import type { SlateElementProps } from 'platejs/static'
import { SlateElement } from 'platejs/static'

import type { TElement } from 'platejs'

import { CheckIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

interface ListItemElement extends TElement {
  /** Set only on an item of a task list */
  checked?: boolean
}

/** A list item. In a task list it shows a read-only box, ticked when the task is done. */
export function StaticListItemElement(props: SlateElementProps<ListItemElement>) {
  const checked = props.element.checked
  const isTask = typeof checked === 'boolean'

  return (
    <SlateElement {...props} as="li" className={cn('my-1', isTask && 'flex list-none gap-2')}>
      {isTask && (
        <span
          role="img"
          aria-label={checked ? 'Done' : 'Not done'}
          contentEditable={false}
          className={cn(
            'mt-1 flex size-4 shrink-0 items-center justify-center rounded-sm border border-primary',
            checked && 'bg-primary text-primary-foreground',
          )}
        >
          {checked && <CheckIcon className="size-3" aria-hidden />}
        </span>
      )}
      <div className={cn(isTask && checked && 'text-muted-foreground line-through')}>
        {props.children}
      </div>
    </SlateElement>
  )
}
