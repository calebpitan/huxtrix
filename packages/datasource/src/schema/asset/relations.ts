import { relations } from 'drizzle-orm'

import { UserModel } from '../user/model'
import { AssetModel } from './model'

export const AssetRelations = relations(AssetModel.table, ({ one }) => ({
  owner: one(UserModel.table, {
    fields: [AssetModel.table.ownerId],
    references: [UserModel.table.id],
  }),
}))
