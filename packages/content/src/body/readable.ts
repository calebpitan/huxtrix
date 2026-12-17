import { isHighlightedCodeLanguage } from '../code-languages'
import { formatCalendarDate } from '../dates'
import { BODY_FORMAT } from '../limits'
import {
  CODE_HIGHLIGHT_MAX_BLOCK,
  CODE_HIGHLIGHT_MAX_POST,
  EQUATION_MAX_COUNT,
  EQUATION_MAX_LENGTH,
  EQUATION_MAX_POST,
  LINK_MAX_LENGTH,
  LIST_MAX_INDENT,
  READABLE_MAX_DEPTH,
  READABLE_MAX_NODES,
} from './limits'
import {
  READABLE_MARKS,
  type ReadableBlock,
  type ReadableBody,
  type ReadableCodeBlock,
  type ReadableImageRef,
  type ReadableImageSource,
  type ReadableInline,
  type ReadableList,
  type ReadableListItem,
  type ReadableListItemContent,
  type ReadableParagraph,
  type ReadableText,
} from './types'

/**
 * Reduces a stored post body, which its author controls, to what the page draws.
 *
 * The result holds only the node types and keys in `./types`, every text is a string, and every
 * element has a child, so Plate's static renderer, which throws on a malformed node, never sees
 * one. Nothing is trusted: a link keeps only an absolute `http:`, `https:` or `mailto:` address,
 * an image is drawn only from `images` (the post's own ready assets) by its `assetId`, a code
 * block keeps only a language the editor's picker offers, and an indent-style list becomes a
 * classic list, so no stored string reaches a `style`. Suggestions are accepted: a suggested
 * removal is dropped at any level, never shown as text. A type this code does not know is shown
 * as its text. Depth, node count, equations and coloured code each have a budget (`./limits`).
 *
 * It never throws for any JSON value. Every recursive path (blocks, inlines, list items, lists in
 * lists) stops at `READABLE_MAX_DEPTH` and the node budget; text deeper than that is collected
 * without recursion.
 */
export function readableBody(
  body: unknown,
  bodyFormat: number,
  images: ReadonlyMap<string, ReadableImageSource>,
): ReadableBody {
  if (bodyFormat !== BODY_FORMAT || !Array.isArray(body)) return { status: 'unreadable' }

  const reader = new Reader(images)
  const nodes = reader.blocks(body, 0)
  while (nodes.length > 0 && isEmptyParagraph(nodes[nodes.length - 1])) nodes.pop()

  return { status: 'ok', nodes, truncated: reader.truncated }
}

type Rec = Record<string, unknown>

function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isLeaf(node: Rec): boolean {
  return typeof node.text === 'string'
}

function childrenOf(node: Rec): unknown[] {
  return Array.isArray(node.children) ? node.children : []
}

/** Types that sit inside a line of text. */
const INLINE_TYPES = new Set(['a', 'inline_equation', 'date', 'mention'])
const LIST_TYPES = new Set(['ul', 'ol', 'taskList'])
const HEADINGS: Record<string, 'h1' | 'h2' | 'h3'> = {
  h1: 'h1',
  h2: 'h2',
  h3: 'h3',
  h4: 'h3',
  h5: 'h3',
  h6: 'h3',
}
/** Indent-style list markers, as the slash menu writes them, and the classic list each becomes */
const INDENT_LISTS: Record<string, 'ul' | 'ol' | 'taskList'> = {
  disc: 'ul',
  decimal: 'ol',
  todo: 'taskList',
}
const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

function isInlineContent(node: unknown): boolean {
  if (!isRecord(node)) return true
  if (isLeaf(node)) return true
  return typeof node.type === 'string' && INLINE_TYPES.has(node.type)
}

/** A suggestion an author left in the text: a removal is dropped, as if accepted. */
function isRemovedLeaf(leaf: Rec): boolean {
  for (const key of Object.keys(leaf)) {
    if (!key.startsWith('suggestion_')) continue
    const data = leaf[key]
    if (isRecord(data) && data.type === 'remove') return true
  }
  return false
}

function isRemovedBlock(node: Rec): boolean {
  return isRecord(node.suggestion) && node.suggestion.type === 'remove'
}

function isEmptyParagraph(node: ReadableBlock | undefined): boolean {
  return (
    node?.type === 'p' &&
    node.children.every((child) => !('type' in child) && child.text.trim() === '')
  )
}

function emptyParagraph(): ReadableParagraph {
  return { type: 'p', children: [{ text: '' }] }
}

function readableUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > LINK_MAX_LENGTH) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (!LINK_PROTOCOLS.has(url.protocol)) return null
  // A user name or password in an address is never shown to a reader.
  url.username = ''
  url.password = ''
  return url.href
}

