import type { ReactNode } from 'react'

import { BaseCodeBlockPlugin } from '@platejs/code-block'

import { NodeApi, type TElement, type TText, createSlatePlugin } from 'platejs'
import type { SlateElementProps, SlateLeafProps } from 'platejs/static'
import { SlateElement, SlateLeaf } from 'platejs/static'

import { BodyStaticPlugins } from '@/components/editor/static/body-static-plugins'
import { CodeBlockElementStatic } from '@/components/ui/code-block-node-static'
import { CONFLICT_COPY } from '@/compositions/editor/draft-save-copy'
import { cn } from '@/lib/utils'

import { type DiffMark, UNCHANGED_RUN } from './draft-compare'

/** The look of text only on one side: underline or strike-through, never colour alone. */
const ONLY_DEVICE = 'bg-emerald-500/15 text-foreground underline decoration-2 underline-offset-4'
const ONLY_SAVED =
  'bg-rose-500/15 text-foreground line-through decoration-2 decoration-rose-700 dark:decoration-rose-300'

function SpokenSide({ side }: { side: 'insert' | 'delete' }) {
  return (
    <span className="sr-only">
      {side === 'insert' ? CONFLICT_COPY.onlyDevice : CONFLICT_COPY.onlySaved}:{' '}
    </span>
  )
}

type DiffLeafNode = TText & DiffMark

/** Text only on one side, as `ins` or `del`, with the side said first for a screen reader. */
function DiffLeaf(props: SlateLeafProps<DiffLeafNode>) {
  const type = props.leaf.diffOperation?.type
  if (type === 'insert' || type === 'delete') {
    return (
      <SlateLeaf
        {...props}
        as={type === 'insert' ? 'ins' : 'del'}
        className={cn(type === 'insert' ? ONLY_DEVICE : ONLY_SAVED)}
      >
        <SpokenSide side={type} />
        {props.children}
      </SlateLeaf>
    )
  }
  // Only its marks changed: the text is on both sides, drawn as this device has it.
  return (
    <SlateLeaf {...props} className="underline decoration-dotted underline-offset-4">
      {props.children}
      <span className="sr-only"> (formatting changed)</span>
    </SlateLeaf>
  )
}

const DiffLeafPlugin = createSlatePlugin({
  key: 'diff',
  node: { isLeaf: true, component: DiffLeaf },
})

/** What an element-level change says, by the property it changed. */
function updateNote(properties: Record<string, unknown>): string {
  const keys = Object.keys(properties)
  if (keys.includes('type')) return 'Kind of block changed'
  if (keys.includes('checked')) return 'Ticked or unticked'
  if (keys.includes('texExpression')) return 'Equation changed'
  if (keys.includes('assetId')) return 'Image changed'
  if (keys.includes('lang')) return 'Code language changed'
  return 'Changed'
}

const INLINE = new Set(['a', 'inline_equation'])
/** Parts of a block that must stay where they are in the markup (a list item in its list). */
const PARTS = new Set(['li', 'lic', 'code_line'])

function BlockChange({ element, children }: { element: TElement & DiffMark; children: ReactNode }) {
  const operation = element.diffOperation
  if (!operation) return children
  if (operation.type === 'update') {
    return (
      <div className="border-muted-foreground/40 my-1 border-s-2 ps-3">
        <p className="text-muted-foreground text-xs font-medium">
          {updateNote(operation.newProperties)}
        </p>
        {children}
      </div>
    )
  }
  const Tag = operation.type === 'insert' ? 'ins' : 'del'
  return (
    <Tag
      className={cn(
        'my-1 block border-s-4 ps-3 no-underline',
        operation.type === 'insert'
          ? 'border-emerald-600 bg-emerald-500/10'
          : 'border-rose-600 bg-rose-500/10 [&_*]:line-through',
      )}
    >
      <SpokenSide side={operation.type} />
      {NodeApi.string(element) === '' && !hasVoid(element) ? (
        <span className="text-muted-foreground text-xs italic" contentEditable={false}>
          {CONFLICT_COPY.emptyBlock}
        </span>
      ) : null}
      {children}
    </Tag>
  )
}

/** Whether the element holds a void (an image, an equation, a rule): it draws, with no text. */
function hasVoid(element: TElement): boolean {
  return (
    element.children.some(
      (child) => 'type' in child && (VOIDS.has(String(child.type)) || hasVoid(child as TElement)),
    ) || VOIDS.has(element.type)
  )
}

const VOIDS = new Set(['img', 'equation', 'inline_equation', 'hr'])

/**
 * Wraps each element `computeDiff` marked: a whole block or inline only on one side, or one whose
 * properties changed. A list item or a code line is wrapped inside itself, so the list stays a list.
 */
