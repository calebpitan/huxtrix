import z from 'zod'

import { type PostTagDict, PostTagModel } from '../schema/postTag/model'
import { DeepReadonly } from '../type'
import { ID } from './base'

export type PostTagEntity = DeepReadonly<z.infer<typeof PostTagEntity>>

/** A tag on a post, at its position in the author's order. A reader sees the tag, not the link. */
export const PostTagEntity = z.object({
  postId: ID,
  tagId: ID,
  position: z.int().min(0),
})

export const PostTagEntityMapper = {
  /** Map an entity from its corresponding model */
  from: (model: PostTagDict | PostTagModel): PostTagEntity => {
    return PostTagEntity.parse({
      postId: model.postId,
      tagId: model.tagId,
      position: model.position,
    })
  },

  /** Map an entity into its corresponding model */
  into: (entity: PostTagEntity): PostTagModel => {
    return new PostTagModel({ ...entity })
  },
}
