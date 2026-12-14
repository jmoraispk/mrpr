import type { QueueRow } from './model'

export type SortBy = 'changed' | 'age' | 'size'
export const SORTS: SortBy[] = ['changed', 'age', 'size']
export const SORT_LABELS: Record<SortBy, string> = {
  changed: 'Last changed',
  age: 'Age',
  size: 'Size',
}
/** Which way each sort starts: the newest change, the oldest MR, the smallest diff. */
export const FIRST_DESCENDING: Record<SortBy, boolean> = { changed: true, age: false, size: false }

/** The sort and which way it runs. */
export interface ListOrder {
  sortBy: SortBy
  /** Largest key first: newest for Last changed and Age, largest for Size. */
  descending: boolean
}

export interface ListFilters {
  needsMeOnly: boolean
  hideDrafts: boolean
  /** Merged MRs stay listed (until ticked) unless this is off. */
  showMerged: boolean
  /** Every open MR in your repositories, not only yours and your reviews. */
  allMrs: boolean
}

/** Which MRs by your ✓: not ticked yet, ticked, or both. */
export type ListView = 'todo' | 'done' | 'all'
export const LIST_VIEWS: ListView[] = ['todo', 'done', 'all']
export const LIST_VIEW_LABELS: Record<ListView, string> = { todo: 'To do', done: 'Done', all: 'All' }

/** The sidebar's list: what is active, or what you snoozed or muted. */
export type SidebarView = 'active' | 'snoozed'

/** Whose MRs the sidebar lists: yours, or everyone else's. */
export type SidebarTab = 'mine' | 'others'
export const TABS: SidebarTab[] = ['mine', 'others']
export const TAB_LABELS: Record<SidebarTab, string> = { mine: 'From me', others: 'From others' }

/** One repository, with its rows in list order. */
export interface RowGroup {
  id: string
  /** The repository's path. */
  repo: string
  name: string
  rows: QueueRow[]
  needsYou: number
  /** A muted repository's group, in the snoozed view. */
  muted?: boolean
  /** Row key → its place in a stack, for rows in stacks of two or more. */
  stacks?: Record<string, StackPlace>
}

/** Where a row sits in a stack: MRs each targeting the source branch of the one below. */
export interface StackPlace {
  /** The bottom MR's row key: the one to review first, and the one the stack folds under. */
  base: string
  /** 0 for the base, 1 for the MR on it, and so on. */
  depth: number
  /** On the base: how many MRs sit above it. 0 on the others. */
  above: number
}

const branchKey = (row: QueueRow, branch: string) => `${row.hostId}\n${row.project}\n${branch}`

/**
 * Stacks kept together: each base (an MR not targeting another listed MR's branch) followed by
 * the MRs on it, depth first. A stack takes the place of its earliest row, so the sort still
 * decides where it goes; rows in no stack keep their order.
 */
export function stackRows(rows: QueueRow[]): { rows: QueueRow[]; stacks: Record<string, StackPlace> } {
  const bySource = new Map<string, QueueRow>()
  for (const row of rows) if (row.mr?.sourceBranch) bySource.set(branchKey(row, row.mr.sourceBranch), row)
  const below = (row: QueueRow): QueueRow | undefined => {
    const parent = row.mr?.targetBranch ? bySource.get(branchKey(row, row.mr.targetBranch)) : undefined
    return parent === row ? undefined : parent
  }
  const children = new Map<QueueRow, QueueRow[]>()
  for (const row of rows) {
    const parent = below(row)
    if (parent) children.set(parent, [...(children.get(parent) ?? []), row])
  }
  const baseOf = (row: QueueRow): QueueRow => {
    // Two MRs targeting each other's branches would loop: the first seen twice is the base.
    const seen = new Set<QueueRow>()
    let at = row
    for (let next = below(at); next && !seen.has(next); next = below(at)) {
      seen.add(at)
      at = next
    }
    return at
  }
  const out: QueueRow[] = []
  const stacks: Record<string, StackPlace> = {}
  const placed = new Set<QueueRow>()
  for (const row of rows) {
    const base = baseOf(row)
    if (placed.has(base)) continue
    const tree: [QueueRow, number][] = []
    const walk = (at: QueueRow, depth: number) => {
      if (placed.has(at)) return
      placed.add(at)
      tree.push([at, depth])
      for (const child of children.get(at) ?? []) walk(child, depth + 1)
    }
    walk(base, 0)
    out.push(...tree.map(([at]) => at))
    if (tree.length < 2) continue
    for (const [at, depth] of tree) stacks[at.key] = { base: base.key, depth, above: depth ? 0 : tree.length - 1 }
  }
  return { rows: out, stacks }
}

