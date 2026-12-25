'use client'

import { ComponentProps, ReactElement, ReactNode } from 'react'

import { Sheet } from '@silk-hq/components'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from '@/components/ui/dialog'
import { DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Discriminate } from '@/lib/types'
import { cn } from '@/lib/utils'

type DialogType = 'swipe' | 'float'
type FloatDialogOmittedProps = 'open' | 'onOpenChange'
type SwipeDialogOmittedProps =
  | 'children'
  | 'title'
  | 'license'
  | 'role'
  | 'presented'
  | 'defaultPresented'
  | 'onPresentedChange'

interface AppDialogBaseProps {
  title?: ReactElement<ComponentProps<typeof AppDialogTitle>> | string
  description?: ReactElement<ComponentProps<typeof AppDialogDescription>> | string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /**
   * Called once the dialog has closed, as focus is about to go back to the control that was
   * focused when it opened. Prevent the event's default to move focus somewhere else yourself:
   * the control may be gone. The same for both forms.
   */
  onCloseAutoFocus?: (event: Event) => void
  /**
   * Called as the dialog opens, before focus moves into it. Prevent the event's default to move
   * focus yourself, to a heading say. The same for both forms.
   */
  onOpenAutoFocus?: (event: Event) => void
  /**
   * An alert dialog: the author must answer it. Escape, a press outside and a swipe do not close
   * it, the float form shows no close button, and the role is `alertdialog`.
   */
  alert?: boolean
}

interface AppSwipeDialogProps
  extends AppDialogBaseProps,
    Omit<ComponentProps<typeof Sheet.Root>, SwipeDialogOmittedProps> {
  children: ReactNode
  Trigger?: ReactElement<ComponentProps<typeof Sheet.Trigger>>
  SwipeContentProps?: ComponentProps<typeof Sheet.Content>
  /** Drawn below the scrolling content, so it stays in view however long the content is */
  Footer?: ReactElement<ComponentProps<typeof DialogFooter>>
}

interface AppFloatDialogProps
  extends AppDialogBaseProps,
    Omit<ComponentProps<typeof Dialog>, FloatDialogOmittedProps> {
  children: ReactNode
  Footer?: ReactElement<ComponentProps<typeof DialogFooter>>
  Trigger?: ReactElement<ComponentProps<typeof DialogTrigger>>
  FloatContentProps?: ComponentProps<typeof DialogContent>
}

type FloatDialogDiscriminator = Discriminate<Extract<DialogType, 'float'>>
type SwipeDialogDiscriminator = Discriminate<Extract<DialogType, 'swipe'>>
type Discriminator = FloatDialogDiscriminator | SwipeDialogDiscriminator

export type AppDialogProps<T extends DialogType = DialogType> = {
  float: AppFloatDialogProps & Discriminate<T> // Extract<T, 'float'>
  swipe: AppSwipeDialogProps & Discriminate<T> // Extract<T, 'swipe'>
}[T]

export type AppDialogTitleProps = ComponentProps<typeof DialogTitle> & Discriminator
export type AppDialogDescriptionProps = ComponentProps<typeof DialogDescription> & Discriminator
export type AppDialogTriggerProps<T extends DialogType> = {
  float: ComponentProps<typeof DialogTrigger> & Discriminate<'float', 'variant'>
  swipe: ComponentProps<typeof Sheet.Trigger> & Discriminate<'swipe', 'variant'>
}[T]

export function AppDialogRoot<T extends DialogType>(props: AppDialogProps<T>) {
  if (props.type === 'float') {
    const { type: _, Trigger, ...withSwipe } = props
    const { SwipeContentProps: __, ...rest } = withSwipe as typeof withSwipe & {
      SwipeContentProps?: unknown
    }
    return <AppFloatDialog Trigger={Trigger as AppFloatDialogProps['Trigger']} {...rest} />
  }

  // A caller that draws either form may give both forms' content props: each form takes its own.
  const { type: _, Trigger, ...withFloat } = props
  const { FloatContentProps: __, ...rest } = withFloat as typeof withFloat & {
    FloatContentProps?: unknown
  }
  return <AppSwipeDialog Trigger={Trigger as AppSwipeDialogProps['Trigger']} {...rest} />
}

export function AppDialogTrigger<T extends DialogType>(props: AppDialogTriggerProps<T>) {
  if (props.variant === 'float') {
    const { variant: _, children, ref, ...rest } = props
    return (
      <DialogTrigger ref={ref} {...rest}>
        {children}
      </DialogTrigger>
    )
  }

  const { variant: _, children, onClick, ...rest } = props
  return (
    <Sheet.Trigger onClick={onClick} {...rest}>
      {children}
    </Sheet.Trigger>
  )
}

export function AppDialogTitle({ children, className, type, ...rest }: AppDialogTitleProps) {
  if (type === 'float') {
    return (
      <DialogTitle className={cn(className)} {...rest}>
        {children}
      </DialogTitle>
    )
  }

  return (
    <Sheet.Title className={cn('text-lg font-bold', className)} {...rest}>
      {children}
    </Sheet.Title>
  )
}

export function AppDialogDescription({
  children,
  className,
  type,
  ...rest
}: AppDialogDescriptionProps) {
  if (type === 'float') {
    return (
      <DialogDescription className={cn(className)} {...rest}>
        {children}
      </DialogDescription>
    )
  }

  return (
    <Sheet.Description className={cn('text-muted-foreground text-sm', className)} {...rest}>
      {children}
    </Sheet.Description>
  )
}

