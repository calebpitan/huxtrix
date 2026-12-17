import { AccountRepository, DatabaseSession, SpaceRepository } from '@hux/datasource'
import { TagRepository, UserRepository } from '@hux/datasource'
import {
  AssetRepository,
  DraftRepository,
  PostRepository,
  PostTagRepository,
} from '@hux/datasource'
import { LoggerLayer } from '@hux/logger/effect'

import { Context, Layer, ManagedRuntime } from 'effect'

import {
  AccountRepositoryDep,
  AssetRepositoryDep,
  AuthMiddlewareDep,
  DatabaseDep,
  DatabaseSessionDep,
  DraftRepositoryDep,
  PostRepositoryDep,
  PostTagRepositoryDep,
  SpaceRepositoryDep,
  StorageDep,
  TagRepositoryDep,
  UserRepositoryDep,
} from '../services/injection'
import type { Storage } from '../services/storage/types'
import { unconfiguredStorage } from '../services/storage/unconfigured'
import type { TRPCSessionFn } from './createContext'

/**
 * What the API needs from the app besides the session reader. The route's handler and the
 * in-process caller both take it, so the app builds it in one place and the two cannot differ.
 */
export interface TRPCRuntimeDependencies {
  /**
   * What each mutation opens its transaction on: the root database in the app. A transaction works
   * too, and each mutation then runs in a savepoint inside it.
   */
  database: DatabaseSession
  /**
   * Object storage for uploads and images. Without it, every storage call fails, and the upload
   * calls answer `storage-unavailable`.
   */
  storage?: Storage
}

interface TRPCRuntimeOptions<F extends TRPCSessionFn = TRPCSessionFn>
  extends TRPCRuntimeDependencies {
  auth: F
}

/**
 * Builds the runtime shared by every request a handler serves. It holds nothing per request: the
 * database session each procedure runs on is provided per call by `createSessionContext`.
 */
export function createTRPCRuntime(options: TRPCRuntimeOptions) {
  const AppLayer = Layer.mergeAll(
    Layer.succeed(DatabaseDep, options.database),
    Layer.succeed(AuthMiddlewareDep, { auth: options.auth }),
    Layer.succeed(StorageDep, options.storage ?? unconfiguredStorage),
    LoggerLayer,
  )

  return ManagedRuntime.make(AppLayer)
}

export type TRPCRuntime = ReturnType<typeof createTRPCRuntime>

/** The services a procedure gets for the session it runs on. */
export type SessionServices =
  | DatabaseSessionDep
  | UserRepositoryDep
  | AccountRepositoryDep
  | SpaceRepositoryDep
  | TagRepositoryDep
  | DraftRepositoryDep
  | PostRepositoryDep
  | PostTagRepositoryDep
  | AssetRepositoryDep

/** Builds the session services on `session`: a mutation's transaction, or the root handle. */
export function createSessionContext(session: DatabaseSession): Context.Context<SessionServices> {
  const withSession = Context.make(DatabaseSessionDep, session)
  const withUsers = Context.add(withSession, UserRepositoryDep, new UserRepository(session))
  const withAccounts = Context.add(withUsers, AccountRepositoryDep, new AccountRepository(session))
  const withSpaces = Context.add(withAccounts, SpaceRepositoryDep, new SpaceRepository(session))
  const withTags = Context.add(withSpaces, TagRepositoryDep, new TagRepository(session))
  const withDrafts = Context.add(withTags, DraftRepositoryDep, new DraftRepository(session))
  const withPosts = Context.add(withDrafts, PostRepositoryDep, new PostRepository(session))
  const withPostTags = Context.add(withPosts, PostTagRepositoryDep, new PostTagRepository(session))
  return Context.add(withPostTags, AssetRepositoryDep, new AssetRepository(session))
}
