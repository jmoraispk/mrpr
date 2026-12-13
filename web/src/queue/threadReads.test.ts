import { expect, test } from 'vitest'

import type { OverviewDiscussion, OverviewNote } from '../gitlab/mrOverview'
import { isUnread, lastFromOthers } from './threadReads'

const note = (who: string, at: string): OverviewNote => ({
  id: Math.random(),
  body: 'x',
  system: false,
  icon: null,
  createdAt: at,
  author: { username: who, name: who, avatarUrl: null, bot: false },
  position: null,
})
const thread = (notes: OverviewNote[], resolved = false): OverviewDiscussion => ({
  id: 't',
  resolvable: true,
  resolved,
  notes,
})

test('the newest word from someone else', () => {
  const t = thread([note('ana', '2026-10-01T00:00:00Z'), note('me', '2026-10-03T00:00:00Z')])
  expect(lastFromOthers(t, 'me')).toBe('2026-10-01T00:00:00Z')
  expect(lastFromOthers(thread([note('me', '2026-10-01T00:00:00Z')]), 'me')).toBeNull()
})

test('unread: someone wrote after your last look, until you open the thread', () => {
  const t = thread([note('ana', '2026-10-05T00:00:00Z')])
  const since = '2026-10-04T00:00:00Z'
  expect(isUnread(t, 'me', since, undefined, false)).toBe(true)
  expect(isUnread(t, 'me', since, '2026-10-05T00:00:00Z', false)).toBe(false)
  // Older than your last look: read already.
  expect(isUnread(t, 'me', '2026-10-06T00:00:00Z', undefined, false)).toBe(false)
  // Resolved threads are never unread.
  expect(isUnread(thread(t.notes, true), 'me', since, undefined, false)).toBe(false)
})

test('before any look at the MR, only threads waiting on you are unread', () => {
  const t = thread([note('ana', '2026-10-05T00:00:00Z')])
  expect(isUnread(t, 'me', null, undefined, false)).toBe(false)
  expect(isUnread(t, 'me', null, undefined, true)).toBe(true)
})