function AppSwipeDialog({
  title,
  description,
  children,
  open,
  onOpenChange,
  Trigger: trigger,
  SwipeContentProps: { className: contentClassName, ...contentProps } = {},
  onCloseAutoFocus,
  onOpenAutoFocus,
  alert = false,
  Footer: footer,
  ...rest
}: AppSwipeDialogProps) {
  const titleElement =
    typeof title === 'string' ? <AppDialogTitle type="swipe">{title}</AppDialogTitle> : title
  const descriptionElement =
    typeof description === 'string' ? (
      <AppDialogDescription type="swipe">{description}</AppDialogDescription>
    ) : (
      description
    )

  // Silk gives focus back, at the end of the closing travel, to what was focused before the sheet
  // opened. This lets the caller take over, as Radix's `onCloseAutoFocus` does for the float form.
  const handleDismissAutoFocus = (custom: { changeDefault: (o: { focus: boolean }) => void }) => {
    if (!onCloseAutoFocus) return
    const event = new Event('closeautofocus', { cancelable: true })
    onCloseAutoFocus(event)
    if (event.defaultPrevented) custom.changeDefault({ focus: false })
  }

  const handlePresentedChange = (presented: boolean) => {
    if (alert) return
    onOpenChange?.(presented)
  }

  const handlePresentAutoFocus = (custom: { changeDefault: (o: { focus: boolean }) => void }) => {
    if (!onOpenAutoFocus) return
    const event = new Event('openautofocus', { cancelable: true })
    onOpenAutoFocus(event)
    if (event.defaultPrevented) custom.changeDefault({ focus: false })
  }

  const content = (
    <div data-component="content" className="flex flex-col gap-4 p-4">
      {(titleElement !== undefined || descriptionElement !== undefined) && (
        <div data-component="header" className="block flex-1 space-y-3">
          {titleElement}
          {descriptionElement}
        </div>
      )}
      {children}
    </div>
  )

  return (
    <Sheet.Root
      className="Sheet-root"
      license="commercial"
      // Silk's alert dialog cannot be swiped away, and ignores Escape and a press outside.
      sheetRole={alert ? 'alertdialog' : 'dialog'}
      presented={open}
      // Silk follows `presented` only with a setter beside it. An alert sheet changes only by its
      // `open`: nothing of Silk's own closes it.
      onPresentedChange={open === undefined ? onOpenChange : handlePresentedChange}
      {...rest}
    >
      {trigger}
      <Sheet.Portal>
        <Sheet.View
          className="Sheet-view z-50"
          nativeFocusScrollPrevention={false}
          aria-modal="true"
          onDismissAutoFocus={handleDismissAutoFocus}
          onPresentAutoFocus={onOpenAutoFocus ? handlePresentAutoFocus : undefined}
        >
          <Sheet.Backdrop className="Sheet-backdrop dark:bg-muted" />
          <Sheet.Content
            className={cn(
              'Sheet-content safe-area grid h-auto justify-items-center',
              contentClassName,
            )}
            {...contentProps}
          >
            <Sheet.BleedingBackground className="Sheet-bleedingBackground bg-background rounded-t-4xl" />
            <Sheet.Handle className="Sheet-handle dark:bg-muted mt-2 rounded-full" />

            {footer === undefined ? (
              <div className="mt-12 flex h-fit max-h-dvh flex-col overflow-auto">{content}</div>
            ) : (
              <div className="mt-12 flex max-h-[calc(100dvh-3rem)] w-full flex-col">
                <div data-component="scroll" className="min-h-0 flex-1 overflow-auto">
                  {content}
                </div>
                <div data-component="footer" className="shrink-0 border-t p-4">
                  {footer}
                </div>
              </div>
            )}
          </Sheet.Content>
        </Sheet.View>
      </Sheet.Portal>
    </Sheet.Root>
  )
}

function AppFloatDialog({
  title,
  description,
  children,
  Footer: footer,
  Trigger: trigger,
  FloatContentProps: { className: contentClassName, ...contentProps } = {},
  onCloseAutoFocus,
  onOpenAutoFocus,
  alert = false,
  ...rest
}: AppFloatDialogProps) {
  const titleElement = typeof title === 'string' ? <DialogTitle>{title}</DialogTitle> : title
  const descriptionElement =
    typeof description === 'string' ? (
      <DialogDescription>{description}</DialogDescription>
    ) : (
      description
    )

  const preventClose = (event: Event) => {
    event.preventDefault()
  }
  const alertProps = alert
    ? {
        role: 'alertdialog',
        showCloseButton: false,
        onEscapeKeyDown: preventClose,
        onPointerDownOutside: preventClose,
        onInteractOutside: preventClose,
      }
    : {}

  return (
    <Dialog {...rest}>
      {trigger}
      <DialogContent
        className={cn('rounded-4xl gap-6', contentClassName)}
        onCloseAutoFocus={onCloseAutoFocus}
        onOpenAutoFocus={onOpenAutoFocus}
        {...contentProps}
        {...alertProps}
      >
        {(titleElement !== undefined || descriptionElement !== undefined) && (
          <DialogHeader>
            {titleElement}
            {descriptionElement}
          </DialogHeader>
        )}
        {children}
        {footer}
      </DialogContent>
    </Dialog>
  )
}

export {
  AppDialogRoot as Root,
  AppDialogTrigger as Trigger,
  AppDialogTitle as Title,
  AppDialogDescription as Description,
}
