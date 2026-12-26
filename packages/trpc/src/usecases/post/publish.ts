import {
  MEDIA_LIMIT,
  POST_IMAGE_LIMIT,
  TAG_LIMIT,
  type UnsupportedBlock,
  articleSlug,
  checkPublishableBody,
  excerptOf,
  isBlank,
  normalizeTag,
  publishedBodyText,
  publishedWordCount,
  readableBody,
} from '@hux/content'
import {
  AssetStatus,
  type DraftEntity,
  ID,
  type PostCreateInput,
  type PostEntity,
  PostType,
  Visibility,
} from '@hux/datasource'
import { getLogger } from '@hux/logger'

import { Effect } from 'effect'
import z from 'zod'

import { DraftNotFoundError } from '../../server/errors/draft/not-found'
import { PostNotPublishableError } from '../../server/errors/post/not-publishable'
import { PublishConflictError } from '../../server/errors/post/publish-conflict'
import type { PublishField, PublishProblem } from '../../server/errors/reasons'
import {
  AssetRepositoryDep,
  DraftRepositoryDep,
  PostRepositoryDep,
  PostTagRepositoryDep,
  SpaceRepositoryDep,
  TagRepositoryDep,
  UserRepositoryDep,
} from '../../services/injection'
import { REVISION_MAX } from '../draft/input'

/** What `post.publish` takes: the draft, and the revision the author's page last confirmed. */
export const publishPostInput = z
  .object({
    draftId: ID,
    revision: z.int().min(1).max(REVISION_MAX),
  })
  .strict()

export type PublishPostInput = z.infer<typeof publishPostInput>

/** Where the post is: enough for the app to build its address with `Links.post`. */
export interface PublishPostResult {
  status: 'published'
  post: { id: string; type: PostEntity['type']; slug: string | null }
  /** The author's username, read at publish: the post's address starts with it. */
  username: string
}

type Outcome = 'published' | 'repeated' | 'conflict' | 'refused' | 'not-found'

interface Done {
  result: PublishPostResult
  outcome: Extract<Outcome, 'published' | 'repeated'>
}

/** The author's username, which a post's address needs. */
function usernameOf(authorId: string) {
  return Effect.gen(function* () {
    const users = yield* UserRepositoryDep
    const user = yield* Effect.promise(() => users.find(authorId))
    return user?.username ?? null
  })
}

/**
 * The answer for a post that exists. Its author had a username to publish, and a username can be
 * changed but not removed, so a post whose author has none is a defect.
 */
function answerFor(post: PostEntity, outcome: Done['outcome']) {
  return Effect.gen(function* () {
    const username = yield* usernameOf(post.authorId)
    if (username === null) return yield* Effect.die(new Error('a published author has no username'))
    const result: PublishPostResult = {
      status: 'published',
      post: { id: post.id, type: post.type, slug: post.slug },
      username,
    }
    return { result, outcome } satisfies Done
  })
}

/**
 * A post found by its draft: the answer, or `draft-not-found` for a post that was deleted after it
 * was published. That draft is gone and its post is not the author's to open, the same as a draft
 * that never was.
 */
function repeated(post: PostEntity) {
  if (post.deletedAt !== null) return Effect.fail(new DraftNotFoundError())
  return answerFor(post, 'repeated')
}

/** The tags an article publishes: normalized, the empty ones and repeats dropped, in order. */
function tagSlugsOf(tags: readonly string[]): string[] {
  return [...new Set(tags.map(normalizeTag).filter((slug) => slug !== ''))]
}

interface Images {
  /** Every image the post holds, once each: the cover, the gallery, then the body's */
  ids: string[]
  /** Which field names each image, for its problem */
  fields: [PublishField, string][]
}

function imagesOf(cover: string | null, media: readonly string[], body: readonly string[]): Images {
  const fields: [PublishField, string][] = [
    ...(cover ? [['cover', cover] as [PublishField, string]] : []),
    ...media.map((id) => ['media', id] as [PublishField, string]),
    ...body.map((id) => ['body', id] as [PublishField, string]),
  ]
  return { ids: [...new Set(fields.map(([, id]) => id))], fields }
}

/**
 * Every problem that keeps the draft from publishing, in the order of `PUBLISH_FIELDS`: the author,
 * the title, the space, the tags, the cover, the gallery (its count, then its images), then the
 * body (its nodes' problems, then its images', then the image budget). Reads only the author's own
 * rows: an image that is another person's answers as one that does not exist.
 */