function readableDate(node: Rec): string {
  const value = typeof node.date === 'string' ? node.date : node.rawDate
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : formatCalendarDate(date)
}

function marksOf(leaf: Rec): Omit<ReadableText, 'text'> {
  const marks: Omit<ReadableText, 'text'> = {}
  for (const mark of READABLE_MARKS) {
    if (leaf[mark] === true) marks[mark] = true
  }
  return marks
}

interface PendingListItem {
  level: number
  kind: 'ul' | 'ol' | 'taskList'
  checked: boolean | undefined
  content: ReadableInline[]
}

class Reader {
  truncated = false
  #nodes = READABLE_MAX_NODES
  #codeChars = 0
  #equations = 0
  #equationChars = 0

  constructor(private readonly images: ReadonlyMap<string, ReadableImageSource>) {}

  /** Counts one node read. False once the budget is spent: the caller stops. */
  #take(): boolean {
    if (this.#nodes <= 0) {
      this.truncated = true
      return false
    }
    this.#nodes--
    return true
  }

  /**
   * The text under a node, without recursion: leaves in order, with a line break between blocks.
   * Removed suggestions are left out. Every node read counts against the budget.
   */
  text(node: unknown): string {
    const parts: string[] = []
    const stack: unknown[] = [node]
    while (stack.length > 0) {
      const item = stack.pop()
      if (item === BREAK) {
        parts.push('\n')
        continue
      }
      if (!isRecord(item) || !this.#take()) {
        if (this.truncated) break
        continue
      }
      if (isLeaf(item)) {
        if (!isRemovedLeaf(item)) parts.push(item.text as string)
        continue
      }
      if (isRemovedBlock(item)) continue
      if (item.type === 'date') {
        parts.push(readableDate(item))
        continue
      }
      const children = childrenOf(item)
      const blocks = children.some((child) => !isInlineContent(child))
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push(children[i])
        if (blocks && i > 0) stack.push(BREAK)
      }
    }
    return parts.join('')
  }

  inlines(children: unknown[], depth: number): ReadableInline[] {
    const out: ReadableInline[] = []
    for (const child of children) {
      if (this.truncated) break
      if (!isRecord(child)) continue

      if (isLeaf(child)) {
        if (!this.#take()) break
        if (!isRemovedLeaf(child)) out.push({ text: child.text as string, ...marksOf(child) })
        continue
      }
      if (isRemovedBlock(child)) {
        if (!this.#take()) break
        continue
      }

      if (depth >= READABLE_MAX_DEPTH) {
        const text = this.text(child)
        if (text) out.push({ text })
        continue
      }
      if (!this.#take()) break

      switch (child.type) {
        case 'a': {
          const texts = this.inlines(childrenOf(child), depth + 1).flatMap((inline) =>
            'type' in inline ? [{ text: inlineText(inline) }] : [inline],
          )
          if (texts.every((text) => text.text === '')) break
          const url = readableUrl(child.url)
          if (url) out.push({ type: 'a', url, children: texts })
          else out.push(...texts)
          break
        }
        case 'inline_equation':
        case 'equation':
          out.push(this.#equation(child, 'inline'))
          break
        case 'date': {
          const text = readableDate(child)
          if (text) out.push({ text })
          break
        }
        default: {
          const text = this.text({ children: childrenOf(child) })
          if (text) out.push({ text })
        }
      }
    }
    return out
  }

  #equation(node: Rec, as: 'inline'): ReadableInline
  #equation(node: Rec, as: 'block'): ReadableBlock
  #equation(node: Rec, as: 'inline' | 'block'): ReadableInline | ReadableBlock {
    const tex = typeof node.texExpression === 'string' ? node.texExpression : ''
    const fits =
      tex.length <= EQUATION_MAX_LENGTH &&
      this.#equations < EQUATION_MAX_COUNT &&
      this.#equationChars + tex.length <= EQUATION_MAX_POST

    if (!fits) {
      // Over the budget: shown as its source, which costs nothing to draw.
      const source: ReadableText = { text: tex, code: true }
      return as === 'inline' ? source : { type: 'p', children: [source] }
    }

    this.#equations++
    this.#equationChars += tex.length
    return as === 'inline'
      ? { type: 'inline_equation', texExpression: tex, children: [{ text: '' }] }
      : { type: 'equation', texExpression: tex, children: [{ text: '' }] }
  }

  #paragraph(children: unknown[], depth: number): ReadableParagraph {
    const inlines = this.inlines(children, depth + 1)
    return { type: 'p', children: inlines.length > 0 ? inlines : [{ text: '' }] }
  }

  #code(node: Rec): ReadableCodeBlock | null {
    const lines: ReadableCodeBlock['children'] = []
    let chars = 0
    for (const line of childrenOf(node)) {
      if (this.truncated) break
      const text = isRecord(line) ? this.text(line) : ''
      chars += text.length
      lines.push({ type: 'code_line', children: [{ text }] })
    }
    if (lines.length === 0) lines.push({ type: 'code_line', children: [{ text: '' }] })

    const block: ReadableCodeBlock = { type: 'code_block', children: lines }
    if (
      isHighlightedCodeLanguage(node.lang) &&
      chars <= CODE_HIGHLIGHT_MAX_BLOCK &&
      this.#codeChars + chars <= CODE_HIGHLIGHT_MAX_POST
    ) {
      this.#codeChars += chars
      block.lang = node.lang
    }
    return block
  }

  #list(node: Rec, kind: 'ul' | 'ol' | 'taskList', depth: number): ReadableList | null {
    const items: ReadableListItem[] = []
    for (const child of childrenOf(node)) {
      if (this.truncated) break
      if (!isRecord(child)) continue
      if (isRemovedBlock(child)) {
        if (!this.#take()) break
        continue
      }
      if (child.type === 'li' && !isLeaf(child)) {
        if (!this.#take()) break
        items.push(this.#item(child, kind, depth + 1))
        continue
      }
      if (typeof child.type === 'string' && LIST_TYPES.has(child.type) && !isLeaf(child)) {
        // A list straight inside a list belongs to the item before it. Past the depth bound it is
        // one item of its text, like every other kind of nesting.
        if (depth >= READABLE_MAX_DEPTH) {
          const text = this.text(child)
          if (text) items.push({ type: 'li', children: [lic([{ text }])] })
          continue
        }
        if (!this.#take()) break
        const nested = this.#list(child, child.type as ReadableList['type'], depth + 1)
        if (!nested) continue
        const last = items[items.length - 1]
        if (last) last.children.push(nested)
        else items.push({ type: 'li', children: [lic([]), nested] })
        continue
      }
      items.push({ type: 'li', children: [lic(this.#lineOf(child, depth + 1))] })
    }
    return items.length > 0 ? { type: kind, children: items } : null
  }

  #item(node: Rec, kind: ReadableList['type'], depth: number): ReadableListItem {
    const children: ReadableListItem['children'] = []
    const loose: unknown[] = []
    const flush = () => {
      if (loose.length === 0) return
      children.push(lic(this.inlines(loose.splice(0), depth + 1)))
    }

    for (const child of childrenOf(node)) {
      if (this.truncated) break
      if (isInlineContent(child)) {
        loose.push(child)
        continue
      }
      flush()
      const record = child as Rec
      if (isRemovedBlock(record)) {
        if (!this.#take()) break
        continue
      }
      if (depth >= READABLE_MAX_DEPTH) {
        children.push(lic([{ text: this.text(record) }]))
        continue
      }
      if (record.type === 'lic' || record.type === 'p') {
        if (!this.#take()) break
        children.push(lic(this.inlines(childrenOf(record), depth + 1)))
        continue
      }
      if (typeof record.type === 'string' && LIST_TYPES.has(record.type)) {
        if (!this.#take()) break
        const nested = this.#list(record, record.type as ReadableList['type'], depth + 1)
        if (nested) children.push(nested)
        continue
      }
      children.push(lic(this.#lineOf(record, depth + 1)))
    }
    flush()
    if (children.length === 0) children.push(lic([]))

    const item: ReadableListItem = { type: 'li', children }
    if (kind === 'taskList') item.checked = node.checked === true
    return item
  }

  /** Anything else in a list item, as one line of its text. */
  #lineOf(node: unknown, depth: number): ReadableInline[] {
    if (isInlineContent(node)) return this.inlines([node], depth)
    const text = this.text(node)
    return text ? [{ text }] : []
  }

  #image(node: Rec): ReadableImageRef {
    const source = typeof node.assetId === 'string' ? this.images.get(node.assetId) : undefined
    return source
      ? {
          status: 'ready',
          url: source.url,
          width: source.width,
          height: source.height,
          animated: source.animated,
        }
      : { status: 'missing' }
  }

  blocks(children: unknown[], depth: number): ReadableBlock[] {
    const out: ReadableBlock[] = []
    const loose: unknown[] = []
    let run: ReadableImageRef[] = []
    let listItems: PendingListItem[] = []

    const flushLoose = () => {
      if (loose.length === 0) return
      const inlines = this.inlines(loose.splice(0), depth + 1)
      if (inlines.length > 0) out.push({ type: 'p', children: inlines })
    }
    const flushRun = () => {
      if (run.length === 0) return
      out.push({ type: 'img', images: run, children: [{ text: '' }] })
      run = []
    }
    const flushList = () => {
      if (listItems.length === 0) return
      out.push(...indentLists(listItems))
      listItems = []
    }
    const flushAll = () => {
      flushLoose()
      flushRun()
      flushList()
    }

    for (const child of children) {
      if (this.truncated) break
      if (!isRecord(child)) continue

      if (isInlineContent(child)) {
        flushRun()
        flushList()
        loose.push(child)
        continue
      }
      if (isRemovedBlock(child)) {
        if (!this.#take()) break
        continue
      }

      if (child.type === 'img') {
        flushLoose()
        flushList()
        if (!this.#take()) break
        run.push(this.#image(child))
        continue
      }

      if (
        child.type === 'p' &&
        typeof child.listStyleType === 'string' &&
        Object.hasOwn(INDENT_LISTS, child.listStyleType) &&
        depth < READABLE_MAX_DEPTH
      ) {
        flushLoose()
        flushRun()
        if (!this.#take()) break
        const kind = INDENT_LISTS[child.listStyleType]
        if (!kind) continue
        listItems.push({
          level: indentOf(child.indent),
          kind,
          checked: kind === 'taskList' ? child.checked === true : undefined,
          content: this.inlines(childrenOf(child), depth + 1),
        })
        continue
      }

      flushAll()

      if (depth >= READABLE_MAX_DEPTH) {
        const text = this.text(child)
        if (text) out.push({ type: 'p', children: [{ text }] })
        continue
      }
      if (!this.#take()) break

      const type = typeof child.type === 'string' ? child.type : ''
      if (type === 'p') {
        out.push(this.#paragraph(childrenOf(child), depth))
      } else if (Object.hasOwn(HEADINGS, type)) {
        out.push({
          type: HEADINGS[type] ?? 'h3',
          children: this.#paragraph(childrenOf(child), depth).children,
        })
      } else if (type === 'blockquote') {
        const inner = childrenOf(child)
        const quoted = inner.every(isInlineContent)
          ? [this.#paragraph(inner, depth)]
          : this.blocks(inner, depth + 1)
        out.push({ type: 'blockquote', children: quoted.length > 0 ? quoted : [emptyParagraph()] })
      } else if (type === 'hr') {
        out.push({ type: 'hr', children: [{ text: '' }] })
      } else if (type === 'code_block') {
        const code = this.#code(child)
        if (code) out.push(code)
      } else if (type === 'equation') {
        out.push(this.#equation(child, 'block'))
      } else if (LIST_TYPES.has(type)) {
        const list = this.#list(child, type as ReadableList['type'], depth)
        if (list) out.push(list)
      } else {
        // A type this code does not know: its blocks if it holds any, else its text. An empty one
        // (a table of contents, an embed) is left out.
        const inner = childrenOf(child)
        if (inner.length > 0 && !inner.every(isInlineContent)) {
          out.push(...this.blocks(inner, depth + 1))
        } else {
          const text = this.text({ children: inner })
          if (text.trim()) out.push({ type: 'p', children: [{ text }] })
        }
      }
    }

    flushAll()
    return out
  }
}

const BREAK = Symbol('break')

function lic(children: ReadableInline[]): ReadableListItemContent {
  return { type: 'lic', children: children.length > 0 ? children : [{ text: '' }] }
}

function inlineText(inline: ReadableInline): string {
  if (!('type' in inline)) return inline.text
  if (inline.type === 'inline_equation') return inline.texExpression
  return inline.children.map((child) => child.text).join('')
}

function indentOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) return 1
  return Math.min(value, LIST_MAX_INDENT)
}

/** Turns a run of indent-style list paragraphs into nested classic lists. */
function indentLists(items: PendingListItem[]): ReadableList[] {
  const roots: ReadableList[] = []
  const stack: Array<{ level: number; list: ReadableList }> = []

  for (const item of items) {
    while (stack.length > 0 && (stack[stack.length - 1]?.level ?? 0) > item.level) stack.pop()

    let top = stack[stack.length - 1]
    if (top?.level === item.level && top.list.type !== item.kind) {
      stack.pop()
      top = stack[stack.length - 1]
    }

    if (!top || top.level < item.level) {
      const list: ReadableList = { type: item.kind, children: [] }
      const parentItem = top?.list.children[top.list.children.length - 1]
      if (parentItem) parentItem.children.push(list)
      else roots.push(list)
      stack.push({ level: item.level, list })
      top = stack[stack.length - 1]
    }

    const li: ReadableListItem = { type: 'li', children: [lic(item.content)] }
    if (item.kind === 'taskList') li.checked = item.checked === true
    top?.list.children.push(li)
  }

  return roots
}
