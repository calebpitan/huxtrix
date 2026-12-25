import { type SQL, and, asc, eq, isNull, or, sql } from 'drizzle-orm'

import { PostEntity, PostEntityMapper } from '../entities/post'
import { Visibility } from '../schema/limits'
import type { PostDict } from '../schema/post/model'
import { PostModel } from '../schema/post/model'
import { SpaceModel } from '../schema/space/model'
import { DatabaseSession } from '../type'

const posts = PostModel.table
const spaces = SpaceModel.table

/**
 * Who may read a published post, written once. Every read for a reader, a single post now and a
 * list later, builds on these two conditions, so the rule cannot differ between them.
 */
export const PostReadRule = {
  /** Not deleted, and published by the database's clock: a future `published_at` is not yet. */
  published(): SQL {
    return sql`(${posts.deletedAt} IS NULL AND ${posts.publishedAt} <= now())`
  },

  /**
   * The viewer may read it: it is for everyone, or the viewer wrote it. A signed-out viewer
   * (`null`) is never the author. A list adds this as a condition; a single read asks for it as a
   * value, so a refusal can be told apart from a missing post.
   */
  mayRead(viewerId: string | null): SQL {
    if (viewerId === null) return sql`(${posts.visibility} = ${Visibility.everyone})`
    return sql`(${posts.visibility} = ${Visibility.everyone} OR ${posts.authorId} = ${viewerId})`
  },
}

/** The columns of a published post a reader's page is built from. The body is not parsed. */
export type ReadablePostRow = Pick<
  PostDict,
  | 'id'
  | 'authorId'
  | 'type'
  | 'title'
  | 'subtitle'
  | 'bodyFormat'
  | 'excerpt'
  | 'wordCount'
  | 'slug'
  | 'coverAssetId'
  | 'media'
  | 'visibility'
  | 'publishedAt'
> & {
  /** The stored body, as the author's editor wrote it. Reduce it before drawing it. */
  body: unknown
  /** The name of the post's space, or null for a short post published outside one */
  spaceName: string | null
}

/** One published post for one viewer: the row, a refusal, or nothing at that address. */
export type PublishedPostRead =
  | { verdict: 'readable'; post: ReadablePostRow }
  | { verdict: 'members-only' }
  | { verdict: 'not-found' }

/**
 * Where a reader looks for a post: the author's article by slug, the author's post by id, or
 * both, for a segment that could be either (a lower-case id is also a possible slug). With both,
 * the article with that slug wins.
 */
export type PublishedPostAddress = { slug: string; id?: string } | { slug?: undefined; id: string }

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

  /**
   * For publish: writes a post, or writes nothing and answers undefined when the author already
   * has an article with this slug. Only that conflict yields (`ON CONFLICT (author_id, slug) WHERE
   * slug IS NOT NULL DO NOTHING`, inferring the partial `uq_posts_author_id_slug`); any other
   * refusal, such as a second post for the draft, raises as {@link create} does. A short post has
   * no slug, so it never yields.
   */
  async createUnlessSlugTaken(values: PostCreateInput): Promise<PostEntity | undefined> {
    const [row] = await this.createUnlessSlugTakenQuery(values).returning()
    return row ? PostEntityMapper.from(row) : undefined
  }

  /** The insert {@link createUnlessSlugTaken} sends, without its returning list, for a test. */
  createUnlessSlugTakenQuery(values: PostCreateInput) {
    return this.#session
      .insert(posts)
      .values(values)
      .onConflictDoNothing({
        target: [posts.authorId, posts.slug],
        where: sql`${posts.slug} IS NOT NULL`,
      })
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
   * The author's published post at `address`, as `viewerId` may see it, in one statement. The
   * database decides both whether the post is there ({@link PostReadRule.published}) and whether
   * this viewer may read it ({@link PostReadRule.mayRead}). A refused post gives only its verdict:
   * none of its columns leave this method. Served by `uq_posts_author_id_slug` or the primary key.
   */
  async findPublished(
    authorId: string,
    address: PublishedPostAddress,
    viewerId: string | null,
  ): Promise<PublishedPostRead> {
    const bySlug = address.slug === undefined ? undefined : eq(posts.slug, address.slug)
    const byId = address.id === undefined ? undefined : eq(posts.id, address.id)
    const at = bySlug && byId ? or(bySlug, byId) : (bySlug ?? byId)
    const mayRead = PostReadRule.mayRead(viewerId)
    const [row] = await this.#session
      .select({
        mayRead: sql<boolean>`(${mayRead})`.mapWith(Boolean),
        id: posts.id,
        authorId: posts.authorId,
        type: posts.type,
        title: posts.title,
        subtitle: posts.subtitle,
        // Up to 1 MB: read only for a viewer who may read it, in the same statement.
        body: sql<unknown>`CASE WHEN ${mayRead} THEN ${posts.body} END`,
        bodyFormat: posts.bodyFormat,
        excerpt: posts.excerpt,
        wordCount: posts.wordCount,
        slug: posts.slug,
        coverAssetId: posts.coverAssetId,
        media: posts.media,
        visibility: posts.visibility,
        publishedAt: posts.publishedAt,
        spaceName: spaces.name,
      })
      .from(posts)
      .leftJoin(spaces, eq(spaces.id, posts.spaceId))
      .where(and(eq(posts.authorId, authorId), at, PostReadRule.published()))
      // A short post has no slug, so `slug = $s` is null for it: `IS TRUE` puts the article first.
      .orderBy(bySlug ? sql`(${bySlug}) IS TRUE DESC` : asc(posts.id))
      .limit(1)

    if (!row) return { verdict: 'not-found' }
    if (!row.mayRead) return { verdict: 'members-only' }

    const { mayRead: allowed, ...post } = row
    void allowed
    return { verdict: 'readable', post }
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
