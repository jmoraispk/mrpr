import { expect, test } from 'vitest'

import type { QueueMr } from '../gitlab/queueFacts'
import type { InboxItem } from '../inbox/types'
import { buildQueue, rowKey, type QueueInput } from './model'

const NOW = new Date('2026-10-11T12:00:00.000Z')
const H = 'gitlab.example.com'

function mr(id: number, over: Partial<QueueMr> = {}): QueueMr {
  return {
    id,
    iid: id,
    project: 'g/p',
    title: `MR ${id}`,
    webUrl: `https://${H}/g/p/-/merge_requests/${id}`,
    createdAt: '2026-10-11T00:00:00.000Z',
    updatedAt: '2026-10-11T10:00:00.000Z',
    roles: ['reviewer'],
    draft: false,
    approved: false,
    approvalsLeft: 1,
    author: { username: 'ana', name: 'Ana', avatarUrl: null, bot: false },
    reviewers: [{ username: 'joao', name: 'Joao', state: 'UNREVIEWED' }],
    additions: 100,
    deletions: 20,
    files: 3,
    pipeline: 'SUCCESS',
    labels: [],
    headSha: 'h1',
    needsRebase: false,
    sourceBranch: `branch-${id}`,
    targetBranch: 'main',
    state: 'opened',
    mergedAt: null,
    ...over,
  }
}

function item(mrId: number, kind: InboxItem['kind'], read = false): InboxItem {
  return {
    id: `${H}:${mrId}${kind}`,
    kind,
    hostId: H,
    mrId,
    project: 'g/p',
    iid: mrId,
    mrTitle: 'x',
    discussionId: 'd',
    noteId: 1,
    author: null,
    excerpt: '',
    createdAt: NOW.toISOString(),
    webUrl: '',
    read,
  }
}

function run(mrs: QueueMr[], over: Partial<QueueInput> = {}) {
  return buildQueue({
    hosts: [{ hostId: H, host: H, username: 'joao', mrs, error: null }],
    items: [],
    snoozed: {},
    done: {},
    commitsSince: {},
    now: NOW,
    ...over,
  })
}
const me = { username: 'joao', name: 'J', avatarUrl: null, bot: false }

test('an MR you authored and review yourself is one row', () => {
  const rows = run([mr(1, { roles: ['author', 'reviewer'], author: me })])
  expect(rows).toHaveLength(1)
})

test('more blocked people score higher; drafts score lowest', () => {
  const rows = run([
    mr(1, { draft: true }),
    mr(2, {
      reviewers: [
        { username: 'joao', name: 'J', state: 'UNREVIEWED' },
        { username: 'li', name: 'Li', state: 'APPROVED' },
      ],
    }),
    mr(3),
  ])
  const score = (iid: number) => rows.find((row) => row.iid === iid)!.score
  expect(score(2)).toBeGreaterThan(score(3))
  expect(score(3)).toBeGreaterThan(score(1))
})

test('rows carry no buckets or badges any more', () => {
  const [row] = run([mr(1)])
  expect(row).not.toHaveProperty('bucket')
  expect(row).not.toHaveProperty('badges')
})

test('a ticked row is done until the MR changes', () => {
  const done = { [rowKey(H, 1)]: '2026-10-11T10:00:00.000Z' }
  expect(run([mr(1)], { done })[0].done).toBe(true)
  expect(run([mr(1, { updatedAt: '2026-10-11T11:00:00.000Z' })], { done })[0].done).toBe(false)
  expect(run([mr(1)])[0].done).toBe(false)
})

test('a snoozed row stays snoozed when the MR changes', () => {
  const snoozed = { [rowKey(H, 1)]: '2026-10-01T00:00:00.000Z' }
  expect(run([mr(1, { updatedAt: '2026-10-11T11:00:00.000Z' })], { snoozed })[0].snoozed).toBe(true)
  expect(run([mr(1)])[0].snoozed).toBe(false)
})

test('unread items for an MR without facts still make a row', () => {
  const rows = run([], { items: [item(9, 'mention')] })
  expect(rows).toMatchObject([{ iid: 9, attention: 'needs-you', mr: null }])
})

const kinds = (row: ReturnType<typeof run>[number]) => row.tags.map((tag) => tag.kind)
const byIid = (rows: ReturnType<typeof run>, iid: number) => rows.find((row) => row.iid === iid)!

test('tags: a pending review with one approval left blocks the author and whoever approved', () => {
  const rows = run([
    mr(1),
    mr(2, {
      reviewers: [
        { username: 'joao', name: 'J', state: 'UNREVIEWED' },
        { username: 'li', name: 'Li', state: 'APPROVED' },
      ],
    }),
  ])
  expect(byIid(rows, 1).tags).toEqual(
    expect.arrayContaining([{ kind: 'blocking', people: 1 }, { kind: 'waiting-on-you' }]),
  )
  expect(byIid(rows, 2).tags).toEqual(expect.arrayContaining([{ kind: 'blocking', people: 2 }]))
  expect(byIid(rows, 1).attention).toBe('needs-you')
})

