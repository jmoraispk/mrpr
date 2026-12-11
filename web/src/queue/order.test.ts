import { expect, test } from 'vitest'

import type { QueueMr } from '../gitlab/queueFacts'
import type { QueueRow } from './model'
import {
  directionLabel,
  filterRows,
  groupRows,
  repoGroupId,
  rowShown,
  sortRows,
  stackRows,
  type ListFilters,
  type ListOrder,
} from './order'

function facts(over: Partial<QueueMr> = {}): QueueMr {
  return {
    additions: 10,
    deletions: 0,
    createdAt: '2026-10-01T00:00:00Z',
    draft: false,
    labels: [],
    roles: ['reviewer'],
    author: { username: 'ana', name: 'Ana', avatarUrl: null, bot: false },
    ...over,
  } as QueueMr
}

function row(n: number, over: Partial<QueueRow> = {}): QueueRow {
  return {
    key: `h:${n}`,
    hostId: 'h',
    host: 'h',
    mr: facts(),
    project: 'g/a',
    iid: n,
    title: `MR ${n}`,
    webUrl: '',
    updatedAt: '2026-10-11T10:00:00Z',
    tags: [],
    attention: 'done',
    folded: false,
    minutes: 1,
    score: 0,
    items: [],
    snoozed: false,
    done: false,
    involved: true,
    ...over,
  } as QueueRow
}

const iids = (rows: QueueRow[]) => rows.map((r) => r.iid)
const at = (iso: string) => ({ updatedAt: iso })
const CHANGED: ListOrder = { sortBy: 'changed', descending: true }

test('Last changed: newest first, or oldest first when flipped; ties by key', () => {
  const rows = [
    row(1, at('2026-10-11T08:00:00Z')),
    row(2, at('2026-10-11T12:00:00Z')),
    row(3, at('2026-10-11T10:00:00Z')),
    row(4, at('2026-10-11T10:00:00Z')),
  ]
  expect(iids(sortRows(rows, CHANGED))).toEqual([2, 3, 4, 1])
  expect(iids(sortRows(rows, { ...CHANGED, descending: false }))).toEqual([1, 3, 4, 2])
})

test('Age: oldest MR first by default; an MR without a created date uses its last change', () => {
  const rows = [
    row(1, { mr: facts({ createdAt: '2026-10-05T00:00:00Z' }) }),
    row(2, { mr: facts({ createdAt: '2026-10-01T00:00:00Z' }) }),
    row(3, { mr: null, updatedAt: '2026-10-03T00:00:00Z' }),
  ]
  expect(iids(sortRows(rows, { sortBy: 'age', descending: false }))).toEqual([2, 3, 1])
  expect(iids(sortRows(rows, { sortBy: 'age', descending: true }))).toEqual([1, 3, 2])
})

test('Size: smallest first by default; rows without a size go last either way', () => {
  const rows = [
    row(1, { mr: facts({ additions: 50, deletions: 0 }) }),
    row(2, { mr: null }),
    row(3, { mr: facts({ additions: 3, deletions: 2 }) }),
  ]
  expect(iids(sortRows(rows, { sortBy: 'size', descending: false }))).toEqual([3, 1, 2])
  expect(iids(sortRows(rows, { sortBy: 'size', descending: true }))).toEqual([1, 3, 2])
})

test('the direction button says which way the list runs', () => {
  expect(directionLabel({ sortBy: 'changed', descending: true })).toBe('Newest first')
  expect(directionLabel({ sortBy: 'changed', descending: false })).toBe('Oldest first')
  expect(directionLabel({ sortBy: 'age', descending: false })).toBe('Oldest first')
  expect(directionLabel({ sortBy: 'size', descending: false })).toBe('Smallest first')
  expect(directionLabel({ sortBy: 'size', descending: true })).toBe('Largest first')
})

const NONE: ListFilters = {
  needsMeOnly: false,
  hideDrafts: false,
  showMerged: true,
  allMrs: false,
}

test('To do lists rows not ticked, Done the ticked ones, All both; snoozed and folded rows in none', () => {
  const rows = [
    row(1, { attention: 'needs-you' }),
    row(2, { attention: 'needs-you', done: true }),
    row(3, { attention: 'needs-you', snoozed: true }),
    row(4, { attention: 'needs-you', folded: true }),
  ]
  expect(iids(filterRows(rows, NONE, ''))).toEqual([1])
  expect(iids(filterRows(rows, NONE, '', 'active', 'todo'))).toEqual([1])
  expect(iids(filterRows(rows, NONE, '', 'active', 'done'))).toEqual([2])
  expect(iids(filterRows(rows, NONE, '', 'active', 'all'))).toEqual([1, 2])
})

test('Show merged off hides merged MRs; open MRs that need nobody always list', () => {
  const rows = [row(1, { mr: facts({ state: 'merged' }) }), row(2, { attention: 'done' })]
  expect(iids(filterRows(rows, NONE, ''))).toEqual([1, 2])
  expect(iids(filterRows(rows, { ...NONE, showMerged: false }, ''))).toEqual([2])
})

