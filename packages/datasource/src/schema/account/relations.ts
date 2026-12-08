import { relations } from 'drizzle-orm'

import { UserDict, UserModel } from '../user/model'
import { AccountModel } from './model'

// A type, not an interface: AccountDict must satisfy Record<string, unknown>, which an interface does not
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
export type AccountRelations = { user?: UserDict }

export const AccountRelations = relations(AccountModel.table, ({ one }) => ({
  user: one(UserModel.table, {
    fields: [AccountModel.table.userId],
    references: [UserModel.table.id],
  }),
}))
