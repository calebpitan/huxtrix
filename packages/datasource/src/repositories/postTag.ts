import { and, asc, eq, isNull } from 'drizzle-orm'

import { PostTagModel } from '../schema/postTag/model'
import { TagModel } from '../schema/tag/model'
import { DatabaseSession } from '../type'

const postTags = PostTagModel.table
const tags = TagModel.table

/** The tags a post carries, in the author's order. */
export class PostTagRepository<S extends DatabaseSession> {
  readonly #session: S

  constructor(session: S) {
    this.#session = session
  }

  /**
   * Makes `tagIds`, in this order, the post's tags. More than the tag limit is refused by
   * `ck_post_tags_position`, and a repeated tag by `pk_post_tags`.
   */
  async replaceForPost(postId: string, tagIds: readonly string[]): Promise<void> {
    await this.#session.delete(postTags).where(eq(postTags.postId, postId))
    if (tagIds.length === 0) return

    await this.#session
      .insert(postTags)
      .values(tagIds.map((tagId, position) => ({ postId, tagId, position })))
  }

  /** The post's tag ids, in the author's order. */
  async tagIdsOf(postId: string): Promise<string[]> {
    const rows = await this.#session
      .select({ tagId: postTags.tagId })
      .from(postTags)
      .where(eq(postTags.postId, postId))
      .orderBy(asc(postTags.position))

    return rows.map((row) => row.tagId)
  }

  /**
   * The names of the post's tags, in the author's order. At most the tag limit, by its check. A
   * tag the site removed (`deleted_at` set) is left out, as `TagRepository.suggest` leaves it out;
   * the link stays, so the tag shows again once restored.
   */
  async tagNamesOf(postId: string): Promise<string[]> {
    const rows = await this.#session
      .select({ name: tags.name })
      .from(postTags)
      .innerJoin(tags, eq(tags.id, postTags.tagId))
      .where(and(eq(postTags.postId, postId), isNull(tags.deletedAt)))
      .orderBy(asc(postTags.position))

    return rows.map((row) => row.name)
  }
}
