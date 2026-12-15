import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'

import type { QueueMr } from '../../gitlab/queueFacts'
import { installPlatform } from '../../platform/platform'
import { createFakePlatform } from '../../test/fakePlatform'
import { buildQueue, type QueueRow } from '../model'
import type { RowGroup } from '../order'
import { useMutedGroups } from '../groups'
import type { SidebarView } from '../order'
import { Sidebar } from './Sidebar'
import { useTheme } from '../theme'
import { useSidebarList } from './useSidebarList'

const H = 'gitlab.example.com'
const JOAO = { username: 'joao', name: 'Joao', avatarUrl: null, bot: false }
const BOT = { username: 'renovate', name: 'Renovate', avatarUrl: null, bot: true }

function mr(id: number, over: Partial<QueueMr> = {}): QueueMr {
  return {
    id, iid: id, project: 'g/sdk', title: `MR ${id}`, webUrl: '',
    createdAt: '2026-10-11T00:00:00Z', updatedAt: '2026-10-11T10:00:00Z', roles: ['reviewer'],
    draft: false, approved: false, approvalsLeft: 1,
    author: { username: 'ana', name: 'Ana', avatarUrl: null, bot: false },
    reviewers: [{ username: 'joao', name: 'Joao', state: 'UNREVIEWED' }],
    additions: 120, deletions: 10, files: 2, pipeline: 'SUCCESS', labels: [], headSha: 'h',
    needsRebase: false, state: 'opened', mergedAt: null,
    sourceBranch: `branch-${id}`, targetBranch: 'main', ...over,
  }
}

const MRS = [
  mr(1, { title: 'Retry budget for webhooks', createdAt: '2026-10-09T00:00:00Z' }),
  mr(2, { title: 'Fix flaky test', additions: 4, deletions: 1 }),
  mr(3, {
    title: 'Port billing', roles: ['author'], author: JOAO, additions: 40, deletions: 8,
    reviewers: [{ username: 'john', name: 'John', state: 'UNREVIEWED' }],
    pipeline: 'FAILED', needsRebase: true, labels: ['ai'],
  }),
  mr(4, { title: 'Bump eslint', author: BOT }),
  mr(5, { title: 'Already approved', reviewers: [{ username: 'joao', name: 'Joao', state: 'APPROVED' }] }),
  mr(6, { title: 'Docs for the CLI', project: 'g/docs', draft: true }),
]

const rowsOf = (mrs: QueueMr[]): QueueRow[] =>
  buildQueue({
    hosts: [{ hostId: H, host: H, username: 'joao', mrs, error: null }],
    items: [], snoozed: {}, done: {}, commitsSince: {}, now: new Date('2026-10-11T12:00:00Z'),
  })

let fake: ReturnType<typeof createFakePlatform>
beforeEach(() => {
  fake = createFakePlatform()
  installPlatform(fake)
})

const isMine = (row: QueueRow) => row.mr?.author.username === 'joao'

/** The sidebar with the selection QueueApp would keep. */
function Harness({
  rows,
  onOpen,
  onDone,
  onUnsnooze,
  onMute,
  onRefresh,
  view,
}: {
  rows: QueueRow[]
  onOpen: (row: QueueRow) => void
  onDone: (row: QueueRow) => void
  onUnsnooze: (row: QueueRow) => void
  onMute: (group: RowGroup) => void
  onRefresh: () => void
  view: SidebarView
}) {
  const [muted] = useMutedGroups()
  const list = useSidebarList(rows, isMine, view, muted)
  const [selected, setSelected] = useState<string | null>(null)
  const theme = useTheme()
  return (
    <Sidebar
      theme={theme}
      rows={rows}
      list={list}
      loading={false}
      selectedKey={selected}
      openKey={null}
      updatedAt={Date.now()}
      refreshing={false}
      onRefresh={onRefresh}
      onDoneRow={onDone}
      onUnsnoozeRow={onUnsnooze}
      onMuteGroup={onMute}
      view={view}
      onToggleView={() => {}}
      onUnmuteGroup={() => {}}
      onOpenRow={(row) => {
        setSelected(row.key)
        onOpen(row)
      }}
      width={360}
      onResize={() => {}}
      onResizeEnd={() => {}}
      searchFocus={0}
      onSearchFocused={() => {}}
      onSearchDone={() => {}}
    />
  )
}

