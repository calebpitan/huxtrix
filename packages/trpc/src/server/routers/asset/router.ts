import { Effect } from 'effect'
import z from 'zod'

import * as confirm from '../../../usecases/asset/confirm'
import * as create from '../../../usecases/asset/create-upload'
import * as list from '../../../usecases/asset/list-for-draft'
import { AssetReadEntity } from '../../../entities/asset'
import { AssetConfirmBatchedError } from '../../errors/asset/confirm-batched'
import { createTRPCRouter, protectedProcedure } from '../../trpc'

/** True when the call came in a batch of more than one. A call with no `info` is on its own. */
function isBatched(info: { calls: readonly unknown[] } | undefined): boolean {
  return (info?.calls.length ?? 0) > 1
}

const createAssetUpload = protectedProcedure
  .input(create.createUploadInput)
  .output(create.createUploadOutput)
  .mutation(async ({ ctx, input }) => {
    return await ctx.runEffect(create.createUploadUseCase(input, ctx.session.user.id))
  })

/**
 * Runs with no enclosing transaction: it reads and writes storage and re-encodes an image between
 * its statements (see "Mutations without a transaction" in docs/internal/api.md). Refused in a
 * batch, where one slow confirm would hold every answer of the batch.
 */
const confirmAssetProcedure = protectedProcedure
  .meta({ transaction: 'none' })
  .input(confirm.confirmAssetInput)
  .output(AssetReadEntity)
  .mutation(async ({ ctx, input }) => {
    if (isBatched(ctx.info)) {
      return await ctx.runEffect(Effect.fail(new AssetConfirmBatchedError()))
    }
    return await ctx.runEffect(confirm.confirmAssetUseCase(input, ctx.session.user.id))
  })

const listAssetsForDraft = protectedProcedure
  .input(list.listAssetsForDraftInput)
  .output(z.array(AssetReadEntity))
  .query(async ({ ctx, input }) => {
    return await ctx.runEffect(list.listAssetsForDraftUseCase(input, ctx.session.user.id))
  })

export const assetRouter = createTRPCRouter({
  createUpload: createAssetUpload,
  confirm: confirmAssetProcedure,
  listForDraft: listAssetsForDraft,
})