const time = (iso: string) => Date.parse(iso) || 0
type Compare = (a: QueueRow, b: QueueRow) => number
const newest: Compare = (a, b) => time(b.updatedAt) - time(a.updatedAt)

// What each sort compares; null when a row has no such value (no size without MR facts).
const SORT_KEY: Record<SortBy, (row: QueueRow) => number | null> = {
  changed: (row) => time(row.updatedAt),
  age: (row) => time(row.mr?.createdAt ?? row.updatedAt),
  size: (row) => (row.mr ? row.mr.additions + row.mr.deletions : null),
}

/** What the ↑/↓ button says about the order now. */
export function directionLabel(order: ListOrder): string {
  if (order.sortBy === 'size') return order.descending ? 'Largest first' : 'Smallest first'
  return order.descending ? 'Newest first' : 'Oldest first'
}

/** Rows by the sort, in its direction; rows without a value last; ties newest first, then by key. */
export function sortRows(rows: QueueRow[], order: ListOrder): QueueRow[] {
  const key = SORT_KEY[order.sortBy]
  const sign = order.descending ? -1 : 1
  return [...rows].sort((a, b) => {
    const x = key(a)
    const y = key(b)
    if (x !== y) {
      if (x === null) return 1
      if (y === null) return -1
      return sign * (x - y)
    }
    return newest(a, b) || a.key.localeCompare(b.key)
  })
}

function haystack(row: QueueRow): string {
  return [row.title, `!${row.iid}`, row.mr?.author.name ?? '', row.mr?.author.username ?? '', row.project]
    .join('\n')
    .toLowerCase()
}

/** What the sidebar lists. Bot-authored rows never are; snoozed ones only in the snoozed view. */
export function filterRows(
  rows: QueueRow[],
  filters: ListFilters,
  search: string,
  view: SidebarView = 'active',
  listView: ListView = 'todo',
): QueueRow[] {
  const query = search.trim().toLowerCase()
  return rows.filter(
    (row) =>
      !row.folded &&
      // The snoozed view's rows were chosen by snoozedRows (snoozed MRs, muted repositories).
      (view === 'snoozed' ||
        (!row.snoozed && (listView === 'all' || row.done === (listView === 'done')))) &&
      (filters.showMerged || row.mr?.state !== 'merged') &&
      // Notification-only rows (no facts) always; with All MRs, every row.
      (filters.allMrs || !row.mr || row.involved) &&
      (!filters.needsMeOnly || row.attention === 'needs-you' || row.attention === 'returned') &&
      (!filters.hideDrafts || !row.mr?.draft) &&
      (!query || haystack(row).includes(query)),
  )
}

export const repoGroupId = (row: QueueRow) => `repo:${row.hostId}:${row.project}`

/** The top line's count: active MRs (not bots, snoozed or ticked) that need you. */
export const needsYouCount = (rows: QueueRow[]) =>
  rows.filter((row) => !row.folded && !row.snoozed && !row.done && row.attention === 'needs-you').length

/**
 * One group per repository, ordered by their first row. Rows keep the order they come in, except
 * that a stack's MRs follow its base (see stackRows).
 */
export function groupRows(rows: QueueRow[]): RowGroup[] {
  const byRepo = new Map<string, QueueRow[]>()
  for (const row of rows) {
    const id = repoGroupId(row)
    byRepo.set(id, [...(byRepo.get(id) ?? []), row])
  }
  return [...byRepo].map(([id, list]) => {
    const stacked = stackRows(list)
    return {
      id,
      repo: list[0].project,
      name: list[0].project,
      rows: stacked.rows,
      needsYou: list.filter((row) => row.attention === 'needs-you').length,
      stacks: stacked.stacks,
    }
  })
}

/** Whether a row shows: in no stack, a stack's base, or in a stack that is open. */
export function rowShown(group: RowGroup, row: QueueRow, open: readonly string[]): boolean {
  const place = group.stacks?.[row.key]
  return !place || place.depth === 0 || open.includes(place.base)
}
