import { relations } from 'drizzle-orm'

import { PostModel } from '../post/model'
import { TagModel } from '../tag/model'
import { PostTagModel } from './model'

export const PostTagRelations = relations(PostTagModel.table, ({ one }) => ({
  post: one(PostModel.table, {
    fields: [PostTagModel.table.postId],
    references: [PostModel.table.id],
  }),
  tag: one(TagModel.table, {
    fields: [PostTagModel.table.tagId],
    references: [TagModel.table.id],
  }),
}))
