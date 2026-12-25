import { IMAGE_TYPES } from '@hux/content'

/**
 * The `accept` of every image input: the types the server takes, from the list it checks. A
 * picker offers only these; a file that gets past it (a drop, a renamed file) is still sniffed.
 */
export const IMAGE_ACCEPT = IMAGE_TYPES.join(',')
