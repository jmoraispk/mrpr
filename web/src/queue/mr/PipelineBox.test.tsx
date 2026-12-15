import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import type { MrPipeline } from '../../gitlab/mrPipeline'
import { installPlatform } from '../../platform/platform'
import { createFakePlatform } from '../../test/fakePlatform'
import { PipelineBox } from './PipelineBox'

const T = { hostId: 'gitlab.example.com', project: 'g/p', iid: 1 }
const WEB = 'https://gitlab.example.com/g/p/-/merge_requests/1'

function show(pipeline: MrPipeline) {
  installPlatform(
    createFakePlatform({
      send: async (message) =>
        message.kind === 'mrpr/review' && message.op === 'getPipeline'
          ? { ok: true, data: pipeline }
          : { ok: true, data: null },
    }),
  )
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PipelineBox target={T} webUrl={WEB} />
    </QueryClientProvider>,
  )
}

const base: MrPipeline = {
  state: 'opened',
  mergedAt: null,
  mergeCommitSha: null,
  mergeUser: { name: 'Ana', username: 'ana' },
  autoMerge: null,
  trainIndex: null,
  pipeline: null,
  typical: 840,
}

afterEach(() => vi.useRealTimers())

test('a running pipeline: its jobs, a bar by time against the usual, and the train', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-15T10:07:00Z') })
  show({
    ...base,
    autoMerge: 'train',
    trainIndex: 0,
    pipeline: {
      iid: '30',
      status: 'RUNNING',
      createdAt: '2026-12-15T09:59:00Z',
      startedAt: '2026-12-15T10:00:00Z',
      finishedAt: null,
      duration: null,
      path: '/g/p/-/pipelines/30',
      jobs: { done: 18, total: 30 },
    },
  })
  const box = await screen.findByRole('region', { name: 'Pipeline and merge' })
  expect(box).toHaveTextContent('Pipeline · running18 of 30 jobs')
  expect(screen.getByRole('link', { name: 'Pipeline' })).toHaveAttribute(
    'href',
    'https://gitlab.example.com/g/p/-/pipelines/30',
  )
  const bar = screen.getByRole('progressbar', { name: 'Pipeline progress' })
  expect(bar).toHaveAttribute('aria-valuenow', '50')
  expect(bar).toHaveAttribute('aria-valuetext', '7m of ~14m')
  expect(box).toHaveTextContent('1st on the merge train · set by Ana')
})

test('a merged MR: who merged it, and the merge commit linked', async () => {
  show({ ...base, state: 'merged', mergedAt: '2026-12-15T11:00:00Z', mergeCommitSha: 'a1b2c3d4e5f6' })
  const box = await screen.findByRole('region', { name: 'Pipeline and merge' })
  expect(box).toHaveTextContent(/^Merged by Ana · \S+ · a1b2c3d4$/)
  expect(screen.getByRole('link', { name: 'a1b2c3d4' })).toHaveAttribute(
    'href',
    'https://gitlab.example.com/g/p/-/commit/a1b2c3d4e5f6',
  )
  expect(screen.queryByRole('progressbar')).toBeNull()
})

test('nothing to say: no pipeline and an MR merged by hand later shows no box', async () => {
  const { container } = show(base)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(container).toBeEmptyDOMElement()
})