const DiffElementPlugin = createSlatePlugin({
  key: 'diffElement',
  render: {
    aboveNodes: ({ element }) => {
      const marked = element as TElement & DiffMark
      if (!marked.diffOperation || PARTS.has(marked.type) || INLINE.has(marked.type)) return
      return function Above({ children }: { children: ReactNode }) {
        return <BlockChange element={marked}>{children}</BlockChange>
      }
    },
    belowNodes: ({ element }) => {
      const marked = element as TElement & DiffMark
      if (!marked.diffOperation || !PARTS.has(marked.type)) return
      return function Below({ children }: { children: ReactNode }) {
        return <BlockChange element={marked}>{children}</BlockChange>
      }
    },
  },
})

type LinkNode = TElement & DiffMark & { url?: string }

/**
 * A link is not followed here. When it is only on one side, its address is shown too: the same
 * words struck and inserted say nothing when only the address differs.
 */
function DiffLink(props: SlateElementProps<LinkNode>) {
  const type = props.element.diffOperation?.type
  const oneSided = type === 'insert' || type === 'delete'
  const Tag = type === 'insert' ? 'ins' : type === 'delete' ? 'del' : 'span'
  return (
    <SlateElement {...props} as="span" className="underline underline-offset-4">
      <Tag className={cn(oneSided && (type === 'insert' ? ONLY_DEVICE : ONLY_SAVED))}>
        {oneSided ? <SpokenSide side={type} /> : null}
        {props.children}
        {oneSided && props.element.url ? (
          <span className="text-muted-foreground text-xs"> ({props.element.url})</span>
        ) : null}
      </Tag>
    </SlateElement>
  )
}

type TexNode = TElement & DiffMark & { texExpression?: string }

/** An equation, as its TeX: the difference between two is in the source. */
function DiffEquation(props: SlateElementProps<TexNode>) {
  return (
    <SlateElement {...props}>
      <code className="bg-muted my-2 block rounded px-2 py-1 text-sm" contentEditable={false}>
        {props.element.texExpression}
      </code>
      {props.children}
    </SlateElement>
  )
}

function DiffInlineEquation(props: SlateElementProps<TexNode>) {
  const type = props.element.diffOperation?.type
  const oneSided = type === 'insert' || type === 'delete'
  const Tag = type === 'insert' ? 'ins' : type === 'delete' ? 'del' : 'span'
  return (
    <SlateElement {...props} as="span">
      <Tag className={cn(oneSided && (type === 'insert' ? ONLY_DEVICE : ONLY_SAVED))}>
        {oneSided ? <SpokenSide side={type} /> : null}
        <code className="bg-muted rounded px-1 text-sm" contentEditable={false}>
          {props.element.texExpression}
        </code>
      </Tag>
      {props.children}
    </SlateElement>
  )
}

/** An image, as a labelled placeholder: the comparison cannot show the pictures yet. */
function DiffImage(props: SlateElementProps) {
  return (
    <SlateElement {...props}>
      <div
        role="img"
        aria-label="Image"
        contentEditable={false}
        className="bg-muted text-muted-foreground my-2 flex h-16 items-center justify-center rounded text-sm"
      >
        Image
      </div>
      {props.children}
    </SlateElement>
  )
}

/** A run of blocks both sides hold as they are, folded to one line (`collapseUnchanged`). */
function DiffUnchangedRun(props: SlateElementProps<TElement & { count?: number }>) {
  return (
    <SlateElement {...props}>
      <p
        contentEditable={false}
        data-component="diff-unchanged"
        className="text-muted-foreground my-2 border-y border-dashed py-1 text-center text-xs"
      >
        {CONFLICT_COPY.unchanged(props.element.count ?? 0)}
      </p>
      {props.children}
    </SlateElement>
  )
}

/**
 * What the conflict dialog draws the compared body with: the shared static plugins, code without
 * highlighting, links that are not followed, equations as their TeX, images as placeholders, and
 * the marks of `computeDiff`.
 */
export const DraftDiffKit = [
  ...BodyStaticPlugins,
  BaseCodeBlockPlugin.withComponent(CodeBlockElementStatic),
  createSlatePlugin({ key: 'a', node: { isElement: true, isInline: true, component: DiffLink } }),
  createSlatePlugin({
    key: 'equation',
    node: { isElement: true, isVoid: true, component: DiffEquation },
  }),
  createSlatePlugin({
    key: 'inline_equation',
    node: { isElement: true, isInline: true, isVoid: true, component: DiffInlineEquation },
  }),
  createSlatePlugin({ key: 'img', node: { isElement: true, isVoid: true, component: DiffImage } }),
  createSlatePlugin({
    key: UNCHANGED_RUN,
    node: { isElement: true, isVoid: true, component: DiffUnchangedRun },
  }),
  DiffLeafPlugin,
  DiffElementPlugin,
]