test('Needs me only keeps what needs you and what came back; Hide drafts hides drafts', () => {
  const rows = [
    row(1, { attention: 'needs-you' }),
    row(2, { attention: 'returned' }),
    row(3, { attention: 'waiting' }),
    row(4, { attention: 'needs-you', mr: facts({ draft: true }) }),
  ]
  expect(iids(filterRows(rows, { ...NONE, needsMeOnly: true }, ''))).toEqual([1, 2, 4])
  expect(iids(filterRows(rows, { ...NONE, hideDrafts: true }, ''))).toEqual([1, 2, 3])
})

test('search matches title, !iid, author and repository, in any case', () => {
  const rows = [
    row(1, { attention: 'needs-you', title: 'Retry budget' }),
    row(22, { attention: 'needs-you', mr: facts({ author: { username: 'li', name: 'Li Wei', avatarUrl: null, bot: false } }) }),
    row(3, { attention: 'needs-you', project: 'g/payments' }),
  ]
  expect(iids(filterRows(rows, NONE, 'RETRY'))).toEqual([1])
  expect(iids(filterRows(rows, NONE, '!22'))).toEqual([22])
  expect(iids(filterRows(rows, NONE, 'li wei'))).toEqual([22])
  expect(iids(filterRows(rows, NONE, 'payments'))).toEqual([3])
  expect(iids(filterRows(rows, NONE, '  '))).toEqual([1, 22, 3])
})

test('rows group by repository, in the order their first row comes', () => {
  const rows = [
    row(1, { project: 'g/zeta', attention: 'needs-you' }),
    row(2, { project: 'g/web', attention: 'needs-you' }),
    row(3, { project: 'g/zeta' }),
  ]
  const groups = groupRows(rows)
  expect(groups.map((g) => [g.id, g.repo, g.name, iids(g.rows), g.needsYou])).toEqual([
    ['repo:h:g/zeta', 'g/zeta', 'g/zeta', [1, 3], 1],
    ['repo:h:g/web', 'g/web', 'g/web', [2], 1],
  ])
  expect(repoGroupId(rows[0])).toBe('repo:h:g/zeta')
})

test('the snoozed view keeps snoozed and done rows, still never folded ones', () => {
  const rows = [
    row(1, { attention: 'needs-you', snoozed: true }),
    row(2, { attention: 'done', snoozed: true }),
    row(3, { attention: 'needs-you', folded: true, snoozed: true }),
  ]
  expect(iids(filterRows(rows, NONE, '', 'snoozed'))).toEqual([1, 2])
  expect(iids(filterRows(rows, NONE, ''))).toEqual([])
})

test('without All MRs, MRs nobody involved you in are hidden; notification-only rows always show', () => {
  const mine = row(1, { mr: facts({ roles: ['author'] }), involved: true })
  const review = row(2, { mr: facts({ roles: ['reviewer'] }), involved: true })
  const note = row(3, { mr: null, involved: true })
  const other = row(4, { mr: facts({ roles: [] }), involved: false })
  const rows = [mine, review, note, other]
  expect(iids(filterRows(rows, NONE, ''))).toEqual([1, 2, 3])
  expect(iids(filterRows(rows, { ...NONE, allMrs: true }, ''))).toEqual([1, 2, 3, 4])
})

test('a stack follows its base, in the place of its earliest row; the others keep their order', () => {
  const on = (source: string, target: string) => ({ mr: facts({ sourceBranch: source, targetBranch: target }) })
  const rows = [row(3, on('c', 'b')), row(9, on('solo', 'main')), row(1, on('a', 'main')), row(2, on('b', 'a')), row(4, on('d', 'a'))]
  const [group] = groupRows(rows)
  expect(iids(group.rows)).toEqual([1, 2, 3, 4, 9])
  expect(group.stacks).toEqual({
    'h:1': { base: 'h:1', depth: 0, above: 3 },
    'h:2': { base: 'h:1', depth: 1, above: 0 },
    'h:3': { base: 'h:1', depth: 2, above: 0 },
    'h:4': { base: 'h:1', depth: 1, above: 0 },
  })
  expect(iids(group.rows.filter((r) => rowShown(group, r, [])))).toEqual([1, 9])
  expect(iids(group.rows.filter((r) => rowShown(group, r, ['h:1'])))).toEqual([1, 2, 3, 4, 9])
})

test("stacks never cross repositories, and two MRs on each other's branches still list once", () => {
  const on = (source: string, target: string) => facts({ sourceBranch: source, targetBranch: target })
  const loop = stackRows([row(1, { mr: on('a', 'b') }), row(2, { mr: on('b', 'a') })])
  expect(iids(loop.rows).sort()).toEqual([1, 2])
  const apart = groupRows([row(1, { project: 'g/a', mr: on('a', 'main') }), row(2, { project: 'g/b', mr: on('b', 'a') })])
  expect(apart.map((g) => g.stacks)).toEqual([{}, {}])
})
