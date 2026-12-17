/**
 * What one post body may cost to draw. Beyond each budget the content is still shown, in a cheaper
 * form: as text instead of a rendered equation, as plain code instead of coloured code.
 */

/** Element nesting a page draws. Deeper content is shown as its text. */
export const READABLE_MAX_DEPTH = 32

/** Nodes read from one body. The rest is cut, and the page says so. */
export const READABLE_MAX_NODES = 20_000

/** Characters in one code block beyond which it is shown without colours. */
export const CODE_HIGHLIGHT_MAX_BLOCK = 20_000

/** Characters of coloured code in one post. Later blocks are shown without colours. */
export const CODE_HIGHLIGHT_MAX_POST = 50_000

/** Equations rendered in one post. Later ones are shown as their source. */
export const EQUATION_MAX_COUNT = 200

/** Characters of equation source rendered in one post. Later equations are shown as source. */
export const EQUATION_MAX_POST = 50_000

/** Characters of one equation's source. A longer one is shown as source. */
export const EQUATION_MAX_LENGTH = 4_000

/** Characters of a link's address. A longer link is shown as its text. */
export const LINK_MAX_LENGTH = 2_048

/** Indent levels of a list. */
export const LIST_MAX_INDENT = 8
