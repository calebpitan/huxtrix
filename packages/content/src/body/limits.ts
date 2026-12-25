/**
 * What one post body may cost to draw. Beyond each budget the content is still shown, in a cheaper
 * form: as text instead of a rendered equation, as plain code instead of coloured code.
 */

/** Element nesting a page draws. Deeper content is shown as its text. */
export const READABLE_MAX_DEPTH = 32

/**
 * Nodes read from one body. The rest is cut, and the page says so. Drawing costs about 38 µs and
 * 190 bytes of HTML a node, paid on every view: 5,000 nodes is about 0.26 s and 1 MB, where a real
 * 10,000-word article is about 2,000 nodes.
 */
export const READABLE_MAX_NODES = 5_000

/**
 * Characters in one code block beyond which it is shown without colours. Several grammars the
 * picker offers are quadratic on simple repeated input: `livescript` took 184 ms at 5,000
 * characters, 721 ms at 10,000 and 3,013 ms at 20,000; `c`, `cpp` and `arduino` about 2 s at
 * 20,000. Colouring is paid on every view, so the block bound keeps one block near 0.2 s.
 */
export const CODE_HIGHLIGHT_MAX_BLOCK = 5_000

/**
 * Characters of coloured code in one post. Later blocks are shown without colours. Two blocks at
 * the block bound: the worst post found costs about 0.4 s.
 */
export const CODE_HIGHLIGHT_MAX_POST = 10_000

/** Equations rendered in one post. Later ones are shown as their source. */
export const EQUATION_MAX_COUNT = 200

/**
 * Characters of equation source rendered in one post. Later equations are shown as source. KaTeX
 * writes about 98 bytes of HTML a source character: 10,000 is about 1 MB of page.
 */
export const EQUATION_MAX_POST = 10_000

/** Characters of one equation's source. A longer one is shown as source. */
export const EQUATION_MAX_LENGTH = 4_000

/** Characters of a link's address. A longer link is shown as its text. */
export const LINK_MAX_LENGTH = 2_048

/** Indent levels of a list. */
export const LIST_MAX_INDENT = 8

/**
 * Images one post may show, its cover and gallery included. The post's page reads at most this
 * many, so publish refuses a post with more.
 */
export const POST_IMAGE_LIMIT = 200

/**
 * Element nesting publish accepts, a top-level block being level 1. Below the reader's
 * {@link READABLE_MAX_DEPTH}, so the reader never flattens an accepted body to text.
 */
export const PUBLISH_MAX_DEPTH = READABLE_MAX_DEPTH - 2
