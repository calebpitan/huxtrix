---
name: react-components
description: >-
  Code conventions for React components in huxtrix: props declared as an interface, and event
  handlers longer than one line declared as named handle* const arrow functions. Use when writing,
  changing, or reviewing a component in apps/www.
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

A handler of one short statement may stay inline as an arrow function:
`onClick={() => setOpen(true)}`, `onClick={() => onSelect(item.id)}`. That includes a call that
passes a `.map` item to a named handler.

Any longer handler, with more than one statement, a branch, or a body that does not fit on one line,
is a named `const` holding an arrow function in the component body, passed by name.

Use `const`, not a `function` declaration. A handler then has the same shape whether or not it is
wrapped in `useCallback`, and it cannot be called above the line that declares it, so a component
reads top to bottom: state, derived values, handlers, JSX. Components and helpers that are not
handlers, such as `step` or `choose`, stay `function` declarations.

Name a named handler `handle` plus the event it handles: the prop it is passed to, without `on`.
`onClick` gets `handleClick`, `onRemove` gets `handleRemove`, `onDragStart` gets `handleDragStart`.
When one component has two handlers for the same event, put the target between: `handleTitleChange`
and `handleSubtitleChange`, `handlePreviousClick` and `handleNextClick`. Do not name a local handler
`onX`; that name belongs to props.

```tsx
// Do
const handleRemove = (index: number) => {
  const path = run.paths[index]
  if (path) removeImage(editor, path)
}

return (
  <>
    <ImageGrid onRemove={editing ? handleRemove : undefined} />
    <Button onClick={() => setOpen(true)}>Open</Button>
  </>
)

// Don't
return (
  <ImageGrid
    onRemove={(index) => {
      const path = run.paths[index]
      if (path) removeImage(editor, path)
    }}
  />
)
```

For a list, keep the per-item call inline and the logic in one named handler:
`onClick={() => handleHighlightClick(highlight)}`. Do not make a component for each item only to
avoid that arrow.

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
