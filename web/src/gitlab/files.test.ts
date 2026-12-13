import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'

import { server } from '../test/server'
import { GitLabClient } from './client'
import { getFileAt, MAX_FILE_BYTES } from './files'

const BASE = 'https://gitlab.example.com/api/v4'
const RAW = `${BASE}/projects/platform%2Fmrpr/repository/files/src%2Fa.ts/raw`
const client = () => new GitLabClient(BASE, 'token')

test('reads a file at a commit as text', async () => {
  let ref: string | null = null
  server.use(
    http.get(RAW, ({ request }) => {
      ref = new URL(request.url).searchParams.get('ref')
      return new HttpResponse('one\ntwo\n')
    }),
  )
  await expect(getFileAt(client(), 'platform/mrpr', 'src/a.ts', 'abc123')).resolves.toBe(
    'one\ntwo\n',
  )
  expect(ref).toBe('abc123')
})

test('refuses binary and very large files', async () => {
  server.use(http.get(RAW, () => new HttpResponse('PNG\u0000\u0001')))
  await expect(getFileAt(client(), 'platform/mrpr', 'src/a.ts', 'h')).rejects.toMatchObject({
    code: 'file_binary',
  })
  server.use(http.get(RAW, () => new HttpResponse('x'.repeat(MAX_FILE_BYTES + 1))))
  await expect(getFileAt(client(), 'platform/mrpr', 'src/a.ts', 'h')).rejects.toMatchObject({
    code: 'file_too_large',
  })
})
