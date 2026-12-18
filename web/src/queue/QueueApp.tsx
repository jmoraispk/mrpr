import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { MrOverview } from '../gitlab/mrOverview'
import { RailSlot } from '../review/railSlot'
import { hubRequest } from '../hub/api'
import { describeHostError } from '../hub/hostErrors'
import { Settings } from '../hub/Settings'
import { useUnreadTitle } from '../hub/useInbox'
import { ACTIVE_POLL_MAX_AGE_MS } from '../inbox/types'
import { platform } from '../platform/platform'
import type { ReviewTarget } from '../transport/types'
import { youApproved } from './approval'
import { snoozedRows, useMutedGroups, withoutMuted } from './groups'
import { KeyHelp } from './KeyHelp'
import { useSidebar } from './listSettings'
import type { QueueRow } from './model'
import { needsYouCount, type SidebarView } from './order'
import { MrHeader, type HeaderRequest } from './mr/MrHeader'
import { MrOverviewView } from './mr/MrOverview'
import { MrPanel } from './mr/MrPanel'
import { RebaseControl } from './mr/RebaseControl'
import { NoticeBar } from './NoticeBar'
import { focusNoteOf, markRowRead } from './readState'
import { parseSiteRoute, reviewHash, type ReviewTab, type SiteRoute } from './route'
import { Sidebar } from './sidebar/Sidebar'
import { TreeColumn } from './sidebar/TreeColumn'
import { useSidebarList } from './sidebar/useSidebarList'
import { migrateSnoozed } from './state'
import { useQueue } from './useQueue'
import { useQueueKeys } from './useQueueKeys'
import { useRowActions } from './useRowActions'
import { useTheme } from './theme'
import { useWide } from './useWide'

const REAUTH_CODES = new Set(['signed_out', 'gitlab_authentication_failed'])

