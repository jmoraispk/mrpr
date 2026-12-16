import { graphql, HttpResponse } from 'msw'
import { beforeEach, expect, test } from 'vitest'

import { API, GRAPHQL } from '../test/fakeGitLab'
import { server } from '../test/server'
import { GitLabClient } from './client'
import { fetchMrPipeline, median, resetPipelineSupport } from './mrPipeline'

const head = {
  iid: '30',
  status: 'RUNNING',
  createdAt: '2026-12-15T10:00:00Z',
  startedAt: '2026-12-15T10:01:00Z',
  finishedAt: null,
  duration: null,
  path: '/g/p/-/pipelines/30',
  total: { count: 30 },
  done: { count: 18 },
}

function mr(over: Record<string, unknown> = {}) {
  return {
    state: 'opened',
    mergedAt: null,
    mergeCommitSha: null,
    mergeUser: { name: 'Ana', username: 'ana' },
    autoMergeEnabled: true,
    autoMergeStrategy: 'merge_train',
    headPipeline: head,
    pipelines: {
      nodes: [
        { iid: '30', status: 'RUNNING', duration: null },
        { iid: '29', status: 'SUCCESS', duration: 600 },
        { iid: '28', status: 'FAILED', duration: 100 },
        { iid: '27', status: 'SUCCESS', duration: 900 },
        { iid: '26', status: 'SUCCESS', duration: 840 },
      ],
    },
    ...over,
  }
}

const recent = { nodes: [{ duration: 300 }, { duration: 500 }, { duration: 400 }] }

beforeEach(() => resetPipelineSupport())

test('median: the middle value, or the mean of the two middle ones', () => {
  expect(median([])).toBeNull()
  expect(median([5, 1, 3])).toBe(3)
  expect(median([4, 1, 3, 2])).toBe(2.5)
})

test('a running pipeline comes with its jobs, the usual time from this MR, and its place on the train', async () => {
  const asked: string[] = []
  server.use(
    graphql.link(GRAPHQL).query('MrPipeline', ({ query }) => {
      asked.push(query.includes('done: jobs') ? 'counts' : 'plain')
      return HttpResponse.json({ data: { project: { recent, mergeRequest: mr() } } })
    }),
    graphql.link(GRAPHQL).query('MrTrain', () =>
      HttpResponse.json({ data: { project: { mergeRequest: { mergeTrainIndex: 2 } } } }),
    ),
  )
  const pipeline = await fetchMrPipeline(new GitLabClient(API, 'secret'), 'g/p', 1)
  expect(asked).toEqual(['counts'])
  expect(pipeline).toMatchObject({
    state: 'opened',
    autoMerge: 'train',
    trainIndex: 2,
    mergeUser: { name: 'Ana' },
    pipeline: { status: 'RUNNING', startedAt: '2026-12-15T10:01:00Z', jobs: { done: 18, total: 30 } },
    // This MR's own passing runs: 600, 840, 900. The failed and the running one are left out.
    typical: 840,
  })
})

test('with fewer than two passing runs of its own, the usual time is from the project', async () => {
  server.use(
    graphql.link(GRAPHQL).query('MrPipeline', () =>
      HttpResponse.json({
        data: {
          project: {
            recent,
            mergeRequest: mr({
              autoMergeEnabled: false,
              pipelines: { nodes: [{ iid: '29', status: 'SUCCESS', duration: 600 }] },
            }),
          },
        },
      }),
    ),
  )
  const pipeline = await fetchMrPipeline(new GitLabClient(API, 'secret'), 'g/p', 1)
  expect(pipeline.typical).toBe(400)
  expect(pipeline.autoMerge).toBeNull()
  expect(pipeline.trainIndex).toBeNull()
})

test('a GitLab that cannot count jobs is asked again without, and from then on', async () => {
  const asked: string[] = []
  server.use(
    graphql.link(GRAPHQL).query('MrPipeline', ({ query }) => {
      const counts = query.includes('done: jobs')
      asked.push(counts ? 'counts' : 'plain')
      if (counts) return HttpResponse.json({ errors: [{ message: "Field 'jobs' doesn't accept argument 'retried'" }] })
      const { total: _total, done: _done, ...plain } = head
      return HttpResponse.json({
        data: { project: { recent, mergeRequest: mr({ autoMergeEnabled: false, headPipeline: plain }) } },
      })
    }),
  )
  const client = new GitLabClient(API, 'secret')
  const first = await fetchMrPipeline(client, 'g/p', 1)
  expect(first.pipeline?.jobs).toBeNull()
  await fetchMrPipeline(client, 'g/p', 1)
  expect(asked).toEqual(['counts', 'plain', 'plain'])
})

test('the train place is left out when GitLab will not say', async () => {
  server.use(
    graphql.link(GRAPHQL).query('MrPipeline', () =>
      HttpResponse.json({ data: { project: { recent, mergeRequest: mr() } } }),
    ),
    graphql.link(GRAPHQL).query('MrTrain', () =>
      HttpResponse.json({ errors: [{ message: "Field 'mergeTrainIndex' doesn't exist" }] }),
    ),
  )
  const pipeline = await fetchMrPipeline(new GitLabClient(API, 'secret'), 'g/p', 1)
  expect(pipeline.autoMerge).toBe('train')
  expect(pipeline.trainIndex).toBeNull()
})

test('a merged MR says who merged it, when, and the commit', async () => {
  server.use(
    graphql.link(GRAPHQL).query('MrPipeline', () =>
      HttpResponse.json({
        data: {
          project: {
            recent,
            mergeRequest: mr({
              state: 'merged',
              mergedAt: '2026-12-15T11:00:00Z',
              mergeCommitSha: 'a1b2c3d4e5f6',
              autoMergeEnabled: false,
              headPipeline: { ...head, status: 'SUCCESS', finishedAt: '2026-12-15T10:15:00Z', duration: 840 },
            }),
          },
        },
      }),
    ),
  )
  const pipeline = await fetchMrPipeline(new GitLabClient(API, 'secret'), 'g/p', 1)
  expect(pipeline).toMatchObject({
    state: 'merged',
    mergedAt: '2026-12-15T11:00:00Z',
    mergeCommitSha: 'a1b2c3d4e5f6',
    pipeline: { status: 'SUCCESS', duration: 840 },
  })
})
