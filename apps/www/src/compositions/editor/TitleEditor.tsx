import React from 'react'

import { cn } from '@/lib/utils'

export function TitleEditor({
  children,
  className,
  value,
  defaultValue,
  ...rest
}: Omit<React.ComponentProps<'textarea'>, 'rows'>) {
  const handleBeforeInput = (e: React.InputEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.data === '\n') {
      e.preventDefault()
    }
  }

  return (
    <div
      data-component="title-editor"
      data-content={value ?? defaultValue}
      className={cn(
        "grid after:invisible after:whitespace-pre-wrap after:content-[attr(data-content)_'_']",
        'after:[grid-area:1_/_1_/_2_/_2] [&>textarea]:[grid-area:1_/_1_/_2_/_2]',
        className,
      )}
    >
      <textarea
        className="placeholder:text-muted-foreground field-sizing-content flex h-[calc(100%_+_0.111em)] resize-none overflow-visible focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        spellCheck="false"
        rows={1}
        defaultValue={defaultValue}
        value={value}
        onBeforeInput={handleBeforeInput}
        {...rest}
      >
        {children}
      </textarea>
    </div>
  )
}
