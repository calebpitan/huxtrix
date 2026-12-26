import * as t from 'drizzle-orm/pg-core'
import { InferSelectModel, getTableName, sql } from 'drizzle-orm'

import { DataStructureProxy, model } from '../base'
import { DraftModel } from '../draft/model'
import {
  ASSET_CONTENT_TYPES,
  ASSET_KEY_MAX_LENGTH,
  AssetStatus,
  REFUSAL_REASON_MAX_LENGTH,
  sqlList,
} from '../limits'
import { PostModel } from '../post/model'
import { UserModel } from '../user/model'

const NAME = 'assets'

export type AssetDict = InferSelectModel<typeof assets>

/**
 * An uploaded image. `pending` until the server has checked the stored object, then `ready`, or
 * `refused` with a reason. The object key is recorded at confirm, so it is null before.
 */
export const assets = model(
  NAME,
  {
    ownerId: model.id().notNull(),
    /** The object's key in the bucket, `i/<token>.<ext>`. Null until confirm records it. */
    key: t.varchar({ length: ASSET_KEY_MAX_LENGTH }),
    /** The declared type at create, the real one once ready */
    contentType: t.text({ enum: ASSET_CONTENT_TYPES }).notNull(),
    /** The declared size at create, the real one once ready */
    byteSize: t.integer().notNull(),
    width: t.integer(),
    height: t.integer(),
    animated: t.boolean().notNull().default(false),
    status: t
      .text({ enum: [AssetStatus.pending, AssetStatus.ready, AssetStatus.refused] })
      .notNull()
      .default(AssetStatus.pending),
    /** A stable kebab-case code, such as `asset-too-large`, when `status` is `refused` */
    refusalReason: t.text(),
    /** The lease of the confirm that is running, so two confirms never run at once */
    confirmingUntil: t.timestamp({ withTimezone: true }),
    draftId: model.id(),
    postId: model.id(),
  },
  (s): t.PgTableExtraConfigValue[] => [
    t.uniqueIndex(model.uq(NAME, s.key)).on(s.key),
    t.index(model.ix(NAME, s.ownerId, s.createdAt)).on(s.ownerId, s.createdAt),
    t
      .index('ix_assets_unready_created_at')
      .on(s.createdAt)
      .where(sql`${s.status} IN (${sql.raw(sqlList([AssetStatus.pending, AssetStatus.refused]))})`),
    t
      .index('ix_assets_unattached_created_at')
      .on(s.createdAt)
      .where(
        sql`${s.status} = ${sql.raw(sqlList([AssetStatus.ready]))} AND ${s.draftId} IS NULL AND ${s.postId} IS NULL`,
      ),
    t
      .index(model.ix(NAME, s.draftId))
      .on(s.draftId)
      .where(sql`${s.draftId} IS NOT NULL`),
    t
      .index(model.ix(NAME, s.postId))
      .on(s.postId)
      .where(sql`${s.postId} IS NOT NULL`),
    t.check(
      model.ck(NAME, 'status'),
      sql`${s.status} IN (${sql.raw(sqlList(Object.values(AssetStatus)))})`,
    ),
    t.check(
      model.ck(NAME, 'content_type'),
      sql`${s.contentType} IN (${sql.raw(sqlList(ASSET_CONTENT_TYPES))})`,
    ),
    t.check(model.ck(NAME, 'byte_size'), sql`${s.byteSize} > 0`),
    t.check(model.ck(NAME, 'key'), sql`char_length(${s.key}) >= 1`),
    t.check(model.ck(NAME, 'ready_has_key'), sql`${s.status} <> 'ready' OR ${s.key} IS NOT NULL`),
    t.check(
      model.ck(NAME, 'dimensions'),
      sql`(${s.width} IS NULL OR ${s.width} > 0) AND (${s.height} IS NULL OR ${s.height} > 0) AND (${s.status} <> 'ready' OR (${s.width} IS NOT NULL AND ${s.height} IS NOT NULL))`,
    ),
    t.check(
      model.ck(NAME, 'refusal_reason'),
      sql`(${s.status} = 'refused') = (${s.refusalReason} IS NOT NULL)`,
    ),
    t.check(
      model.ck(NAME, 'refusal_reason_length'),
      sql`char_length(${s.refusalReason}) BETWEEN 1 AND ${sql.raw(String(REFUSAL_REASON_MAX_LENGTH))}`,
    ),
    t
      .foreignKey({
        columns: [s.ownerId],
        foreignColumns: [UserModel.table.id],
        name: model.fk(NAME, getTableName(UserModel.table), s.ownerId),
      })
      .onDelete('restrict'),
    t
      .foreignKey({
        columns: [s.draftId],
        foreignColumns: [DraftModel.table.id],
        name: model.fk(NAME, getTableName(DraftModel.table), s.draftId),
      })
      .onDelete('set null'),
    t
      .foreignKey({
        columns: [s.postId],
        foreignColumns: [PostModel.table.id],
        name: model.fk(NAME, getTableName(PostModel.table), s.postId),
      })
      .onDelete('set null'),
  ],
)

export class AssetModel extends DataStructureProxy<AssetDict>() {
  public static readonly table = assets

  static new(data: AssetDict) {
    return new AssetModel(data)
  }

  toStruct() {
    return this.__data__
  }

  toJSON() {
    return this.__data__
  }
}
