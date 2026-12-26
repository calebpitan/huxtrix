import {
  EQUATION_MAX_LENGTH,
  MEDIA_LIMIT,
  POST_GRAPHEME_LIMIT,
  POST_IMAGE_LIMIT,
  TAG_LIMIT,
  graphemeCount,
  platePlainText,
} from '@hux/content'
import type { PublishBlock, PublishProblem, PublishProblemReason } from '@hux/trpc'

import type { Draft } from '@/compositions/editor/TextEditorProvider'
import { draftBodyNodes } from '@/compositions/editor/draft-body'
import type { ImageField } from '@/compositions/editor/publish-uploads'

/**
 * What a block the page cannot publish is called, in "<name> can't be published yet.", and whether
 * the name is plural ("Remove them") or one thing ("Remove it").
 */
const BLOCK_NAMES: Record<Exclude<PublishBlock, 'list' | 'other'>, [string, 'them' | 'it']> = {
  toggle: ['Toggle lists', 'them'],
  callout: ['Callouts', 'them'],
  toc: ['A table of contents', 'it'],
  columns: ['Columns', 'them'],
  date: ['Dates', 'them'],
  table: ['Tables', 'them'],
  embed: ['Embeds', 'them'],
  heading: ['Headings smaller than heading 3', 'them'],
}

/** A count as the page writes it: 4,000. */
const count = (value: number) => value.toLocaleString('en-US')

/** What the page says while an upload of the draft is still in flight. */
export const IMAGE_UPLOADING_TEXT =
  'An image is still uploading. Wait for it to finish, then publish.'

function blockText(block: PublishBlock | undefined): string {
  if (block === 'list') {
    return 'This list was added from the / menu and can’t be published. Delete it and add it again from the toolbar.'
  }
  if (block === undefined || block === 'other') {
    return 'Part of this post can’t be published. Remove anything you didn’t type yourself.'
  }
  const [name, pronoun] = BLOCK_NAMES[block]
  return `${name} can’t be published yet. Remove ${pronoun}, then publish.`
}

/** The characters past the limit, by the composer's own count. */
function overBy(draft: Draft): number {
  const nodes = draftBodyNodes(draft.body) ?? []
  return graphemeCount(platePlainText(nodes)) - POST_GRAPHEME_LIMIT
}

const TEXT: Record<
  Exclude<PublishProblemReason, 'body-unsupported-block' | 'body-empty' | 'post-too-long'>,
  string
> = {
  'author-no-username': 'Choose a username before you publish.',
  'title-missing': 'Add a title before you publish.',
  'space-missing': 'Choose a space.',
  'space-not-found': 'This space no longer exists. Choose another.',
  'tags-too-many': `Remove tags until there are ${TAG_LIMIT}.`,
  'image-not-usable': 'This image can’t be used. Remove it and add it again.',
  'image-uploading': IMAGE_UPLOADING_TEXT,
  'media-too-many': `A post can have up to ${MEDIA_LIMIT} images.`,
  'article-has-gallery':
    'This article has images that were added as a post and aren’t shown here. Switch to Post and choose Turn this into an article to bring them along, or remove them there.',
  'body-too-many-images': `This post has more than ${count(POST_IMAGE_LIMIT)} images. Remove some, then publish.`,
  'body-unreadable': 'This draft can’t be opened here, so it can’t be published.',
  'body-has-suggestions': 'This post holds suggested changes. Accept or reject them, then publish.',
  'body-link-invalid':
    'A link’s address can’t be used. Links must start with http://, https:// or mailto:, and show some text.',
  'body-too-deep': 'This post is nested too deeply. Bring some lists or quotes up a level.',
  'body-too-long': 'This post is too long to publish. Split it into two posts.',
  'body-equation-too-long': `An equation is longer than ${count(EQUATION_MAX_LENGTH)} characters. Shorten it.`,
  'body-too-many-equations': 'This post has more equations than a page can show. Remove some.',
  'post-body-not-short':
    'This draft holds more than a post can show: only one paragraph of it appears here. Make it an article to publish all of it.',
}

/** The text the page shows beside a problem's field. */
export function publishProblemText(problem: PublishProblem, draft: Draft): string {
  switch (problem.reason) {
    case 'body-unsupported-block':
      return blockText(problem.block)
    case 'body-empty':
      return draft.type === 'post'
        ? 'Write something or add an image.'
        : 'Write something before you publish.'
    case 'post-too-long': {
      const over = Math.max(overBy(draft), 1)
      return `Posts can be up to ${POST_GRAPHEME_LIMIT} characters. This one is ${over} over.`
    }
    default:
      return TEXT[problem.reason]
  }
}

/** The text for an upload of the draft that failed (`PublishUploads.settle`). */
export const UPLOAD_FAILED_TEXT = 'An image didn’t upload. Remove it or try again.'

/**
 * The text for a failed upload of `field`, read on a page that does not show that field: the
 * publish step for an article's body. It says where the image is and how to get there; a refused
 * file has no Retry, so it does not offer one.
 */
export function uploadFailedText(field: ImageField, type: Draft['type']): string {
  if (field !== 'body') return UPLOAD_FAILED_TEXT
  return `An image in the ${type === 'article' ? 'article' : 'post'} didn’t upload. Go back to editing to see why.`
}
