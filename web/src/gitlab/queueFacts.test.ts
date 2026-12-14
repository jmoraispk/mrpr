import { graphql, HttpResponse } from 'msw'
import { expect, test } from 'vitest'

import { API, createFakeGitLab, fakeMergeRequest, GRAPHQL } from '../test/fakeGitLab'
import { server } from '../test/server'
import { GitLabClient } from './client'
import { fetchMergedMrs, fetchQueueMrs, fetchRepoMrs, resetAutoMergeSupport } from './queueFacts'

test('auto-merge reads as the train, the train once green, or merge once green', async () => {
  const gitlab = createFakeGitLab()
  gitlab.add(fakeMergeRequest(1, { facts: { autoMerge: 'merge_train' } }))
  gitlab.add(fakeMergeRequest(2, { facts: { autoMerge: 'add_to_merge_train_when_checks_pass' } }))
  gitlab.add(fakeMergeRequest(3, { facts: { autoMerge: 'merge_when_pipeline_succeeds' } }))
  gitlab.add(fakeMergeRequest(4))
  gitlab.lists.authored.push(1, 2, 3, 4)
  const mrs = await fetchQueueMrs(new GitLabClient(API, 'secret'))
  expect(mrs.map((mr) => mr.autoMerge)).toEqual(['train', 'train-when-ready', 'when-ready', null])
})

test('MRs assigned to you come with their facts, from a list of their own', async () => {
  const gitlab = createFakeGitLab()
  gitlab.add(fakeMergeRequest(1))
  gitlab.add(fakeMergeRequest(2, { facts: { additions: 30, pipeline: 'FAILED' } }))
  gitlab.lists.authored.push(1)
  gitlab.lists.assigned.push(1, 2)
  const mrs = await fetchQueueMrs(new GitLabClient(API, 'secret'))
  expect([...gitlab.calls].sort()).toEqual(['AssignedFacts', 'Facts'])
  expect(mrs.map((mr) => [mr.id, mr.roles])).toEqual([
    [1, ['author', 'assignee']],
    [2, ['assignee']],
  ])
  expect(mrs[1]).toMatchObject({ additions: 30, pipeline: 'FAILED' })
})

test('the list stands when the assigned list fails', async () => {
  const gitlab = createFakeGitLab()
  gitlab.add(fakeMergeRequest(1))
  gitlab.lists.authored.push(1)
  server.use(graphql.link(GRAPHQL).query('AssignedFacts', () => HttpResponse.json({ errors: [{ message: 'boom' }] })))
  const mrs = await fetchQueueMrs(new GitLabClient(API, 'secret'))
  expect(mrs.map((mr) => mr.id)).toEqual([1])
})

test('a GitLab without the auto-merge fields still lists its MRs, and is asked without them after', async () => {
  resetAutoMergeSupport()
  const gitlab = createFakeGitLab()
  gitlab.noAutoMerge = true
  gitlab.add(fakeMergeRequest(1))
  gitlab.lists.authored.push(1)
  const client = new GitLabClient(API, 'secret')
  const mrs = await fetchQueueMrs(client)
  expect(mrs.map((mr) => [mr.id, mr.autoMerge])).toEqual([[1, null]])
  expect(gitlab.calls.filter((call) => call === 'Facts')).toEqual(['Facts', 'Facts'])
  await fetchQueueMrs(client)
  expect(gitlab.calls.filter((call) => call === 'Facts')).toEqual(['Facts', 'Facts', 'Facts'])
  resetAutoMergeSupport()
})

