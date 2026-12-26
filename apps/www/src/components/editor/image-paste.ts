import type { Descendant } from 'platejs'

import type { SessionImages } from '@/lib/uploads/images'

import { imageNodeOf, isImageNode, refOfImageNode } from './image-ref'

/** What the author reads when a paste or a drop lost its images */
export const PASTE_NOTES = {
  linked: "Images from links can't be added. Upload the file instead.",
  foreign: (count: number) =>
    count === 1
      ? "An image from another draft or page wasn't added. Upload the file instead."
      : `${count} images from another draft or page weren't added. Upload the files instead.`,
} as const

/**
 * A pasted fragment with every image node this session can keep, as a reference and nothing else:
 * a node's own `url` is dropped (the editor never loads an address a node carries), a node with no
 * reference is dropped, and so is one the session cannot draw (an upload of another tab or page
 * load, or an image a complete listing does not have). An image the listing cannot vouch for is
 * kept, unknown. Returns how many were dropped.
 */
export function keepableFragment(
  fragment: Descendant[],
  images: SessionImages | null,
): { fragment: Descendant[]; dropped: number } {
  let dropped = 0
  const walk = (nodes: Descendant[]): Descendant[] =>
    nodes.flatMap((node): Descendant[] => {
      if (isImageNode(node)) {
        const ref = refOfImageNode(node)
        if (!ref || !images || images.dropsOnPaste(ref)) {
          dropped += 1
          return []
        }
        return [imageNodeOf(ref) as Descendant]
      }
      if (typeof node === 'object' && 'children' in node && Array.isArray(node.children)) {
        return [{ ...node, children: walk(node.children as Descendant[]) } as Descendant]
      }
      return [node]
    })
  return { fragment: walk(fragment), dropped }
}

/**
 * Every element that draws an image from an address: `<img>` (the parser makes `<image>` one too),
 * a `<picture>` and its `<source>`s, SVG's `<image>`, and an image button
 */
const IMAGE_ELEMENTS = 'img, image, picture, source, input[type="image" i]'

/**
 * Pasted HTML without its images: their text stays, and no image element is left to become a
 * node. Read by the browser's own parser, in a document that loads nothing, so an attribute that
 * holds `>` or a tag the parser renames cannot slip past.
 */
export function htmlWithoutImages(html: string): { html: string; removed: boolean } {
  const document = new DOMParser().parseFromString(html, 'text/html')
  const found = document.querySelectorAll(IMAGE_ELEMENTS)
  if (found.length === 0) return { html, removed: false }
  for (const element of found) element.remove()
  return { html: document.documentElement.outerHTML, removed: true }
}

/**
 * The same transfer, with its HTML read through {@link htmlWithoutImages}. Every other read goes to
 * the real one, bound to it, so the editor's own paste handling sees no difference.
 */
export function transferWithoutHtmlImages(data: DataTransfer): {
  data: DataTransfer
  removed: boolean
} {
  const html = data.getData('text/html')
  if (!html) return { data, removed: false }
  const { html: stripped, removed } = htmlWithoutImages(html)
  if (!removed) return { data, removed: false }
  const proxy = new Proxy(data, {
    get(target, property) {
      if (property === 'getData') {
        return (type: string) => (type === 'text/html' ? stripped : target.getData(type))
      }
      const value: unknown = Reflect.get(target, property, target)
      return typeof value === 'function' ? (value as CallableFunction).bind(target) : value
    },
  })
  return { data: proxy, removed: true }
}