test('tags: Blocking only when your approval is the last one missing', () => {
  const rows = run([
    mr(1, { approvalsLeft: 2 }),
    mr(2, { reviewers: [{ username: 'joao', name: 'J', state: 'APPROVED' }] }),
    mr(3, { reviewers: [{ username: 'li', name: 'Li', state: 'UNREVIEWED' }] }),
    mr(4, { draft: true }),
    mr(5, { approvalsLeft: 0 }),
  ])
  for (const iid of [1, 2, 3, 4, 5]) expect(kinds(byIid(rows, iid))).not.toContain('blocking')
  expect(kinds(byIid(rows, 1))).toContain('waiting-on-you')
  expect(kinds(byIid(rows, 2))).not.toContain('waiting-on-you')
  expect(kinds(byIid(rows, 3))).not.toContain('waiting-on-you')
  expect(kinds(byIid(rows, 4))).toEqual(['waiting-on-you'])
})

test('tags: a small review is a quick win; a small MR that needs nothing from you is not', () => {
  const rows = run([
    mr(1, { additions: 20, deletions: 5 }),
    mr(2, { additions: 20, deletions: 5, reviewers: [{ username: 'joao', name: 'J', state: 'APPROVED' }] }),
  ])
  expect(byIid(rows, 1).tags).toEqual(expect.arrayContaining([{ kind: 'quick-win', minutes: 1 }]))
  expect(kinds(byIid(rows, 2))).not.toContain('quick-win')
})

test('tags: an unread reply waits on you, even after approving', () => {
  const [row] = run(
    [mr(1, { reviewers: [{ username: 'joao', name: 'J', state: 'APPROVED' }] })],
    { items: [item(1, 'reply')] },
  )
  expect(row.tags).toEqual([{ kind: 'waiting-on-you' }])
  expect(row.attention).toBe('needs-you')
})

test('tags: new commits after you asked for changes say changes were addressed', () => {
  const [row] = run(
    [mr(1, { reviewers: [{ username: 'joao', name: 'J', state: 'REQUESTED_CHANGES' }] })],
    { commitsSince: { [rowKey(H, 1)]: 4 } },
  )
  expect(row.tags).toEqual([{ kind: 'changes-addressed' }])
  expect(row).toMatchObject({ attention: 'returned', newCommits: 4 })
})

test('tags: new commits alone are no label, and an MR you approved stays done', () => {
  const [row] = run(
    [mr(1, { reviewers: [{ username: 'joao', name: 'J', state: 'APPROVED' }] })],
    { commitsSince: { [rowKey(H, 1)]: 3 } },
  )
  expect(row).toMatchObject({ tags: [], attention: 'done', newCommits: 3 })
})

test('tags: your MR is returned with changes requested or unread comments', () => {
  const mine = { roles: ['author' as const], author: me }
  const rows = run(
    [
      mr(1, { ...mine, reviewers: [{ username: 'ana', name: 'A', state: 'REQUESTED_CHANGES' }] }),
      mr(2, { ...mine, reviewers: [{ username: 'ana', name: 'A', state: 'APPROVED' }], approvalsLeft: 0 }),
    ],
    { items: [item(2, 'comment')] },
  )
  expect(kinds(byIid(rows, 1))).toContain('returned')
  expect(kinds(byIid(rows, 2))).toContain('returned')
  expect(byIid(rows, 2).attention).toBe('returned')
})

test('tags: your MR waiting on reviewers names them and counts the days', () => {
  const [row] = run([
    mr(1, {
      roles: ['author'],
      author: me,
      createdAt: '2026-10-09T12:00:00.000Z',
      reviewers: [{ username: 'john', name: 'John', state: 'UNREVIEWED' }],
    }),
  ])
  expect(row.tags).toEqual([{ kind: 'waiting-on-others', days: 2 }])
  expect(row.attention).toBe('waiting')
})

test('tags: quiet and approved is done; bot-authored is folded', () => {
  const rows = run([
    mr(1, { reviewers: [{ username: 'joao', name: 'J', state: 'APPROVED' }] }),
    mr(2, { author: { username: 'renovate', name: 'Renovate', avatarUrl: null, bot: true } }),
  ])
  expect(byIid(rows, 1)).toMatchObject({ attention: 'done', folded: false, tags: [] })
  expect(byIid(rows, 2).folded).toBe(true)
})

