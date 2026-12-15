import { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'

export interface ErrorStateProps extends Omit<ComponentProps<'section'>, 'title'> {
  illustration: ReactNode
  eyebrow?: ReactNode
  title: ReactNode
  description?: ReactNode
  /** Sits between the description and the actions, such as who is signed in. */
  status?: ReactNode
  actions?: ReactNode
}

export function ErrorState({
  illustration,
  eyebrow,
  title,
  description,
  status,
  actions,
  children,
  className,
  ...props
}: ErrorStateProps) {
  return (
    <section
      data-component="error-state"
      className={cn(
        'flex w-full max-w-[560px] flex-col items-center gap-6 text-center sm:gap-7',
        className,
      )}
      {...props}
    >
      <div
        data-slot="error-state-illustration"
        className="sm:h-50 h-[167px] w-[200px] max-w-full sm:w-60 [&>svg]:size-full"
      >
        {illustration}
      </div>

      <div className="flex flex-col items-center gap-2.5 sm:gap-3">
        {eyebrow ? (
          <p className="text-muted-foreground text-[13px] font-medium sm:text-sm">{eyebrow}</p>
        ) : null}

        <h1
          data-slot="error-state-title"
          className="text-foreground text-[28px] font-bold leading-[1.15] tracking-tight sm:text-[40px]"
        >
          {title}
        </h1>

        {description ? (
          <p className="text-muted-foreground max-w-[460px] text-base leading-[1.6] sm:text-[17px]">
            {description}
          </p>
        ) : null}
      </div>

      {status}

      {actions ? (
        <div
          data-slot="error-state-actions"
          className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-center [&>*]:w-full sm:[&>*]:w-auto"
        >
          {actions}
        </div>
      ) : null}

      {children}
    </section>
  )
}
