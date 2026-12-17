import { relations } from 'drizzle-orm'

import { PostTagModel } from '../postTag/model'
import { SpaceModel } from '../space/model'
import { UserModel } from '../user/model'
import { PostModel } from './model'

export const PostRelations = relations(PostModel.table, ({ one, many }) => ({
  author: one(UserModel.table, {
    fields: [PostModel.table.authorId],
    references: [UserModel.table.id],
  }),
  space: one(SpaceModel.table, {
    fields: [PostModel.table.spaceId],
    references: [SpaceModel.table.id],
  }),
  postTags: many(PostTagModel.table),
}))
