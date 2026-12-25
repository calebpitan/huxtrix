import { POST_GRAPHEME_LIMIT, graphemeCount, platePlainText } from '@hux/content'
import type { PublishBlock, PublishProblem, PublishProblemReason } from '@hux/trpc'

import type { Draft } from '@/compositions/editor/TextEditorProvider'
import { draftBodyNodes } from '@/compositions/editor/draft-body'

/** What a block the page cannot publish is called, in "<name> can't be published yet." */
const BLOCK_NAMES: Record<Exclude<PublishBlock, 'list' | 'other'>, string> = {
  toggle: 'Toggle lists',
  callout: 'Callouts',
  toc: 'A table of contents',
  columns: 'Columns',
  date: 'Dates',
  table: 'Tables',
  embed: 'Embeds',
  heading: 'Headings smaller than heading 3',
}

function blockText(block: PublishBlock | undefined): string {
  if (block === 'list') {
    return 'This list was added from the / menu and can’t be published. Delete it and add it again from the toolbar.'
  }
  if (block === undefined || block === 'other') {
    return 'Part of this post can’t be published. Remove anything you didn’t type yourself.'
  }
  return `${BLOCK_NAMES[block]} can’t be published yet. Remove it, then publish.`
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
  'tags-too-many': 'Remove tags until there are 5.',
  'image-not-usable': 'This image can’t be used. Remove it and add it again.',
  'image-uploading': 'An image is still uploading. Wait for it to finish, then publish.',
  'media-too-many': 'A post can have up to 10 images.',
  'article-has-gallery':
    'This article has images that were added as a post and aren’t shown here. Switch to Post and choose Turn this into an article to bring them along, or remove them there.',
  'body-too-many-images': 'This post has more than 200 images. Remove some, then publish.',
  'body-unreadable': 'This draft can’t be opened here, so it can’t be published.',
  'body-has-suggestions': 'This post holds suggested changes. Accept or reject them, then publish.',
  'body-link-invalid':
    'A link’s address can’t be used. Links must start with http://, https:// or mailto:, and show some text.',
  'body-too-deep': 'This post is nested too deeply. Bring some lists or quotes up a level.',
  'body-too-long': 'This post is too long to publish. Split it into two posts.',
  'body-equation-too-long': 'An equation is longer than 4,000 characters. Shorten it.',
  'body-too-many-equations': 'This post has more equations than a page can show. Remove some.',
  'post-body-not-short':
    'This post still holds content from the article editor that the composer doesn’t show. Edit the post’s text, or switch to Article to publish all of it.',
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