test('authored and review-requested MRs come back once each, with their facts', async () => {
  const gitlab = createFakeGitLab()
  gitlab.add(
    fakeMergeRequest(1, {
      facts: {
        author: 'joao',
        reviewers: [['ana', 'APPROVED']],
        additions: 4,
        deletions: 1,
        labels: ['agents'],
        pipeline: 'FAILED',
        needsRebase: true,
      },
    }),
  )
  gitlab.add(fakeMergeRequest(2, { facts: { reviewers: [['joao', 'UNREVIEWED']] } }))
  gitlab.lists.authored.push(1, 2)
  gitlab.lists.reviewing.push(2)

  const mrs = await fetchQueueMrs(new GitLabClient(API, 'secret'))

  expect(gitlab.calls.filter((call) => call === 'Facts')).toEqual(['Facts'])
  expect(mrs.map((mr) => [mr.id, mr.roles])).toEqual([
    [1, ['author']],
    [2, ['author', 'reviewer']],
  ])
  expect(mrs[0]).toMatchObject({
    iid: 1,
    project: 'g/p',
    additions: 4,
    deletions: 1,
    labels: ['agents'],
    pipeline: 'FAILED',
    needsRebase: true,
    author: { username: 'joao', bot: false },
    reviewers: [{ username: 'ana', state: 'APPROVED' }],
  })
})

test('a reviewer listed twice is kept once', async () => {
  const gitlab = createFakeGitLab()
  gitlab.add(
    fakeMergeRequest(3, {
      facts: {
        reviewers: [
          ['ana', 'UNREVIEWED'],
          ['ana', 'APPROVED'],
        ],
      },
    }),
  )
  gitlab.lists.reviewing.push(3)
  const [mr] = await fetchQueueMrs(new GitLabClient(API, 'secret'))
  expect(mr.reviewers).toEqual([{ username: 'ana', name: 'ANA', state: 'APPROVED' }])
})

test('All MRs reads open MRs two repositories per request, with the paths as variables, role-less', async () => {
  const gitlab = createFakeGitLab()
  gitlab.add(fakeMergeRequest(1, { project: 'g/a' }))
  gitlab.add(fakeMergeRequest(2, { project: 'g/b' }))
  gitlab.add(fakeMergeRequest(3, { project: 'g/c' }))
  gitlab.add(fakeMergeRequest(4, { project: 'g/c', state: 'merged' }))

  const mrs = await fetchRepoMrs(new GitLabClient(API, 'secret'), ['g/a', 'g/b', 'g/c'])

  expect(gitlab.repoQueries.map((value) => Object.values(value.variables))).toEqual([['g/a', 'g/b'], ['g/c']])
  expect(gitlab.repoQueries[0].query).not.toContain('g/a')
  expect(mrs.map((mr) => [mr.id, mr.project, mr.roles])).toEqual([
    [1, 'g/a', []],
    [2, 'g/b', []],
    [3, 'g/c', []],
  ])
})

test('All MRs keeps the repositories that answered when one request fails', async () => {
  const gitlab = createFakeGitLab()
  gitlab.add(fakeMergeRequest(1, { project: 'g/a' }))
  gitlab.add(fakeMergeRequest(2, { project: 'g/b' }))
  gitlab.add(fakeMergeRequest(3, { project: 'g/c' }))
  gitlab.failingRepos.add('g/c')

  const mrs = await fetchRepoMrs(new GitLabClient(API, 'secret'), ['g/a', 'g/b', 'g/c'])

  expect(mrs.map((mr) => mr.id)).toEqual([1, 2])
})

test('merged MRs from the last two weeks come with their state, roles and merge date', async () => {
  const gitlab = createFakeGitLab()
  gitlab.add(fakeMergeRequest(5, { state: 'merged', mergedAt: '2026-10-14T10:00:00Z' }))
  gitlab.lists.authored.push(5)
  const since = new Date('2026-10-01T00:00:00Z')

  const [mr] = await fetchMergedMrs(new GitLabClient(API, 'secret'), since)

  expect(mr).toMatchObject({ id: 5, state: 'merged', mergedAt: '2026-10-14T10:00:00Z', roles: ['author'] })
  expect(gitlab.mergedQueries.at(-1)).toEqual({ since: since.toISOString() })
})

test('the open list leaves merged MRs to the merged list', async () => {
  const gitlab = createFakeGitLab()
  gitlab.add(fakeMergeRequest(5, { state: 'merged' }))
  gitlab.add(fakeMergeRequest(6))
  gitlab.lists.authored.push(5, 6)

  const mrs = await fetchQueueMrs(new GitLabClient(API, 'secret'))

  expect(mrs.map((mr) => [mr.id, mr.state, mr.mergedAt])).toEqual([[6, 'opened', null]])
})