test('tags: no labels for drafts or AI; a failed pipeline says CI failed; a rebase only on your own MR', () => {
  const rows = run([
    mr(1, { draft: true, pipeline: 'FAILED', labels: ['agents'], additions: 600, deletions: 50 }),
    mr(2, { roles: ['author'], author: me, needsRebase: true }),
    mr(3, { needsRebase: true }),
  ])
  expect(kinds(byIid(rows, 1))).toEqual(['waiting-on-you', 'ci-failed'])
  expect(byIid(rows, 1).minutes).toBe(26)
  expect(kinds(byIid(rows, 2))).toContain('needs-rebase')
  expect(kinds(byIid(rows, 3))).not.toContain('needs-rebase')
})

test('tags: the way to merging, from the train to a failed train', () => {
  const rows = run(
    [
      mr(1, { autoMerge: 'train' }),
      mr(2, { autoMerge: 'train-when-ready', pipeline: 'RUNNING' }),
      mr(3, { autoMerge: 'when-ready' }),
      mr(4, { pipeline: 'FAILED' }),
      mr(5, { pipeline: 'FAILED' }),
      mr(6),
    ],
    { leftTrain: new Set([rowKey(H, 5), rowKey(H, 6)]) },
  )
  const way = ['merge-train', 'auto-merge', 'ci-failed', 'left-train']
  const tag = (iid: number) => byIid(rows, iid).tags.filter((t) => way.includes(t.kind))
  expect(tag(1)).toEqual([{ kind: 'merge-train', waiting: false }])
  expect(tag(2)).toEqual([{ kind: 'merge-train', waiting: true }])
  expect(tag(3)).toEqual([{ kind: 'auto-merge' }])
  expect(tag(4)).toEqual([{ kind: 'ci-failed' }])
  // Off the train with a failed pipeline: the train failed; without, someone took it off.
  expect(tag(5)).toEqual([{ kind: 'left-train', failed: true }])
  expect(tag(6)).toEqual([{ kind: 'left-train', failed: false }])
})

test('tags: an MR without facts is tagged by its unread items', () => {
  const rows = run([], {
    items: [item(9, 'review_requested'), item(8, 'mention'), item(7, 'comment'), item(6, 'merged')],
  })
  expect(byIid(rows, 9)).toMatchObject({ tags: [{ kind: 'waiting-on-you' }], attention: 'needs-you', minutes: 0 })
  expect(byIid(rows, 8).tags).toEqual([{ kind: 'waiting-on-you' }])
  expect(byIid(rows, 7).tags).toEqual([{ kind: 'returned' }])
  expect(byIid(rows, 6)).toMatchObject({ tags: [], attention: 'done' })
})

test('tags: your own pushes are not new commits for you', () => {
  const [row] = run(
    [
      mr(1, {
        roles: ['author'],
        author: me,
        reviewers: [{ username: 'john', name: 'John', state: 'UNREVIEWED' }],
      }),
    ],
    { commitsSince: { [rowKey(H, 1)]: 3 } },
  )
  expect(row.newCommits).toBe(0)
  expect(row.attention).toBe('waiting')
})

test('an MR known only from notifications leaves once merged or closed', () => {
  const items = [item(9, 'mention'), item(10, 'reply')]
  expect(run([], { items }).map((row) => row.iid)).toEqual(expect.arrayContaining([9, 10]))
  expect(run([], { items, closed: [`${H}:9`] }).map((row) => row.iid)).toEqual([10])
})

test('a row knows whether it involves you: a role, or a notification', () => {
  const rows = run([mr(1, { roles: ['reviewer'] }), mr(2, { roles: [] })], { items: [item(9, 'mention')] })
  expect(rows.find((row) => row.iid === 1)?.involved).toBe(true)
  expect(rows.find((row) => row.iid === 2)?.involved).toBe(false)
  expect(rows.find((row) => row.iid === 9)?.involved).toBe(true)
})

test('a merged MR asks nothing of you', () => {
  const [row] = run([mr(1, { state: 'merged', mergedAt: '2026-10-11T11:00:00.000Z' })])
  expect(row.tags).toEqual([])
  expect(row.attention).toBe('done')
})

test('ticked right after your own action, it stays done when the refetch brings that action', () => {
  // Ticked at 10:05 from a list that still said 10:00; your approval at 10:04 moved the MR.
  const done = { [rowKey(H, 1)]: '2026-10-11T10:00:00.000Z|2026-10-11T10:05:00.000Z' }
  expect(run([mr(1, { updatedAt: '2026-10-11T10:04:00.000Z' })], { done })[0].done).toBe(true)
  // A change after the tick still brings it back.
  expect(run([mr(1, { updatedAt: '2026-10-11T10:07:00.000Z' })], { done })[0].done).toBe(false)
})
