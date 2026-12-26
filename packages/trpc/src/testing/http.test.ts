import { insertUser } from '@hux/datasource/testing'

import { expect } from 'vitest'

import { test } from '../../test/database'
import { fetchTRPC, readTRPCResponse, trpcQueryRequest } from './http'

test('fetchTRPC answers a GET query the way the client sends it, with raw and decoded bodies', async ({
  db,
}) => {
  const user = await insertUser(db, { username: 'ada' })

  const response = await fetchTRPC(trpcQueryRequest('user.getByUsername', { username: 'ada' }), {
    db,
    session: null,
  })
  const read = await readTRPCResponse(response)

  expect(read.status).toBe(200)
  expect(read.results).toEqual([
    { ok: true, data: expect.objectContaining({ id: user.id, username: 'ada' }) as unknown },
  ])
  expect(read.text).toContain(user.id)
})
