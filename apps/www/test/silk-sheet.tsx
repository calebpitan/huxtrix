/**
 * A stand-in for `@silk-hq/components`' `Sheet`, for jsdom. The real sheet renders there (see
 * `silk-dom.ts`), with its travels skipped, since without layout one never ends; so it never
 * focuses anything on its own. This one keeps the parts of Silk's contract a page relies on, read
 * from its source (0.9.11):
 *
 * - the sheet is controlled only when both `presented` and `onPresentedChange` are given ("Required
 *   if `presented` is used"); with `presented` alone it stays closed, as Silk's does;
 * - a swipe down (`swipeSheetAway()`) asks to dismiss it, except with `sheetRole="alertdialog"`;
 * - the view has `sheetRole` as its role, and is named and described by `Sheet.Title` and
 *   `Sheet.Description`;
 * - while the view is up, everything outside it is inert (`inertOutside` defaults to true), and an
 *   inert element cannot take focus, as in a browser;
 * - once the opening travel ends, `onPresentAutoFocus` runs, and by default focuses the first
 *   focusable element in the view;
 * - Escape on the view asks to dismiss it (`onPresentedChange(false)`), as `onEscapeKeyDown` does by
 *   default, except with `sheetRole="alertdialog"`, which turns that off;
 * - when `presented` turns false, the view stays (and the page stays inert) until the closing
 *   travel ends, which a test ends with `finishSheetTravel()`; then, if focus was inside the view,
 *   `onDismissAutoFocus` runs, and by default focuses what was focused before the sheet opened.
 *
 * Use it with `vi.mock('@silk-hq/components', () => import('<path>/test/silk-sheet'))`.
 */
