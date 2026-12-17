import { and, eq, isNull } from 'drizzle-orm'

import { PostEntity, PostEntityMapper } from '../entities/post'
import { PostModel } from '../schema/post/model'
import { DatabaseSession } from '../type'

const posts = PostModel.table

/** What publish writes. The id is generated here; `publishedAt` defaults to now. */
export type PostCreateInput = Omit<
  typeof posts.$inferInsert,
  'id' | 'createdAt' | 'updatedAt' | 'deletedAt'
>

/**
 * Published posts. A post is public, so it may be read by id; the members-only rule is applied by
 * the caller after the read. There is no update and no delete: unpublishing and editing are later
 * work, and will come with their own owner-scoped methods. Reads skip unpublished posts.
 */
export class PostRepository<S extends DatabaseSession> {
  readonly #session: S

  constructor(session: S) {
    this.#session = session
  }

  /** Writes a post. A refused write names its constraint: read it with `constraintViolation`. */
  async create(values: PostCreateInput): Promise<PostEntity> {
    const [row] = await this.#session.insert(posts).values(values).returning()
    if (!row) throw new Error('PostRepository.create: the insert returned no row')
    return PostEntityMapper.from(row)
  }

  /** The published post with this id, or undefined. */
  async find(id: string): Promise<PostEntity | undefined> {
    const [row] = await this.#session
      .select()
      .from(posts)
      .where(and(eq(posts.id, id), isNull(posts.deletedAt)))

    return row ? PostEntityMapper.from(row) : undefined
  }

  /** The author's published article with this slug, or undefined. Served by `uq_posts_author_id_slug`. */
  async findByAuthorSlug(authorId: string, slug: string): Promise<PostEntity | undefined> {
    const [row] = await this.#session
      .select()
      .from(posts)
      .where(and(eq(posts.authorId, authorId), eq(posts.slug, slug), isNull(posts.deletedAt)))

    return row ? PostEntityMapper.from(row) : undefined
  }

  /**
   * The author's post published from this draft, or undefined: how a retried publish finds the
   * first attempt. Served by `uq_posts_draft_id`. Includes an unpublished post, so a retry never
   * writes a second one.
   */
  async findByDraftId(authorId: string, draftId: string): Promise<PostEntity | undefined> {
    const [row] = await this.#session
      .select()
      .from(posts)
      .where(and(eq(posts.authorId, authorId), eq(posts.draftId, draftId)))

    return row ? PostEntityMapper.from(row) : undefined
  }
}
