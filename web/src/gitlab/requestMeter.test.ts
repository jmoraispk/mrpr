import { beforeEach, expect, test } from 'vitest'

import { labelFor, requestStats, requestsInFlight, resetRequestMeter, startRequest, subscribeInFlight } from './requestMeter'

beforeEach(resetRequestMeter)

test('labels fold project paths and ids out, and name GraphQL operations', () => {
  const api = 'https://gitlab.example.com/api/v4'
  expect(labelFor('GET', `${api}/projects/g%2Fp/merge_requests/12/diffs?page=2`)).toBe(
    'GET /projects/:id/merge_requests/:iid/diffs',
  )
  expect(labelFor('GET', `${api}/projects/g%2Fp/repository/files/src%2Fa.ts/raw?ref=x`)).toBe(
    'GET /projects/:id/repository/files/:path/raw',
  )
  expect(labelFor('PUT', `${api}/projects/7/merge_requests/3/discussions/abc123`)).toBe(
    'PUT /projects/:id/merge_requests/:iid/discussions/:id',
  )
  expect(labelFor('POST', 'https://gitlab.example.com/api/graphql', { query: 'query Facts { x }' })).toBe(
    'graphql Facts',
  )
  expect(labelFor('POST', 'https://gitlab.example.com/api/graphql', { query: '{ x }' })).toBe('graphql anonymous')
})

test('in flight goes up and down, and listeners hear each change', () => {
  const heard: number[] = []
  const stop = subscribeInFlight((n) => heard.push(n))
  const a = startRequest('GET /a')
  const b = startRequest('GET /a')
  expect(requestsInFlight()).toBe(2)
  a(200)
  a(200) // Twice is once.
  b(500)
  stop()
  startRequest('GET /b')
  expect(heard).toEqual([1, 2, 1, 0])
})

test('stats count the window: per minute, throttled, failed, by label', () => {
  startRequest('graphql Facts')(200)
  startRequest('graphql Facts')(429)
  startRequest('GET /x')(0)
  const stats = requestStats(1)
  expect(stats).toMatchObject({ windowMinutes: 1, total: 3, perMinute: 3, throttled: 1, failed: 2 })
  expect(stats.byLabel.map((entry) => [entry.label, entry.count])).toEqual([
    ['graphql Facts', 2],
    ['GET /x', 1],
  ])
  expect(requestStats(1, Date.now() + 2 * 60_000).total).toBe(0)
})
