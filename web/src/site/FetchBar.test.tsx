import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { readingOf, resetRequestMeter, startRequest } from '../gitlab/requestMeter'
import { FetchBar, SHOW_AFTER_MS } from './FetchBar'

beforeEach(() => {
  vi.useFakeTimers()
  resetRequestMeter()
})
afterEach(() => vi.useRealTimers())

test('a quick request never shows the bar; a slow run shows what it reads and how far it got', () => {
  render(<FetchBar />)
  let end: (status: number) => void = () => {}
  act(() => {
    end = startRequest('GET /quick')
  })
  act(() => {
    vi.advanceTimersByTime(SHOW_AFTER_MS - 50)
    end(200)
    vi.advanceTimersByTime(SHOW_AFTER_MS)
  })
  expect(screen.queryByRole('progressbar')).toBeNull()

  let other: (status: number) => void = () => {}
  act(() => {
    end = startRequest('graphql Facts')
    other = startRequest('GET /projects/:id/merge_requests/:iid/diffs')
  })
  act(() => {
    vi.advanceTimersByTime(SHOW_AFTER_MS)
  })
  const bar = screen.getByRole('progressbar')
  expect(bar).toHaveAccessibleName('Reading merge requests, diffs from GitLab: 0 of 2 done')
  expect(bar).toHaveAttribute('aria-valuenow', '0')
  act(() => end(200))
  expect(screen.getByRole('progressbar')).toHaveAccessibleName('Reading diffs from GitLab: 1 of 2 done')
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
  expect(screen.getByText('Reading diffs · 1/2')).toBeInTheDocument()
  act(() => other(200))
  expect(screen.queryByRole('progressbar')).toBeNull()

  // The next run counts from zero again.
  act(() => {
    end = startRequest('GET /projects/:id/repository/compare')
  })
  act(() => {
    vi.advanceTimersByTime(SHOW_AFTER_MS)
  })
  expect(screen.getByRole('progressbar')).toHaveAccessibleName('Reading code from GitLab: 0 of 1 done')
  act(() => end(200))
})

test('labels read as words', () => {
  expect(readingOf('graphql MergedFacts')).toBe('merge requests')
  expect(readingOf('GET /projects/:id/merge_requests/:iid/discussions')).toBe('comments')
  expect(readingOf('GET /projects/:id/merge_requests/:iid/commits')).toBe('commits')
  expect(readingOf('GET /projects/:id/merge_requests/:iid')).toBe('merge request')
  expect(readingOf('GET /version')).toBe('GitLab')
})
