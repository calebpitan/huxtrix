'use client'

import { useState } from 'react'

import { Check } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useTimeout } from '@/hooks/use-timeout'
import { cn } from '@/lib/utils'

interface ErrorReferenceProps {
  code: string
  className?: string
}

const COPIED_DURATION = 1800

/**
 * The error code to quote to support, with a copy button. A pill from `sm` up, a full-width card
 * below it.
 */
export function ErrorReference({ code, className }: ErrorReferenceProps) {
  const [copied, setCopied] = useState(false)
  const resetLater = useTimeout(COPIED_DURATION)

  const handleCopyCode = () => {
    // No clipboard on an insecure origin (plain http): the code stays on screen to copy by hand.
    if (!navigator.clipboard) return

    navigator.clipboard
      .writeText(code)
      .then(() => {
        setCopied(true)
        resetLater(() => setCopied(false))
      })
      // The clipboard can refuse (no permission): the code stays on screen.
      .catch(() => undefined)
  }

  return (
    <div
      data-component="error-reference"
      className={cn(
        'bg-muted/40 flex w-full items-center gap-2.5 rounded-[18px] py-2.5 pl-4 pr-2 text-left',
        'sm:bg-muted/60 sm:w-auto sm:flex-wrap sm:justify-center sm:gap-x-2.5 sm:gap-y-1 sm:rounded-full sm:py-2 sm:pl-[18px] sm:text-center',
        className,
      )}
    >
      <p className="text-foreground/70 min-w-0 flex-1 text-[13px] leading-[1.45] sm:flex-none sm:text-sm sm:leading-normal">
        <span className="sm:hidden">Still stuck? Contact us with code </span>
        <span className="hidden sm:inline">Still not working? Tell us and mention code </span>
        <span className="text-foreground font-semibold">{code}</span>
      </p>

      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="shrink-0 rounded-full"
        onClick={handleCopyCode}
      >
        <span aria-live="polite" className="inline-flex items-center gap-1.5">
          {copied ? (
            <>
              <Check
                className="size-3.5 text-green-600 dark:text-green-400"
                strokeWidth={2.4}
                aria-hidden="true"
              />
              Copied
            </>
          ) : (
            <>
              <span className="sm:hidden">Copy</span>
              <span className="hidden sm:inline">Copy code</span>
            </>
          )}
        </span>
      </Button>
    </div>
  )
}
