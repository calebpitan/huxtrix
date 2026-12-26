import { asc, eq, isNull } from 'drizzle-orm'

import { SpaceEntity, SpaceEntityMapper } from '../entities/space'
import { SpaceDict, SpaceModel } from '../schema/space/model'
import { DatabaseSession, LoadOptions } from '../type'
import { ExecutionOptions, Mapper, RepositoryFactory } from './base'

const KEY = 'space'
const LOAD_OPTIONS = {} as const satisfies LoadOptions<'space'>

export interface ListSpacesOptions {
  /** The most rows to return */
  limit: number
}

/**
 * Repository for spaces. Spaces are read in id order: ids are ULIDs, so that is creation order,
 * and the seeded ids were chosen to sort in the order the app has always shown them.
 */
export class SpaceRepository<S extends DatabaseSession> extends RepositoryFactory(
  KEY,
  SpaceModel.table,
  LOAD_OPTIONS,
)<S, SpaceEntity, Mapper<SpaceDict, SpaceEntity>> {
  constructor(public readonly session: S) {
    super(session, SpaceEntityMapper)
  }

  /** Every space that is not deleted, in id order, at most `limit` of them. */
  async listAll(options: ListSpacesOptions): Promise<SpaceEntity[]> {
    const table = SpaceModel.table
    const rows = await this.session
      .select()
      .from(table)
      .where(isNull(table.deletedAt))
      .orderBy(asc(table.id))
      .limit(options.limit)

    return rows.map(SpaceEntityMapper.from)
  }

  /** The space with this slug, or undefined. */
  async findBySlug(slug: string, options: ExecutionOptions = {}): Promise<SpaceEntity | undefined> {
    const table = SpaceModel.table
    const [row] = await this.session
      .select()
      .from(table)
      .where(this._withRedacted(options.redacted, eq(table.slug, slug)))
      .limit(1)

    return row ? SpaceEntityMapper.from(row) : undefined
  }
}
