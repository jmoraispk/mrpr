import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { resetRequestMeter, startRequest } from '../gitlab/requestMeter'
import { FetchBar, SHOW_AFTER_MS } from './FetchBar'

beforeEach(() => {
  vi.useFakeTimers()
  resetRequestMeter()
})
afterEach(() => vi.useRealTimers())

test('a quick request never shows the bar; a slow one does, until every request ends', () => {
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
    end = startRequest('GET /slow')
    other = startRequest('GET /slow')
  })
  act(() => {
    vi.advanceTimersByTime(SHOW_AFTER_MS)
  })
  expect(screen.getByRole('progressbar')).toHaveAccessibleName('Fetching from GitLab: 2 requests')
  act(() => end(200))
  expect(screen.getByRole('progressbar')).toHaveAccessibleName('Fetching from GitLab: 1 request')
  act(() => other(200))
  expect(screen.queryByRole('progressbar')).toBeNull()
})
