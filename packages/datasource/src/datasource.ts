import { DrizzleConfig } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'

import { AccountModel, AssetModel, DraftModel, PostModel, PostTagModel } from './schema'
import { SessionModel, SpaceModel, TagModel, UserModel, VerificationTokenModel } from './schema'
import { AccountRelations, AssetRelations, DraftRelations, PostRelations } from './schema'
import { PostTagRelations, SessionRelations, UserRelations } from './schema'
import { Schema } from './type'

export function datasource(url: string, config: Pick<DrizzleConfig, 'logger'> = {}) {
  return drizzle<Schema>(url, {
    casing: 'snake_case',
    ...config,
    schema: {
      account: AccountModel.table,
      accountRelations: AccountRelations,
      asset: AssetModel.table,
      assetRelations: AssetRelations,
      draft: DraftModel.table,
      draftRelations: DraftRelations,
      post: PostModel.table,
      postRelations: PostRelations,
      postTag: PostTagModel.table,
      postTagRelations: PostTagRelations,
      session: SessionModel.table,
      sessionRelations: SessionRelations,
      space: SpaceModel.table,
      tag: TagModel.table,
      user: UserModel.table,
      userRelations: UserRelations,
      verificationToken: VerificationTokenModel.table,
    },
  })
}