function problemsOf(draft: DraftEntity, username: string | null) {
  return Effect.gen(function* () {
    const article = draft.type === PostType.article
    const problems: PublishProblem[] = []
    const add = (field: PublishField, reason: PublishProblem['reason'], block?: UnsupportedBlock) =>
      problems.push(block ? { field, reason, block } : { field, reason })

    if (username === null) add('author', 'author-no-username')
    if (article && isBlank(draft.title)) add('title', 'title-missing')

    if (article && draft.spaceId === null) add('space', 'space-missing')
    if (draft.spaceId !== null) {
      const spaces = yield* SpaceRepositoryDep
      const spaceId = draft.spaceId
      // A soft-deleted space is not one: `exists` leaves it out.
      if (!(yield* Effect.promise(() => spaces.exists(spaceId)))) add('space', 'space-not-found')
    }

    if (article && tagSlugsOf(draft.tags).length > TAG_LIMIT) add('tags', 'tags-too-many')

    const media = article ? [] : draft.media
    const check = checkPublishableBody(draft.body, draft.bodyFormat, {
      kind: article ? 'article' : 'post',
      hasMedia: media.length > 0,
    })

    const images = imagesOf(article ? draft.coverAssetId : null, media, check.imageIds)
    const imageProblems: PublishProblem[] = []
    if (images.ids.length > 0) {
      const assets = yield* AssetRepositoryDep
      const statuses = yield* Effect.promise(() =>
        assets.statusesForDraft(images.ids, draft.authorId, draft.id),
      )
      for (const [field, id] of images.fields) {
        const status = statuses.get(id)
        if (status === AssetStatus.ready) continue
        const reason = status === AssetStatus.pending ? 'image-uploading' : 'image-not-usable'
        imageProblems.push({ field, reason })
      }
    }
    const imagesOfField = (field: PublishField) =>
      problems.push(...imageProblems.filter((problem) => problem.field === field))

    imagesOfField('cover')

    if (article && draft.media.length > 0) add('media', 'article-has-gallery')
    if (!article && draft.media.length > MEDIA_LIMIT) add('media', 'media-too-many')
    imagesOfField('media')

    for (const problem of check.problems) add('body', problem.reason, problem.block)
    imagesOfField('body')
    if (images.ids.length > POST_IMAGE_LIMIT) add('body', 'body-too-many-images')

    return { problems, images, article }
  })
}

/** The post's row, and the slug base's new suffix on each call. */
function postValues(draft: DraftEntity, article: boolean, imageIds: { cover: string | null }) {
  const read = readableBody(draft.body, draft.bodyFormat, new Map())
  // The check accepted the body, and an accepted body always reads.
  const nodes = read.status === 'ok' ? read.nodes : []
  const title = article ? draft.title.trim() : ''
  const subtitle = article ? draft.subtitle.trim() : ''
  const bodyText = publishedBodyText(nodes)
  const type = article ? PostType.article : PostType.post

  return (slug: string | null) => ({
    authorId: draft.authorId,
    draftId: draft.id,
    type,
    title,
    subtitle,
    // Stored as the draft holds it, byte for byte: publish never rewrites a body.
    body: draft.body as PostCreateInput['body'],
    bodyFormat: draft.bodyFormat,
    bodyText,
    excerpt: excerptOf({ type, subtitle, nodes }),
    wordCount: publishedWordCount(title, subtitle, bodyText),
    slug,
    spaceId: draft.spaceId,
    coverAssetId: imageIds.cover,
    media: article ? [] : [...draft.media],
    // A short post outside a space has no members to keep it for: it is for everyone.
    visibility: draft.spaceId === null ? Visibility.everyone : draft.visibility,
    rewardsEnabled: draft.rewardsEnabled,
  })
}

/** Writes the post, and on a taken slug draws one new suffix. Two losses (2^-80) are a defect. */
function insertPost(values: ReturnType<typeof postValues>, title: string | null) {
  return Effect.gen(function* () {
    const posts = yield* PostRepositoryDep
    for (let attempt = 0; attempt < 2; attempt++) {
      const slug = title === null ? null : articleSlug(title)
      const post = yield* Effect.promise(() => posts.createUnlessSlugTaken(values(slug)))
      if (post) return post
    }
    return yield* Effect.die(new Error('two generated slugs were both taken'))
  })
}

