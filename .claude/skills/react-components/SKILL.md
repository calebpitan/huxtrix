---
name: react-components
description: >-
  Code conventions for React components in huxtrix: props declared as an interface, and event
  handlers that are more than a short inline call declared as named handle* const arrow functions,
  named for what they do. Use when writing, changing, or reviewing a component in apps/www.
---

# React components

These rules sit beside the file and placement rules in `CLAUDE.md`. Shadcn files in
`apps/www/src/components/ui/` keep what the CLI wrote; the rules apply to app code.

## Props are an interface

Declare a component's props as an `interface` named after the component with a `Props` suffix. Do
not type the props inline in the parameter list, and do not use a `type` alias for them.

```tsx
// Do
interface ImageGridCellProps {
  url: string
  onOpen: (index: number) => void
}

export function ImageGridCell({ url, onOpen }: ImageGridCellProps) {}

// Don't
export function ImageGridCell({ url, onOpen }: { url: string; onOpen: (index: number) => void }) {}
```

Export the interface only when another module uses it. A props interface that extends element props
uses `extends`, as in `interface ArticleEditorProps extends ComponentProps<'div'>`.

Keep a `type` only where an interface cannot say it: a union, such as discriminated props for two
variants, an indexed or mapped type, or a plain alias of another type with nothing added, such as
`type TopBarProps = ComponentProps<'header'>`. An empty interface that only extends fails lint.

## Event handlers

Use judgment, not a line count, to decide between an inline arrow and a named handler. Length is the
first thing to look at, not the rule.

Keep it inline when it reads well in the JSX: one call, or two short statements such as
`setActive(item)` and `setOpen(true)` on a list item. A handler that needs the item of a `.map` can
also be a `const` declared inside the `.map` callback and passed by name.

Make it a named handler in the component body when the logic is substantive enough to hide the
markup, when more than one element or event uses it, or when it carries business logic worth a name:
saving, posting, previewing.

Do not declare a handler and then wrap it in another inline arrow only to pass an argument. Declare
it where the argument is in scope, or keep the whole thing inline.

Use `const`, not a `function` declaration. A handler then has the same shape whether or not it is
wrapped in `useCallback`, and it cannot be called above the line that declares it, so a component
reads top to bottom: state, derived values, handlers, JSX. Components and helpers that are not
handlers, such as `step` or `choose`, stay `function` declarations.

### Naming

Name a handler `handle` plus what it does: `handleSaveDraft`, `handlePreview`, `handleConvert`,
`handleRemoveCover`, `handleJoinToggle`. A reader learns the action from the name, not the DOM
event. Use the event name only when the handler is the event plumbing itself and has no better name:
`handleKeyDown` for arrow-key navigation, `handleOpenChange`, `handleDragOver`.

Do not name a local handler `onX`; that name belongs to props.

```tsx
// Do
const handleSaveDraft = () => {
  editor.controller.save()
  editor.markSaved()
}

return <Button onClick={handleSaveDraft}>Save draft</Button>

// Don't: the name says the event, not the action
const handleClick = () => {
  editor.controller.save()
  editor.markSaved()
}
```

Wrap a handler in `useCallback` only when it is a dependency of an effect or memo, or is passed to a
child that is memoized. The `handle` name still applies.

The `render` of react-hook-form's `FormField` stays inline, as the shadcn form docs write it. So
does an inline server action, `action={async () => { 'use server' … }}`.

## Split a component only for a reason

A file holds more than its one exported component only when splitting gives each piece a single
responsibility: the exported component would otherwise own a portal, a dialog with its own state and
effects, and several controls at once. The pieces stay unexported, beside the component that renders
them, because they are not reusable at that size. A control that repeats with only its label, icon,
and position changing is one such piece.

Do not split for its own sake, such as wrapping one list item or one button in a component to give
it a named handler.
