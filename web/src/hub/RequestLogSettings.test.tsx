import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import {
  REQUEST_LOG_KEY,
  requestLog,
  requestLogging,
  resetRequestMeter,
  setRequestLogging,
  logFileName,
  startRequest,
} from '../gitlab/requestMeter'
import { RequestLogSettings } from './RequestLogSettings'

beforeEach(() => {
  setRequestLogging(true)
  resetRequestMeter()
})
afterEach(() => {
  setRequestLogging(true)
  localStorage.clear()
})

test('the log is on by default and downloads as a text file', async () => {
  const user = userEvent.setup()
  startRequest('graphql Facts')(200)
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:log')
  Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  render(<RequestLogSettings />)

  expect(screen.getByRole('checkbox', { name: 'Keep a log of GitLab requests' })).toBeChecked()
  await user.click(screen.getByRole('button', { name: 'Download log' }))

  expect(click).toHaveBeenCalledOnce()
  expect(await createObjectURL.mock.calls[0][0].text()).toContain('graphql Facts')
  click.mockRestore()
})

test('turning the log off forgets it, stops keeping requests, and is remembered', async () => {
  const user = userEvent.setup()
  startRequest('graphql Facts')(200)
  render(<RequestLogSettings />)

  await user.click(screen.getByRole('checkbox', { name: 'Keep a log of GitLab requests' }))

  expect(requestLogging()).toBe(false)
  expect(localStorage.getItem(REQUEST_LOG_KEY)).toBe('off')
  startRequest('graphql MergedFacts')(200)
  expect(requestLog()).not.toMatch(/Facts$/m)
  expect(screen.getByRole('button', { name: 'Download log' })).toBeDisabled()
})

test('the file is named for when it was taken', () => {
  expect(logFileName(new Date('2026-12-11T14:05:33Z'))).toBe('mrpr-log-2026-12-11T14-05.txt')
})