import {
  type HTMLAttributes,
  type ReactNode,
  createContext,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { createPortal } from 'react-dom'

interface AutoFocusEvent {
  nativeEvent: null
  focus: boolean
  changeDefault: (changed: { focus?: boolean }) => void
}
type AutoFocusHandler = { focus?: boolean } | ((event: AutoFocusEvent) => void)

/** Runs a Silk auto-focus handler and answers whether the default focus still happens. */
function runAutoFocus(handler: AutoFocusHandler | undefined): boolean {
  if (handler === undefined) return true
  if (typeof handler !== 'function') return handler.focus ?? true
  let focus = true
  handler({
    nativeEvent: null,
    focus,
    changeDefault: (changed) => (focus = changed.focus ?? focus),
  })
  return focus
}

// A browser does not focus an inert element; jsdom does. Model the browser.
// eslint-disable-next-line @typescript-eslint/unbound-method -- called with its element below
const nativeFocus = HTMLElement.prototype.focus
HTMLElement.prototype.focus = function focus(this: HTMLElement, options?: FocusOptions) {
  if (this.closest('[inert]')) return
  nativeFocus.call(this, options)
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'

const pendingTravels = new Set<() => void>()
const swipeables = new Set<() => void>()

/** Swipes every sheet that is up down, as a finger would: only one Silk lets go asks to close. */
export function swipeSheetAway() {
  ;[...swipeables].forEach((swipe) => swipe())
}

/** Ends every closing travel in progress, as the end of the sheet's animation would. */
export function finishSheetTravel() {
  const travels = [...pendingTravels]
  pendingTravels.clear()
  travels.forEach((end) => end())
}

interface RootContext {
  presented: boolean
  onPresentedChange: ((presented: boolean) => void) | undefined
  role: string | undefined
  titleId: string
  descriptionId: string
}
const Context = createContext<RootContext | null>(null)
const useRoot = () => {
  const root = use(Context)
  if (!root) throw new Error('Sheet part outside Sheet.Root')
  return root
}

interface RootProps extends HTMLAttributes<HTMLDivElement> {
  presented?: boolean
  onPresentedChange?: (presented: boolean) => void
  sheetRole?: string
  license?: string
  activeDetent?: number
  children?: ReactNode
}

function Root({ presented, onPresentedChange, sheetRole, children }: RootProps) {
  const titleId = useId()
  const descriptionId = useId()
  // Silk 0.9.11 follows `presented` only with a setter beside it; without one it is uncontrolled,
  // and with no trigger pressed it stays closed.
  const shown = presented !== undefined && onPresentedChange !== undefined ? presented : false
  return (
    <Context
      value={{ presented: shown, onPresentedChange, role: sheetRole, titleId, descriptionId }}
    >
      {children}
    </Context>
  )
}

function Portal({ children }: { children?: ReactNode }) {
  return createPortal(children, document.body)
}

interface ViewProps extends HTMLAttributes<HTMLDivElement> {
  nativeFocusScrollPrevention?: boolean
  inertOutside?: boolean
  onPresentAutoFocus?: AutoFocusHandler
  onDismissAutoFocus?: AutoFocusHandler
}

function View({
  nativeFocusScrollPrevention: _,
  inertOutside: __,
  onPresentAutoFocus,
  onDismissAutoFocus,
  children,
  ...rest
}: ViewProps) {
  const { presented, onPresentedChange, role, titleId, descriptionId } = useRoot()
  const [shown, setShown] = useState(presented)
  const viewRef = useRef<HTMLDivElement>(null)
  const beforeRef = useRef<Element | null>(null)
  const handlersRef = useRef({ onPresentAutoFocus, onDismissAutoFocus })
  useLayoutEffect(() => {
    handlersRef.current = { onPresentAutoFocus, onDismissAutoFocus }
  })

  if (presented && !shown) setShown(true)

  // Opening: remember the focus, make the page inert, and focus inside once the travel ends.
  useLayoutEffect(() => {
    if (!presented) return
    beforeRef.current ??= document.activeElement
    const view = viewRef.current
    if (!view) return
    const outside = [...document.body.children].filter((child) => !child.contains(view))
    outside.forEach((element) => element.setAttribute('inert', ''))
    return () => {
      if (!view.isConnected) outside.forEach((element) => element.removeAttribute('inert'))
    }
  }, [presented])

  useEffect(() => {
    if (!presented || role === 'alertdialog') return
    const swipe = () => onPresentedChange?.(false)
    swipeables.add(swipe)
    return () => {
      swipeables.delete(swipe)
    }
  }, [onPresentedChange, presented, role])

  useEffect(() => {
    if (!presented) return
    if (!runAutoFocus(handlersRef.current.onPresentAutoFocus)) return
    viewRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
  }, [presented])

  // Closing: the view and the inert page stay until the travel ends.
  useEffect(() => {
    if (presented || !shown) return
    const end = () => {
      const view = viewRef.current
      const focusWasInside = view?.contains(document.activeElement) ?? false
      document.querySelectorAll('[inert]').forEach((element) => element.removeAttribute('inert'))
      if (focusWasInside && runAutoFocus(handlersRef.current.onDismissAutoFocus)) {
        if (beforeRef.current instanceof HTMLElement) beforeRef.current.focus()
      }
      beforeRef.current = null
      setShown(false)
    }
    pendingTravels.add(end)
    return () => {
      pendingTravels.delete(end)
    }
  }, [presented, shown])

  if (!shown) return null
  return (
    <div
      ref={viewRef}
      role={role}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      tabIndex={-1}
      onKeyDown={(event) => {
        // Silk's `alertdialog` role turns Escape's dismissal off.
        if (event.key === 'Escape' && role !== 'alertdialog') onPresentedChange?.(false)
      }}
      {...rest}
    >
      {children}
    </div>
  )
}

function Part({ children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div {...rest}>{children}</div>
}

function Handle({ children: _, ...rest }: HTMLAttributes<HTMLButtonElement>) {
  // Disabled, as Silk draws it for a sheet with one detent.
  return <button type="button" disabled {...rest} />
}

function Title({ children, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2 id={useRoot().titleId} {...rest}>
      {children}
    </h2>
  )
}

function Description({ children, ...rest }: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p id={useRoot().descriptionId} {...rest}>
      {children}
    </p>
  )
}

export const Sheet = {
  Root,
  Portal,
  View,
  Backdrop: Part,
  Content: Part,
  BleedingBackground: Part,
  Handle,
  Title,
  Description,
  Trigger: Part,
}