function publish(authorId: string, input: PublishPostInput) {
  return Effect.gen(function* () {
    const posts = yield* PostRepositoryDep
    const drafts = yield* DraftRepositoryDep

    // 1. The draft, locked at the revision the author's page confirmed. No draft is a retry, a
    // publish that lost a race, a draft at another revision, or none of the author's.
    const draft = yield* Effect.promise(() =>
      drafts.lockForPublish(input.draftId, authorId, input.revision),
    )
    if (!draft) {
      const own = yield* Effect.promise(() => drafts.findOwned(input.draftId, authorId))
      if (own) return yield* Effect.fail(new PublishConflictError())
      // A publish that won a race has committed by now: this is a new statement, and sees it.
      const published = yield* Effect.promise(() => posts.findByDraftId(authorId, input.draftId))
      if (published) return yield* repeated(published)
      return yield* Effect.fail(new DraftNotFoundError())
    }

    // 2. Every problem at once. Nothing has been written, so a refusal leaves the draft as it is.
    const username = yield* usernameOf(authorId)
    const { problems, images, article } = yield* problemsOf(draft, username)
    if (problems.length > 0) return yield* Effect.fail(new PostNotPublishableError({ problems }))

    // 3 and 4. The derived values, and the post.
    const cover = article ? draft.coverAssetId : null
    const post = yield* insertPost(
      postValues(draft, article, { cover }),
      article ? draft.title.trim() : null,
    )

    // 5. The tags, made where missing in slug order, then the post's in the author's order.
    if (article) {
      const slugs = tagSlugsOf(draft.tags)
      if (slugs.length > 0) {
        const tags = yield* TagRepositoryDep
        const postTags = yield* PostTagRepositoryDep
        const found = yield* Effect.promise(() => tags.ensure(slugs))
        yield* Effect.promise(() =>
          postTags.replaceForPost(
            post.id,
            found.map((tag) => tag.id),
          ),
        )
      }
    }

    // 6. The images become the post's. They were locked in step 2, so every one is marked.
    if (images.ids.length > 0) {
      const assets = yield* AssetRepositoryDep
      const marked = yield* Effect.promise(() =>
        assets.attachToPost({
          postId: post.id,
          ownerId: authorId,
          draftId: draft.id,
          assetIds: images.ids,
        }),
      )
      if (marked.length !== images.ids.length) {
        return yield* Effect.die(new Error('a locked image was not attached'))
      }
    }

    // 7. The draft is gone. Its other images lose their draft, and the cleanup removes them.
    if (!(yield* Effect.promise(() => drafts.deleteOwned(draft.id, authorId)))) {
      return yield* Effect.die(new Error('the locked draft was not deleted'))
    }

    return yield* answerFor(post, 'published')
  })
}

function problemCounts(problems: readonly PublishProblem[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const problem of problems) counts[problem.reason] = (counts[problem.reason] ?? 0) + 1
  return counts
}

/**
 * Publishes the author's draft as a post, in the mutation's one transaction: all of it or none.
 *
 * 1. The draft is locked `FOR UPDATE` at `revision`. With no draft: another revision is
 *    `publish-conflict`; a post from the draft (a retry, a second press, or a publish that won a
 *    race) is the answer; anything else is `draft-not-found`.
 * 2. Every problem is collected (`post-not-publishable`), the images locked `FOR SHARE`.
 * 3. The body is stored as the draft holds it, with its text, excerpt, word count and, for an
 *    article, a new slug.
 * 4. The post is written: a new id, with the draft's id in `draft_id`.
 * 5. The tags are found or made in slug order, then written in the author's order.
 * 6. The images are marked as the post's.
 * 7. The draft is deleted.
 *
 * One log line, `post publish`, holds codes, counts and ids only: never a title, a body or a tag.
 */
export function publishPostUseCase(authorId: string, input: PublishPostInput) {
  const started = Date.now()
  const line = (fields: Record<string, unknown>) =>
    getLogger().info('post publish', {
      draftId: input.draftId,
      ...fields,
      durationMs: Date.now() - started,
    })

  return publish(authorId, input).pipe(
    Effect.tap(({ result, outcome }) =>
      Effect.sync(() => line({ postId: result.post.id, outcome })),
    ),
    Effect.tapError((error) =>
      Effect.sync(() => {
        if (error instanceof PostNotPublishableError) {
          line({ outcome: 'refused' satisfies Outcome, problems: problemCounts(error.problems) })
        } else if (error instanceof PublishConflictError) {
          line({ outcome: 'conflict' satisfies Outcome })
        } else {
          line({ outcome: 'not-found' satisfies Outcome })
        }
      }),
    ),
    Effect.map(({ result }) => result),
  )
}