function useSiteRoute(): SiteRoute {
  const [route, setRoute] = useState(() => parseSiteRoute(window.location.hash))
  useEffect(() => {
    const update = () => setRoute(parseSiteRoute(window.location.hash))
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return route
}

const sameMr = (row: QueueRow, target: ReviewTarget) =>
  row.hostId === target.hostId && row.project === target.project && row.iid === target.iid

/** The signed-in site: every MR on the left, the open one (or settings, or snoozed) on the right. */
export function QueueApp() {
  const queryClient = useQueryClient()
  const route = useSiteRoute()
  // Old snoozes become Done, once per browser.
  useEffect(() => {
    void migrateSnoozed()
  }, [])
  const queue = useQueue()
  const [muted] = useMutedGroups()
  // A muted repository is gone from the list and every count; its MRs still open from a link.
  const rows = useMemo(() => withoutMuted(queue.rows, muted), [queue.rows, muted])
  // Who you are on each host: your MRs go under From me.
  const users = queue.hosts.map((host) => `${host.hostId}=${host.username}`).join('\n')
  const isMine = useCallback(
    (row: QueueRow) =>
      row.mr?.author.username === queue.hosts.find((host) => host.hostId === row.hostId)?.username,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [users],
  )
  // The sidebar shows the active list or what you snoozed and muted; old #/snoozed links open the latter.
  const [view, setView] = useState<SidebarView>('active')
  const listRows = useMemo(
    () => (view === 'snoozed' ? snoozedRows(queue.rows, muted) : rows),
    [view, queue.rows, muted, rows],
  )
  const list = useSidebarList(listRows, isMine, view, muted)
  // Only the list and the MR scroll. Should anything scroll the page itself
  // (a scrollIntoView reaching past its panel), put it back.
  useEffect(() => {
    const snap = () => {
      const root = document.scrollingElement ?? document.documentElement
      if (root.scrollTop || root.scrollLeft) window.scrollTo(0, 0)
    }
    window.addEventListener('scroll', snap)
    return () => window.removeEventListener('scroll', snap)
  }, [])
  useEffect(() => {
    if (route.name !== 'snoozed') return
    setView('snoozed')
    // Replace the old link's entry, so Back does not land on it again.
    window.location.replace('#/')
  }, [route.name])
  const [sidebar, setSidebar] = useSidebar()
  // While dragging, the width follows the pointer; it is saved on release.
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const width = dragWidth ?? sidebar.width
  const [selected, setSelected] = useState<string | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [searchFocus, setSearchFocus] = useState(0)
  const [headerRequest, setHeaderRequest] = useState<HeaderRequest | null>(null)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const actions = useRowActions()
  useUnreadTitle(
    rows.filter((row) => !row.snoozed && !row.done && !row.folded && row.attention === 'needs-you')
      .length,
  )
  // Opening the queue is a sign the user is looking; catch up if the last
  // poll is stale rather than waiting up to two minutes for the next.
  useEffect(() => {
    void hubRequest('pollNow', { maxAgeMs: ACTIVE_POLL_MAX_AGE_MS }).catch(() => undefined)
  }, [])

  const openTarget = route.name === 'review' ? route.target : null
  const openRow = openTarget ? (queue.rows.find((row) => sameMr(row, openTarget)) ?? null) : null
  const openKey = openTarget ? `${openTarget.hostId}/${openTarget.project}/${openTarget.iid}` : null
  const openRowKey = openRow?.key ?? null
  // Opening an MR selects its row; an MR the list doesn't hold leaves nothing selected.
  useEffect(() => {
    if (openKey) setSelected(openRowKey)
  }, [openKey, openRowKey])

  const full = route.name === 'review' && route.full
  // On Changes and Since the code wants the width: the list stays folded
  // there unless you open it (b), and Overview keeps your usual choice.
  const onCode = route.name === 'review' && route.tab !== 'overview'
  const [codeSidebar, setCodeSidebar] = useState(false)
  const showSidebar = !full && (onCode ? codeSidebar : sidebar.open)
  // There the column keeps its place, width and top line, and holds the MR's files
  // instead of the list. Narrow windows have no column beside the page: the review keeps its rail.
  // Here, not in the sidebar: on Changes, or with the list hidden, the sidebar is
  // not on screen, and a page loaded then must still take your theme.
  const theme = useTheme()
  const wide = useWide()
  const showTree = onCode && !full && !showSidebar && wide
  const [railSlot, setRailSlot] = useState<HTMLDivElement | null>(null)
  const showColumn = showSidebar || showTree
  const toggleList = () => {
    const now = parseSiteRoute(window.location.hash)
    if (now.name === 'review' && now.tab !== 'overview' && !now.full) setCodeSidebar((open) => !open)
    else setSidebar({ ...sidebar, open: !sidebar.open })
  }
  // A drag cut short by hiding the sidebar (b, f) is dropped: the saved width shows.
  useEffect(() => {
    if (!showColumn) setDragWidth(null)
  }, [showColumn])
  // What keys act on: with the sidebar hidden, the MR on screen. Otherwise the
  // selected row while the list shows it or it is the open MR; with nothing
  // selected and nothing open, the first row.
  const listed = new Set(list.flat.map((row) => row.key))
  // From every row: the open MR of a muted repository is still the one keys act on.
  const selectedRow = selected ? (queue.rows.find((row) => row.key === selected) ?? null) : null
  const current = !showSidebar
    ? openRow
    : selectedRow
      ? listed.has(selectedRow.key) || selectedRow.key === openRowKey
        ? selectedRow
        : null
      : openTarget
        ? null
        : (list.flat[0] ?? null)
  // Where the selected row sat, so j/k carry on from there once it leaves.
  const anchor = useRef<{ key: string; index: number } | null>(null)
  useEffect(() => {
    const index = selected ? list.flat.findIndex((row) => row.key === selected) : -1
    if (selected && index >= 0) anchor.current = { key: selected, index }
  })

  const open = (row: QueueRow, tab: ReviewTab = 'overview') => {
    markRowRead(row)
    setSelected(row.key)
    window.location.hash = reviewHash(
      { hostId: row.hostId, project: row.project, iid: row.iid },
      {
        tab,
        noteId: tab === 'overview' ? focusNoteOf(row) : null,
        full: route.name === 'review' && route.full,
      },
    )
  }
  // r, x and n start their action in the MR header, opening the selected MR first.
  const ask = (request: HeaderRequest) => {
    if (current && current.key !== openRowKey) open(current)
    else if (!openTarget) return
    setHeaderRequest(request)
  }

  useQueueKeys(
    {
      move(delta) {
        const rows = list.flat
        // With the sidebar hidden there is no selection to see: j and k open the next MR.
        if (!rows.length || (!showSidebar && !openTarget)) return
        const index = current ? rows.indexOf(current) : -1
        const last = rows.length - 1
        const left = index < 0 && anchor.current?.key === selected ? anchor.current : null
        const next =
          index >= 0
            ? rows[Math.min(last, Math.max(0, index + delta))]
            : left
              ? // The rows after it moved up into its place.
                rows[delta > 0 ? Math.min(left.index, last) : Math.max(left.index - 1, 0)]
              : rows[0]
        if (showSidebar) setSelected(next.key)
        else open(next)
      },
      open: () => current && open(current),
      diffSince: () => current && open(current, 'since'),
      // d flips the open MR between its Overview and its Changes; with none open it opens the selected one on Changes.
      diffs() {
        const now = parseSiteRoute(window.location.hash)
        if (now.name === 'review') {
          window.location.hash = reviewHash(now.target, {
            tab: now.tab === 'overview' ? 'changes' : 'overview',
            full: now.full,
          })
        } else if (current) {
          open(current, 'changes')
        }
      },
      // o opens the MR on GitLab: the open one, else the selected row.
      gitlab() {
        const now = parseSiteRoute(window.location.hash)
        const link =
          now.name === 'review'
            ? document.querySelector<HTMLAnchorElement>('.mr-header a[data-key="o"]')
            : null
        const url = link?.href || current?.webUrl
        if (url) window.open(url, '_blank', 'noopener,noreferrer')
      },
      // Escape, f and b read the address as it is now: a second key can land
      // before the screen has caught up with the first.
      close() {
        if (helpOpen) {
          setHelpOpen(false)
          return
        }
        const now = parseSiteRoute(window.location.hash)
        if (now.name !== 'review') return
        window.location.hash = now.full
          ? reviewHash(now.target, { tab: now.tab, noteId: now.noteId })
          : '#/'
      },
      full() {
        const now = parseSiteRoute(window.location.hash)
        if (now.name !== 'review') return
        window.location.hash = reviewHash(now.target, {
          tab: now.tab,
          noteId: now.noteId,
          full: !now.full,
        })
      },
      sidebar() {
        const now = parseSiteRoute(window.location.hash)
        if (now.name === 'review' && now.full) {
          window.location.hash = reviewHash(now.target, { tab: now.tab, noteId: now.noteId })
          if (now.tab !== 'overview') setCodeSidebar(true)
          else if (!sidebar.open) setSidebar({ ...sidebar, open: true })
          return
        }
        toggleList()
      },
      search() {
        const now = parseSiteRoute(window.location.hash)
        if (now.name === 'review' && now.full) {
          window.location.hash = reviewHash(now.target, { tab: now.tab, noteId: now.noteId })
        }
        if (now.name === 'review' && now.tab !== 'overview') setCodeSidebar(true)
        else if (!sidebar.open) setSidebar({ ...sidebar, open: true })
        setSearchFocus((count) => count + 1)
      },
      help: () => setHelpOpen((value) => !value),
      // Like GitLab: you cannot approve your own MR, nor a merged one.
      approve() {
        if (!current || (current.mr && isMine(current)) || current.mr?.state === 'merged') return
        // Approving twice is refused by GitLab: say it stands instead.
        const overview = queryClient.getQueryData<MrOverview>([
          'overview',
          `${current.hostId}/${current.project}/${current.iid}`,
        ])
        if (youApproved(meFor(current.hostId), overview, current)) {
          actions.inform(`You already approved ${current.title}`)
          return
        }
        actions.approve(current)
      },
      snooze: () => current && actions.snooze(current),
      done: () => current && actions.markDone(current),
      reply: () => ask('reply'),
      comment: () => ask('comment'),
      changes: () => ask('changes'),
      nudge: () => ask('nudge'),
    },
    route.name !== 'settings',
  )
  const meFor = (hostId: string) =>
    queue.hosts.find((host) => host.hostId === hostId)?.username ?? ''
  const me = openTarget ? meFor(openTarget.hostId) : ''

  // Errors from either source: the queue's own fetch, or the inbox poll.
  const errors = new Map<string, { host: string; code: string }>()
  for (const host of queue.hosts) {
    if (host.error) errors.set(host.hostId, { host: host.host, code: host.error })
  }
  for (const host of queue.inbox?.hosts ?? []) {
    if (host.error && !errors.has(host.hostId)) {
      errors.set(host.hostId, { host: host.host, code: host.error.code })
    }
  }

  return (
    <div
      className={`q-shell${showColumn ? '' : ' is-sidebar-hidden'}${showTree ? ' has-tree' : ''}${openTarget ? ' has-mr' : ''}${
        route.name === 'settings' ? ' has-page' : ''
      }${helpOpen ? ' show-keys' : ''}`}
      style={{ ['--sidebar-width' as string]: `${width}px` }}
    >
      {showSidebar ? (
        <Sidebar
          theme={theme}
          rows={rows}
          list={list}
          loading={queue.isLoading}
          selectedKey={current?.key ?? null}
          openKey={openRowKey}
          onOpenRow={(row) => open(row)}
          onDoneRow={actions.markDone}
          onUnsnoozeRow={actions.snooze}
          onMuteGroup={(group) => actions.mute({ id: group.id, name: group.repo ?? group.name })}
          onUnmuteGroup={actions.unmute}
          view={view}
          onToggleView={() => setView(view === 'snoozed' ? 'active' : 'snoozed')}
          searchFocus={searchFocus}
          onSearchFocused={() => setSearchFocus(0)}
          width={width}
          updatedAt={queue.updatedAt}
          refreshing={queue.refreshing}
          onRefresh={queue.refresh}
          onResize={setDragWidth}
          onResizeEnd={(next) => {
            setDragWidth(null)
            setSidebar({ ...sidebar, width: next })
          }}
          onSearchDone={() => {
            if (list.flat[0]) setSelected(list.flat[0].key)
          }}
        />
      ) : showTree ? (
        <TreeColumn
          slotRef={setRailSlot}
          needsYou={needsYouCount(rows)}
          updatedAt={queue.updatedAt}
          refreshing={queue.refreshing}
          onRefresh={queue.refresh}
          width={width}
          onResize={setDragWidth}
          onResizeEnd={(next) => {
            setDragWidth(null)
            setSidebar({ ...sidebar, width: next })
          }}
        />
      ) : null}
      <main className="q-main-area">
        {route.name === 'queue' ? null : (
          // Narrow windows have no sidebar beside a page: this is the way back.
          <a className="q-back" href="#/">
            ← MRs
          </a>
        )}
        <NoticeBar notice={actions.notice} onUndo={actions.undo} onDismiss={actions.dismiss} />
        {[...errors.entries()].map(([hostId, error]) => (
          <p key={hostId} className="hub-error">
            {error.host}: {describeHostError(error.code)}{' '}
            {REAUTH_CODES.has(error.code) && !platform().needsToken ? (
              <button
                type="button"
                onClick={() =>
                  void platform().connectHost({
                    host: error.host,
                    apiBase: `https://${error.host}/api/v4`,
                  })
                }
              >
                Sign in again
              </button>
            ) : null}
          </p>
        ))}
        {route.name === 'settings' ? (
          <Settings />
        ) : route.name === 'review' ? (
          <RailSlot.Provider value={showTree ? railSlot : null}>
          <MrPanel
            key={openKey}
            target={route.target}
            row={openRow}
            me={me}
            tab={route.tab}
            full={route.full}
            noteId={route.noteId}
            header={(overview) => {
              const target = route.target
              // An MR outside the queue still gets the queue's notice, from its overview.
              const asRow = openRow ?? (overview ? rowFromOverview(overview, target) : null)
              return (
                <MrHeader
                  target={target}
                  me={me}
                  row={openRow}
                  overview={overview}
                  full={route.full}
                  fullHref={reviewHash(target, {
                    tab: route.tab,
                    noteId: route.noteId,
                    full: !route.full,
                  })}
                  closeHref="#/"
                  listShown={showSidebar}
                  onToggleList={toggleList}
                  onApprove={() => asRow && actions.approve(asRow)}
                  onRevoke={() => asRow && actions.revoke(asRow)}
                  onSnooze={() => openRow && actions.snooze(openRow)}
                  onReply={(id) => {
                    setReplyTo(id)
                    if (route.tab !== 'overview') {
                      window.location.hash = reviewHash(target, { full: route.full })
                    }
                  }}
                  request={headerRequest}
                  onRequestHandled={() => setHeaderRequest(null)}
                  rebase={overview ? <RebaseControl overview={overview} target={target} /> : undefined}
                />
              )
            }}
            overview={(overview, previous) => (
              <MrOverviewView
                overview={overview}
                target={route.target}
                me={me}
                previous={previous}
                replyTo={replyTo}
                onReplied={() => setReplyTo(null)}
                focusNoteId={route.noteId}
              />
            )}
          />
          </RailSlot.Provider>
        ) : (
          <div className="q-welcome">
            <p>Click an MR to open it.</p>
            <p className="q-muted">
              <kbd>j</kbd>/<kbd>k</kbd> move · <kbd>Enter</kbd> open · <kbd>h</kbd> all keys
            </p>
          </div>
        )}
      </main>
      <KeyHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  )
}

/** A stand-in queue row for an MR the queue doesn't list, so actions can name it. */
function rowFromOverview(overview: MrOverview, target: ReviewTarget): QueueRow {
  return {
    key: `${target.hostId}:${target.project}!${target.iid}`,
    hostId: target.hostId,
    host: target.hostId,
    mr: null,
    project: target.project,
    iid: target.iid,
    title: overview.title,
    webUrl: overview.webUrl,
    updatedAt: overview.updatedAt,
    score: 0,
    tags: [],
    attention: 'done',
    folded: false,
    minutes: 0,
    newCommits: 0,
    items: [],
    snoozed: false,
    done: false,
    involved: true,
  }
}
