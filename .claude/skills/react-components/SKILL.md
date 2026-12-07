---
name: react-components
description: >-
  Code conventions for React components in huxtrix: props declared as an interface, and event
  handlers declared as named handle* const arrow functions instead of inline arrows. Use when
  writing, changing, or reviewing a component in apps/www.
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

## Event handlers are named const arrow functions

Declare every event handler in the component body as a `const` holding an arrow function, then pass
it by name. Do not write an arrow function in JSX, even a one-line one.

Use `const`, not a `function` declaration. A handler then has the same shape whether or not it is
wrapped in `useCallback`, and it cannot be called above the line that declares it, so a component
reads top to bottom: state, derived values, handlers, JSX. Components and helpers that are not
handlers, such as `step` or `choose`, stay `function` declarations.

Name it `handle` plus the event it handles: the prop it is passed to, without `on`. `onClick` gets
`handleClick`, `onRemove` gets `handleRemove`, `onDragStart` gets `handleDragStart`. When one
component has two handlers for the same event, put the target between: `handleTitleChange` and
`handleSubtitleChange`, `handlePreviousClick` and `handleNextClick`.

```tsx
// Do
const handleRemove = (index: number) => {
  const path = run.paths[index]
  if (path) removeImage(editor, path)
}

return <ImageGrid onRemove={editing ? handleRemove : undefined} />

// Don't
return <ImageGrid onRemove={editing ? (index) => removeImage(editor, run.paths[index]) : undefined} />
```

A handler that a child calls per item takes the item's index or id as an argument, rather than being
closed over the item in a `.map`. The child passes its own index back: `onOpen(index)`. When the
item is a plain element, such as a `Button` in a list, make it a small unexported component that
owns its `handleClick` and calls `onSelect(item.id)`.

A function that a handler and another caller share, such as a select action that both a click and an
arrow key run, is the handler: name it `handleSelect` and call it from the other place.

Wrap a handler in `useCallback` only when it is a dependency of an effect or memo, or is passed to a
child that is memoized. The `handle` name still applies.

A render prop, such as `action={(url) => <Button />}`, is not an event handler. Declare it the same
way, `const renderAction = (url: string) => …`, or make the markup its own component. The `render`
of react-hook-form's `FormField` stays inline, as the shadcn form docs write it. So does an inline
server action, `action={async () => { 'use server' … }}`.

## Split large markup

When one component renders a portal, a dialog, and several controls, keep the exported component
small and move the pieces into components that are not exported, in the same file. A control that
repeats with only its label, icon, and position changing is one component with props.
