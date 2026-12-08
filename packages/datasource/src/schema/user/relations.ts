import { relations } from 'drizzle-orm'

import { AccountDict, AccountModel } from '../account/model'
import { SessionDict, SessionModel } from '../session/model'
import { UserModel } from './model'

// A type, not an interface: UserDict must satisfy Record<string, unknown>, which an interface does not
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
export type UserRelations = { accounts?: AccountDict[]; sessions?: SessionDict[] }

export const UserRelations = relations(UserModel.table, ({ many }) => ({
  accounts: many(AccountModel.table),
  sessions: many(SessionModel.table),
}))
