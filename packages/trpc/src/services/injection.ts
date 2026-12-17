import { AccountRepository, DatabaseSession, SpaceRepository } from '@hux/datasource'
import { TagRepository, UserRepository } from '@hux/datasource'
import {
  AssetRepository,
  DraftRepository,
  PostRepository,
  PostTagRepository,
} from '@hux/datasource'

import { Context } from 'effect'

import type { TRPCSessionFn } from '../server/createContext'
import type { Storage } from './storage/types'

export class AuthMiddlewareDep extends Context.Service<
  AuthMiddlewareDep,
  { auth: TRPCSessionFn }
>()('AuthMiddlewareDep') {}

/**
 * The handle procedures start from: the root database in the app. Anything that can open a
 * transaction works; on a transaction, a mutation's own transaction becomes a savepoint. Only the
 * procedure middleware reads it. Services and use cases read `DatabaseSessionDep`.
 */
export class DatabaseDep extends Context.Service<DatabaseDep, DatabaseSession>()('DatabaseDep') {}

/** The session the current procedure runs on: a mutation's transaction, or the root handle. */
export class DatabaseSessionDep extends Context.Service<DatabaseSessionDep, DatabaseSession>()(
  'DatabaseSessionDep',
) {}

export class UserRepositoryDep extends Context.Service<
  UserRepositoryDep,
  UserRepository<DatabaseSession>
>()('UserRepositoryDep') {}

export class AccountRepositoryDep extends Context.Service<
  AccountRepositoryDep,
  AccountRepository<DatabaseSession>
>()('AccountRepositoryDep') {}

export class SpaceRepositoryDep extends Context.Service<
  SpaceRepositoryDep,
  SpaceRepository<DatabaseSession>
>()('SpaceRepositoryDep') {}

export class TagRepositoryDep extends Context.Service<
  TagRepositoryDep,
  TagRepository<DatabaseSession>
>()('TagRepositoryDep') {}

/**
 * Object storage for uploads and images. Not per session: an object written inside a mutation's
 * transaction stays written if the transaction rolls back, which the confirm flow accounts for.
 */
export class StorageDep extends Context.Service<StorageDep, Storage>()('StorageDep') {}

export class DraftRepositoryDep extends Context.Service<
  DraftRepositoryDep,
  DraftRepository<DatabaseSession>
>()('DraftRepositoryDep') {}

export class PostRepositoryDep extends Context.Service<
  PostRepositoryDep,
  PostRepository<DatabaseSession>
>()('PostRepositoryDep') {}

export class PostTagRepositoryDep extends Context.Service<
  PostTagRepositoryDep,
  PostTagRepository<DatabaseSession>
>()('PostTagRepositoryDep') {}

export class AssetRepositoryDep extends Context.Service<
  AssetRepositoryDep,
  AssetRepository<DatabaseSession>
>()('AssetRepositoryDep') {}