function show(rows: QueueRow[] = rowsOf(MRS), sidebarView: SidebarView = 'active') {
  const onOpen = vi.fn()
  const onDone = vi.fn()
  const onUnsnooze = vi.fn()
  const onMute = vi.fn()
  const onRefresh = vi.fn()
  const view = render(
    <Harness rows={rows} onOpen={onOpen} onDone={onDone} onUnsnooze={onUnsnooze} onMute={onMute} onRefresh={onRefresh} view={sidebarView} />,
  )
  return { onOpen, onDone, onUnsnooze, onMute, onRefresh, ...view }
}

const filtersButton = () => screen.getByRole('button', { name: /^Filters/ })
const titles = () =>
  screen.getAllByRole('article').map((row) => row.querySelector('.sb-title-text')?.textContent)
const rowNamed = (title: string) =>
  screen.getAllByRole('article').find((row) => row.textContent?.includes(title))!

test('the header counts what needs you; the footer, the rest', () => {
  show()
  const sidebar = screen.getByRole('complementary', { name: 'Merge requests' })
  expect(within(sidebar).getByText('3 need you')).toBeInTheDocument()
  expect(within(sidebar).queryByText(/min today/)).toBeNull()
  expect(within(sidebar).getByText('1 bot MR folded away')).toBeInTheDocument()
  expect(within(sidebar).getByRole('button', { name: 'Snoozed (0)' })).toHaveAttribute('aria-pressed', 'false')
  expect(within(sidebar).getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '#/settings')
})

test('rows leave reviewers to the MR header: no marks in the list', () => {
  show(rowsOf([mr(7, {
    title: 'Two reviewers',
    reviewers: [
      { username: 'joao', name: 'Joao', state: 'UNREVIEWED' },
      { username: 'john', name: 'John', state: 'APPROVED' },
    ],
  })]))
  const row = rowNamed('Two reviewers')
  expect(within(row).queryByRole('img', { name: /Joao|John/ })).toBeNull()
})

test('one group per repository; an MR that needs nobody is listed too', () => {
  show()
  expect(screen.getByRole('button', { name: /g\/sdk\s*2 \/ 3/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /g\/docs\s*1 \/ 1/ })).toBeInTheDocument()
  expect(titles()).toEqual(['Retry budget for webhooks', 'Fix flaky test', 'Already approved', 'Docs for the CLI'])
})

test('a row: its title, then number, author, size and a short time; no labels', () => {
  show()
  const row = rowNamed('Retry budget')
  expect(row).toHaveTextContent(/!1 · Ana · \+120 −10 · \S+$/)
  expect(row.querySelector('time')).toHaveAttribute('dateTime', '2026-10-11T10:00:00Z')
  expect(row.querySelector('time')?.textContent).not.toMatch(/ago/)
  expect(row.querySelector('.q-tag')).toBeNull()
  // data-key is for keyboard keys, shown on h; a row's id is not one.
  expect(row).not.toHaveAttribute('data-key')
  expect(within(row).queryByText(/Waiting on you|Quick win|Blocking/)).toBeNull()
})

test('a row that needs you has the accent bar; one waiting on others does not', async () => {
  const user = userEvent.setup()
  show()
  expect(rowNamed('Retry budget')).toHaveClass('is-needs-you')
  await user.click(screen.getByRole('tab', { name: /^From me/ }))
  expect(rowNamed('Port billing')).not.toHaveClass('is-needs-you')
})

test('one click opens a row', () => {
  const { onOpen } = show()
  fireEvent.click(rowNamed('Fix flaky test'))
  expect(onOpen).toHaveBeenCalledOnce()
  expect(onOpen.mock.calls[0][0]).toMatchObject({ iid: 2 })
  expect(screen.queryByRole('button', { name: 'Open full view' })).toBeNull()
})

test('a stack folds under its base MR, marked Review first; its toggle shows the rest without opening the base', () => {
  const stacked = [
    mr(11, { title: 'Stack base', sourceBranch: 'base', targetBranch: 'main' }),
    mr(12, { title: 'Stack middle', sourceBranch: 'mid', targetBranch: 'base' }),
    mr(13, { title: 'Stack top', sourceBranch: 'top', targetBranch: 'mid' }),
  ]
  const { onOpen } = show(rowsOf(stacked))
  expect(titles()).toEqual(['Stack base'])
  fireEvent.click(screen.getByRole('button', { name: 'Show 2 stacked on !11' }))
  expect(titles()).toEqual(['Stack base', 'Stack middle', 'Stack top'])
  expect(onOpen).not.toHaveBeenCalled()
  // As the landing page shows it: the base says to review it first, every MR its branches.
  expect(within(rowNamed('Stack base')).getByText('Review first')).toBeInTheDocument()
  expect(within(rowNamed('Stack top')).queryByText('Review first')).toBeNull()
  expect(within(rowNamed('Stack middle')).getByText('mid → base')).toBeInTheDocument()
  expect(rowNamed('Stack top')).toHaveStyle({ '--stack-depth': '2' })
  fireEvent.click(screen.getByRole('button', { name: 'Hide 2 stacked on !11' }))
  expect(titles()).toEqual(['Stack base'])
})

