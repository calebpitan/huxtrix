import { relations } from 'drizzle-orm'

import { UserModel } from '../user/model'
import { DraftModel } from './model'

export const DraftRelations = relations(DraftModel.table, ({ one }) => ({
  author: one(UserModel.table, {
    fields: [DraftModel.table.authorId],
    references: [UserModel.table.id],
  }),
}))
