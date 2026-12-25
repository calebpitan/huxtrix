import { BODY_PROBLEM_REASONS, UNSUPPORTED_BLOCKS } from '@hux/content'
import { TRPCError, type inferRouterError } from '@trpc/server'

import { describe, expect, expectTypeOf, test } from 'vitest'

import type { AppRouter } from '../routers/app'
import { PostNotPublishableError } from './post/not-publishable'
import {
  PUBLISH_BLOCKS,
  PUBLISH_FIELDS,
  PUBLISH_PROBLEMS,
  PUBLISH_PROBLEM_LIMIT,
  type PublishProblem,
  publishProblemsOf,
} from './reasons'

const answer = (problems: unknown[]) =>
  publishProblemsOf(
    new TRPCError({
      code: 'UNPROCESSABLE_CONTENT',
      cause: new PostNotPublishableError({ problems: problems as PublishProblem[] }),
    }),
  )

describe('the publish problems', () => {
  test('every body problem the check names is a publish problem, and every block it names', () => {
    for (const reason of BODY_PROBLEM_REASONS) expect(PUBLISH_PROBLEMS).toContain(reason)
    expect([...PUBLISH_BLOCKS]).toEqual([...UNSUPPORTED_BLOCKS])
  })

  test('are kebab-case and each listed once', () => {
    for (const list of [PUBLISH_PROBLEMS, PUBLISH_FIELDS, PUBLISH_BLOCKS]) {
      for (const code of list) expect(code).toMatch(/^[a-z]+(?:-[a-z]+)*$/)
      expect(new Set(list).size).toBe(list.length)
    }
  })

  test('are read only from a refused publish', () => {
    const tagged = new PostNotPublishableError({
      problems: [{ field: 'title', reason: 'title-missing' }],
    })
    expect(
      publishProblemsOf(new TRPCError({ code: 'UNPROCESSABLE_CONTENT', cause: tagged })),
    ).toEqual([{ field: 'title', reason: 'title-missing' }])
    const foreign = Object.assign(new Error('x'), {
      reason: 'draft-not-found',
      problems: [{ field: 'title', reason: 'title-missing' }],
    })
    expect(publishProblemsOf(new TRPCError({ code: 'NOT_FOUND', cause: foreign }))).toBeNull()
    expect(publishProblemsOf(new TRPCError({ code: 'INTERNAL_SERVER_ERROR' }))).toBeNull()
    expect(publishProblemsOf(null)).toBeNull()
  })

  test('keep only codes on their lists, never a value of the draft', () => {
    expect(
      answer([
        { field: 'title', reason: 'title-missing', extra: 'the title' },
        { field: 'body', reason: 'body-unsupported-block', block: 'my-plugin' },
        { field: 'nowhere', reason: 'title-missing' },
        { field: 'body', reason: 'Something the author typed' },
        { field: 'body', reason: 'body-unsupported-block', block: 'toggle' },
        'body-empty',
        null,
      ]),
    ).toEqual([
      { field: 'title', reason: 'title-missing' },
      { field: 'body', reason: 'body-unsupported-block', block: 'toggle' },
    ])
  })

  test('each once by field, reason and block, in the order found, then at most 50', () => {
    const repeated = Array.from({ length: 300 }, () => ({
      field: 'body',
      reason: 'image-not-usable',
    }))
    const blocks = PUBLISH_BLOCKS.map((block) => ({
      field: 'body',
      reason: 'body-unsupported-block',
      block,
    }))
    const fields = PUBLISH_FIELDS.map((field) => ({ field, reason: 'image-not-usable' }))
    const many = PUBLISH_PROBLEMS.flatMap((reason) =>
      PUBLISH_FIELDS.map((field) => ({ field, reason })),
    )

    expect(answer([...repeated, ...blocks, ...repeated])).toEqual([
      { field: 'body', reason: 'image-not-usable' },
      ...blocks,
    ])
    expect(answer(fields)).toEqual(fields)
    const capped = answer([...repeated, ...many])
    expect(capped).toHaveLength(PUBLISH_PROBLEM_LIMIT)
    expect(capped?.[0]).toEqual({ field: 'body', reason: 'image-not-usable' })
  })

  test('are typed for the client', () => {
    type ClientErrorData = inferRouterError<AppRouter>['data']
    expectTypeOf<ClientErrorData['problems']>().toEqualTypeOf<PublishProblem[] | null>()
  })
})