test('the sort menu and its direction button reorder each group, and are saved', async () => {
  const user = userEvent.setup()
  show()
  // Only these two, so the test holds whichever tab lists your own MR.
  const two = () =>
    titles().filter((title) => title === 'Fix flaky test' || title === 'Retry budget for webhooks')
  await user.selectOptions(screen.getByRole('combobox', { name: /^Sort/ }), 'Size')
  expect(two()).toEqual(['Fix flaky test', 'Retry budget for webhooks'])
  await user.click(screen.getByRole('button', { name: 'Smallest first' }))
  expect(two()).toEqual(['Retry budget for webhooks', 'Fix flaky test'])
  expect(screen.getByRole('button', { name: 'Largest first' })).toBeInTheDocument()
  await waitFor(async () =>
    expect(await fake.store.get('listOrder')).toEqual({ sortBy: 'size', descending: true }),
  )
  // A new sort starts in its own natural direction.
  await user.selectOptions(screen.getByRole('combobox', { name: /^Sort/ }), 'Last changed')
  expect(screen.getByRole('button', { name: 'Newest first' })).toBeInTheDocument()
})

test('no tag chips above the list', () => {
  show()
  expect(screen.queryByRole('button', { name: /Waiting on you \d/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
})

test('filters: needs me only, hide drafts, search, and clearing them', async () => {
  const user = userEvent.setup()
  show()
  await user.click(filtersButton())
  // An MR that needs nobody is listed until you tick it.
  expect(titles()).toContain('Already approved')
  await user.click(screen.getByRole('checkbox', { name: 'Needs me only' }))
  expect(titles()).not.toContain('Port billing')
  expect(titles()).not.toContain('Already approved')
  await user.click(screen.getByRole('checkbox', { name: 'Hide drafts' }))
  expect(titles()).not.toContain('Docs for the CLI')
  await user.type(screen.getByRole('searchbox', { name: 'Search MRs' }), 'zzz')
  expect(screen.getByText(/No MRs match/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(titles()).toEqual(
    expect.arrayContaining(['Docs for the CLI', 'Already approved']),
  )
  expect(screen.getByRole('searchbox', { name: 'Search MRs' })).toHaveValue('')
})

test('a group folds and stays folded', async () => {
  const user = userEvent.setup()
  show()
  await user.click(screen.getByRole('button', { name: /^g\/sdk\s*\d/ }))
  expect(titles()).toEqual(['Docs for the CLI'])
  await waitFor(async () =>
    expect(await fake.store.get('collapsedGroups')).toEqual([`repo:${H}:g/sdk`]),
  )
})

test('nothing at all; nothing done yet', async () => {
  const user = userEvent.setup()
  show([])
  expect(screen.getByText('Nothing waiting on you.')).toBeInTheDocument()
  await user.click(screen.getByRole('radio', { name: /^Done/ }))
  expect(screen.getByText('Nothing done yet.')).toBeInTheDocument()
})

test('the view switch sits by Sort: To do by default, Done and All one click away, and it is remembered', async () => {
  const user = userEvent.setup()
  const rows = rowsOf(MRS).map((row) => (row.iid === 2 ? { ...row, done: true } : row))
  show(rows)
  const views = screen.getByRole('radiogroup', { name: 'Which MRs' })
  expect(within(views).getByRole('radio', { name: /^To do/ })).toHaveAttribute('aria-checked', 'true')
  expect(titles()).not.toContain('Fix flaky test')
  await user.click(within(views).getByRole('radio', { name: /^Done/ }))
  expect(titles()).toEqual(['Fix flaky test'])
  await user.click(within(views).getByRole('radio', { name: /^All/ }))
  expect(titles()).toContain('Fix flaky test')
  expect(titles()).toContain('Retry budget for webhooks')
  await waitFor(async () => expect(await fake.store.get('listView')).toBe('all'))
})


test('rows carry a ✓ that marks done and never opens the row; no snooze button', () => {
  const { onOpen, onDone } = show()
  const button = screen.getByRole('button', { name: 'Mark done Fix flaky test' })
  expect(button).toHaveClass('sb-done')
  expect(button.querySelector('svg')).not.toBeNull()
  expect(screen.queryByRole('button', { name: /^Snooze / })).toBeNull()
  fireEvent.click(button)
  expect(onDone).toHaveBeenCalledOnce()
  expect(onDone.mock.calls[0][0]).toMatchObject({ iid: 2 })
  expect(onOpen).not.toHaveBeenCalled()
})

test('two tabs: From others first, From me for your own MRs, with counts, and the choice is saved', async () => {
  const user = userEvent.setup()
  show()
  const others = screen.getByRole('tab', { name: 'From others (4)' })
  expect(others).toHaveAttribute('aria-selected', 'true')
  expect(titles()).not.toContain('Port billing')
  await user.click(screen.getByRole('tab', { name: 'From me (1)' }))
  expect(titles()).toEqual(['Port billing'])
  await waitFor(async () => expect(await fake.store.get('sidebarTab')).toBe('mine'))
  // The counts follow the search.
  await user.type(screen.getByRole('searchbox', { name: 'Search MRs' }), 'flaky')
  expect(screen.getByRole('tab', { name: 'From others (1)' })).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: 'From me (0)' })).toBeInTheDocument()
})

test('Filters opens under the Sort row, one box per line, and stays open', async () => {
  const user = userEvent.setup()
  show()
  expect(screen.queryByRole('checkbox', { name: 'Needs me only' })).toBeNull()
  await user.click(filtersButton())
  expect(filtersButton()).toHaveAttribute('aria-expanded', 'true')
  for (const name of ['All MRs', 'Needs me only', 'Hide drafts', 'Show merged']) {
    expect(screen.getByRole('checkbox', { name })).toBeInTheDocument()
  }
  // Merged MRs are hidden until asked for.
  expect(screen.getByRole('checkbox', { name: 'Show merged' })).not.toBeChecked()
  // Who and what an MR shows lives in its own panel now.
  for (const name of ['Authored by me', "I'm the reviewer", 'Show done', 'Unresolved threads']) {
    expect(screen.queryByRole('checkbox', { name })).toBeNull()
  }
  await waitFor(async () => expect(await fake.store.get('filtersOpen')).toBe(true))
})

const groupNames = () => screen.getAllByRole('region').map((section) => section.getAttribute('aria-label'))
const dataTransfer = () => {
  const data = new Map<string, string>()
  return {
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    get types() {
      return [...data.keys()]
    },
  }
}

test('Rename… gives a repository a display name; Enter saves once; empty brings the real name back', async () => {
  const user = userEvent.setup()
  show()
  await user.click(screen.getByRole('button', { name: 'Options for g/sdk' }))
  await user.click(screen.getByRole('menuitem', { name: 'Rename…' }))
  const field = screen.getByRole('textbox', { name: 'Rename g/sdk' })
  await user.clear(field)
  await user.type(field, 'SDK{Enter}')
  expect(screen.getByRole('button', { name: /^SDK\s*\d/ })).toBeInTheDocument()
  await waitFor(async () => expect(await fake.store.get('groupNames')).toEqual({ [`repo:${H}:g/sdk`]: 'SDK' }))
  await user.click(screen.getByRole('button', { name: 'Options for SDK' }))
  await user.click(screen.getByRole('menuitem', { name: 'Rename…' }))
  await user.clear(screen.getByRole('textbox', { name: 'Rename SDK' }))
  await user.keyboard('{Enter}')
  expect(screen.getByRole('button', { name: /^g\/sdk\s*\d/ })).toBeInTheDocument()
  await waitFor(async () => expect(await fake.store.get('groupNames')).toEqual({}))
})

test('Move up and Move down reorder groups, and the order is saved', async () => {
  const user = userEvent.setup()
  show()
  expect(groupNames()).toEqual(['g/sdk', 'g/docs'])
  await user.click(screen.getByRole('button', { name: 'Options for g/docs' }))
  await user.click(screen.getByRole('menuitem', { name: 'Move up' }))
  expect(groupNames()).toEqual(['g/docs', 'g/sdk'])
  await waitFor(async () =>
    expect(await fake.store.get('groupOrder')).toEqual([`repo:${H}:g/docs`, `repo:${H}:g/sdk`]),
  )
})

test('dragging a group header onto another moves it there', () => {
  show()
  // jsdom has no DragEvent, so no pointer position: the drop lands below. Above vs below is
  // covered by moveGroup's tests and the end-to-end drag.
  const sdk = screen.getByRole('button', { name: /^g\/sdk\s*\d/ })
  const docsHead = screen.getByRole('button', { name: /^g\/docs\s*\d/ }).closest('h2')!
  const data = dataTransfer()
  fireEvent.dragStart(sdk, { dataTransfer: data })
  fireEvent.dragOver(docsHead, { dataTransfer: data })
  fireEvent.drop(docsHead, { dataTransfer: data })
  expect(groupNames()).toEqual(['g/docs', 'g/sdk'])
})

test('a drag that is not a group or a row does nothing to a header', () => {
  show()
  const sdkHead = screen.getByRole('button', { name: /^g\/sdk\s*\d/ }).closest('h2')!
  const files = { getData: () => '', types: ['Files'] }
  fireEvent.dragOver(sdkHead, { dataTransfer: files })
  fireEvent.drop(sdkHead, { dataTransfer: files })
  expect(groupNames()).toEqual(['g/sdk', 'g/docs'])
})

test('Mute repository asks the app to mute that repository', async () => {
  const user = userEvent.setup()
  const { onMute } = show()
  await user.click(screen.getByRole('button', { name: 'Options for g/docs' }))
  await user.click(screen.getByRole('menuitem', { name: 'Mute repository' }))
  expect(onMute).toHaveBeenCalledWith(expect.objectContaining({ id: `repo:${H}:g/docs`, repo: 'g/docs' }))
})

test('the footer counts snoozed MRs and muted repositories together', async () => {
  await fake.store.set({ mutedGroups: { 'repo:h:g/x': 'g/x' } })
  show()
  expect(await screen.findByRole('button', { name: 'Snoozed (1)' })).toBeInTheDocument()
})

test('a group header refuses a link dragged from another page, and a dropped file never leaves the app', async () => {
  show()
  const docsHead = (await screen.findByRole('button', { name: /^g\/docs\s*\d/ })).closest('h2')!
  const link = { getData: () => 'https://example.com', types: ['text/uri-list', 'text/plain'] }
  // Not cancelled: the browser shows the drop as not allowed here.
  expect(fireEvent.dragOver(docsHead, { dataTransfer: link })).toBe(true)
  const repoHead = screen.getByRole('button', { name: /^g\/sdk\s*\d/ }).closest('h2')!
  const files = { getData: () => '', types: ['Files'] }
  // Cancelled: the browser does not open the file in place of Mr. PR.
  expect(fireEvent.drop(repoHead, { dataTransfer: files })).toBe(false)
  expect(groupNames()).toEqual(['g/sdk', 'g/docs'])
})

test('the refresh button sits in the header, and Sort sits above the tabs', () => {
  const { onRefresh } = show()
  const head = document.querySelector('.sb-head') as HTMLElement
  fireEvent.click(within(head).getByRole('button', { name: /^Refresh/ }))
  expect(onRefresh).toHaveBeenCalledOnce()
  const sort = screen.getByRole('combobox', { name: /^Sort/ })
  const tabs = screen.getByRole('tablist', { name: 'Whose MRs' })
  expect(sort.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('in the snoozed view, a snoozed row offers Unsnooze and nothing snoozed says so', () => {
  const snoozed = rowsOf(MRS).map((row) => (row.iid === 2 ? { ...row, snoozed: true } : row))
  const { onUnsnooze } = show(snoozed.filter((row) => row.snoozed), 'snoozed')
  fireEvent.click(screen.getByRole('button', { name: 'Unsnooze Fix flaky test' }))
  expect(onUnsnooze).toHaveBeenCalledOnce()
  expect(screen.getByRole('button', { name: /^Active \(\d+\)$/ })).toHaveAttribute('aria-pressed', 'true')
})

test('an empty snoozed view says Nothing snoozed.', () => {
  show([], 'snoozed')
  expect(screen.getByText('Nothing snoozed.')).toBeInTheDocument()
})

test('the footer has no + Project', () => {
  show()
  expect(screen.queryByRole('button', { name: '+ Project' })).toBeNull()
})

test('a merged MR is hidden by default; shown, it says so in its row', async () => {
  const user = userEvent.setup()
  show(rowsOf([mr(1, { title: 'Shipped it', state: 'merged', mergedAt: '2026-10-11T09:00:00Z' })]))
  expect(screen.queryByText('Shipped it')).toBeNull()
  await user.click(filtersButton())
  await user.click(screen.getByRole('checkbox', { name: 'Show merged' }))
  await screen.findByText('Shipped it')
  expect(within(rowNamed('Shipped it')).getByText('Merged')).toHaveClass('sb-chip')
})
