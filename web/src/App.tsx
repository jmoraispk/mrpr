import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { ErrorState } from './review/ErrorState'
import { FileTree } from './review/FileTree'
import { diffStats, diffStatsLabel } from './review/diffStats'
import { projectUrlFrom } from './review/projectUrl'
import { useRailSlot } from './review/railSlot'
import type { ScrollRequest } from './review/DiffStream'
import { storedWrap } from './review/diffWrap'
import { MODE_KEY, ReviewToolbar } from './review/ReviewToolbar'
import { summarizeChanges } from './review/changeSummary'
import type { DiffMode } from './review/diffWorkerClient'
import {
  discussionsQueryKey,
  mergeFetchedDiscussions,
} from './review/discussionCache'
import { focusThread, locateNote } from './review/noteFocus'
import {
  changeStarts,
  flashRow,
  stepChange,
  type LineTarget,
} from './review/changeNav'
import { belongsToTarget } from './queue/useQueueKeys'
import { isBot } from './queue/bots'
import { useTransport } from './transport/context'

const DiffStream = lazy(() =>
  import('./review/DiffStream').then((module) => ({
    default: module.DiffStream,
  })),
)
const GeneralDiscussionsPanel = lazy(() =>
  import('./review/GeneralDiscussionsPanel').then((module) => ({
    default: module.GeneralDiscussionsPanel,
  })),
)

type UpdateState = 'idle' | 'updating' | 'success' | 'error'

type NavMove = 'next' | 'previous' | 'nextFile' | 'previousFile' | 'top'

/**
 * Keys that move through the diff. Comma and full stop sit unshifted on most
 * layouts, and the angle brackets beside them (or on them) do the same per file.
 */
const NAV_KEYS: Record<string, NavMove> = {
  '.': 'next',
  ',': 'previous',
  '>': 'nextFile',
  '<': 'previousFile',
  t: 'top',
}

export interface AppProps {
  /** Open with this note's thread in view, e.g. from the extension inbox. */
  focusNoteId?: number | null
  /** Open showing only what changed since your last review, when there was one. */
  startSince?: boolean
  /** False inside the MR panel: no top bar, since toggle or Approve (the panel has them). */
  chrome?: boolean
  /**
   * Set (even to null) when the parent owns the last look: the view then neither reads
   * nor writes it, and shows the diff since this commit when it is one.
   */
  sinceFrom?: string | null
  /** Start with inline comments shown, as the MR panel does. */
  showCommentsInitially?: boolean
  /** Overview's Only people choice: threads bots and AI reviewers opened stay out of the code. */
  onlyPeople?: boolean
}

export function App({
  focusNoteId = null,
  startSince = false,
  chrome = true,
  sinceFrom,
  showCommentsInitially = false,
  onlyPeople = false,
}: AppProps = {}) {
  const managed = sinceFrom !== undefined
  const queryClient = useQueryClient()
  const transport = useTransport()
  const [requestedFileIndex, setRequestedFileIndex] = useState(0)
  // In the queue on a wide window, the file tree goes in its left column, where the MR list was.
  const railSlot = useRailSlot()
  const dockRail = (rail: ReactNode) => (railSlot ? createPortal(rail, railSlot) : rail)
  const [scrollRequest, setScrollRequest] = useState<ScrollRequest | null>(
    null,
  )
  const scrollNonce = useRef(0)
  // The review controls live in the header, so their state lives here.
  const [mode, setMode] = useState<DiffMode>(() =>
    localStorage.getItem(MODE_KEY) === 'split' ? 'split' : 'unified',
  )
  const [wrap, setWrap] = useState(storedWrap)
  const [showComments, setShowComments] = useState(showCommentsInitially)
  const [inlineCount, setInlineCount] = useState(0)
  const [showGeneralDiscussions, setShowGeneralDiscussions] =
    useState(false)
  const [updateState, setUpdateState] = useState<UpdateState>('idle')
  const diffFocusRef = useRef<HTMLElement>(null)
  const config = useQuery({
    queryKey: ['config', transport.targetKey],
    queryFn: () => transport.getConfig(),
    staleTime: 30_000,
  })
  const mergeRequest = useQuery({
    queryKey: ['merge-request', transport.targetKey],
    queryFn: ({ signal }) => transport.getMergeRequest(signal),
    staleTime: 30_000,
    // Each visit reads the head afresh: "since your last review" depends on it.
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  // The head you reviewed before this visit: read fresh as the review opens,
  // then never again, so it keeps meaning "before" after this visit records a
  // new look. Readiness waits for this visit's read, not a cached earlier one.
  const lastLook = useQuery({
    queryKey: ['last-look', transport.targetKey],
    queryFn: async () => (await transport.lastLook?.()) ?? null,
    staleTime: Infinity,
    refetchOnMount: 'always',
    enabled: Boolean(transport.lastLook) && !managed,
  })
  const lastLookReady = managed || !transport.lastLook || lastLook.isFetchedAfterMount
  const [sinceChosen, setSince] = useState(startSince)
  // This visit's head, never a cached one from an earlier visit.
  const headSha = mergeRequest.isFetchedAfterMount ? mergeRequest.data?.sha : undefined
  // Only when the head moved since that look is there anything to show.
  const sinceAvailable = Boolean(
    lastLook.data && transport.getDiffsSince && headSha && lastLook.data !== headSha,
  )
  const diffSince = managed
    ? (sinceFrom ?? null)
    : sinceChosen && sinceAvailable
      ? lastLook.data!
      : null
  const diffs = useQuery({
    queryKey: ['diffs', transport.targetKey, diffSince ?? 'all'],
    queryFn: ({ signal }) =>
      diffSince
        ? transport.getDiffsSince!(diffSince, signal)
        : transport.getDiffs(signal),
    // Toggling "since" swaps the file list in place, not behind a loading screen.
    placeholderData: keepPreviousData,
    // Opening straight into "since": wait to learn what "since" means.
    enabled: !startSince || (lastLookReady && mergeRequest.isFetchedAfterMount),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const [approved, setApproved] = useState(false)
  const [approveError, setApproveError] = useState<string | null>(null)
  const looked = useRef(false)
  useEffect(() => {
    if (managed || looked.current || !headSha || !transport.markLooked || !lastLookReady) return
    looked.current = true
    void transport.markLooked(headSha)
  }, [managed, headSha, transport, lastLookReady])
  const discussions = useQuery({
    queryKey: discussionsQueryKey(transport.targetKey),
    queryFn: async ({ signal }) =>
      mergeFetchedDiscussions(
        queryClient,
        transport.targetKey,
        await transport.getDiscussions(signal),
      ),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const totalChanges = useMemo(
    () =>
      (diffs.data ?? []).reduce(
        (total, file) => {
          const stats = diffStats(file.diff)
          total.additions += stats.additions
          total.deletions += stats.deletions
          return total
        },
        { additions: 0, deletions: 0 },
      ),
    [diffs.data],
  )
  const changeSummary = useMemo(
    () => summarizeChanges(diffs.data ?? []),
    [diffs.data],
  )
  // Where every change starts, per file, for the keys and buttons that step through them.
  const starts = useMemo(
    () => (diffs.data ?? []).map((file) => changeStarts(file.diff ?? '')),
    [diffs.data],
  )
  const navigateRef = useRef<((move: NavMove) => void) | null>(null)
  // A change the scroller could not bring up to the reading line (the end of
  // the diff): the next step goes past it rather than landing on it again.
  const stuckAt = useRef<{ row: HTMLElement; scrollTop: number } | null>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || belongsToTarget(event)) return
      if (document.querySelector('dialog.q-modal[open]')) return
      const move = NAV_KEYS[event.key]
      if (!move || !navigateRef.current) return
      event.preventDefault()
      navigateRef.current(move)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // Only people (Overview's choice): threads a bot or AI reviewer opened stay out of the code.
  const codeDiscussions = useMemo(
    () =>
      onlyPeople
        ? (discussions.data ?? []).filter((discussion) => !isBot(discussion.notes[0]?.author))
        : (discussions.data ?? []),
    [discussions.data, onlyPeople],
  )
  const generalDiscussions = useMemo(
    () =>
      (discussions.data ?? []).filter((discussion) =>
        discussion.notes.every((note) => !note.position),
      ),
    [discussions.data],
  )

  const [focusNotice, setFocusNotice] = useState<string | null>(null)
  const focusedNote = useRef<number | null>(null)
  const cancelFocus = useRef<(() => void) | null>(null)
  useEffect(() => () => cancelFocus.current?.(), [])
  // Once per note: a later refetch of discussions must not yank the reader
  // back to the thread they arrived at.
  useEffect(() => {
    if (!focusNoteId || focusedNote.current === focusNoteId) return
    if (!diffs.data || !discussions.data) return
    focusedNote.current = focusNoteId
    cancelFocus.current?.()
    const location = locateNote(discussions.data, diffs.data, focusNoteId)
    const notFound = () =>
      setFocusNotice(
        'The comment you opened is no longer on this merge request’s current diff.',
      )
    if (!location) {
      notFound()
      return
    }
    setFocusNotice(null)
    if (location.kind === 'inline') {
      setShowComments(true)
      setRequestedFileIndex(location.fileIndex)
      scrollNonce.current += 1
      setScrollRequest({
        index: location.fileIndex,
        nonce: scrollNonce.current,
        discussionId: location.discussionId,
      })
    } else {
      setShowGeneralDiscussions(true)
    }
    cancelFocus.current = focusThread(location.discussionId, {
      scroll: location.kind === 'general',
      onMissing: notFound,
    })
  }, [focusNoteId, diffs.data, discussions.data])

  const requiredQueries = [config, mergeRequest, diffs]
  const error = requiredQueries.find(
    (query) => query.error && query.data === undefined,
  )?.error
  const isPending = requiredQueries.some((query) => query.isPending)

  if (error) {
    return (
      <ErrorState
        error={error}
        onRetry={() => {
            void Promise.all(
              requiredQueries.map((query) => query.refetch()),
            )
        }}
      />
    )
  }

  if (isPending || !config.data || !mergeRequest.data || !diffs.data) {
    return (
      <main className="state-screen" aria-live="polite">
        <div className="mrpr-loader" aria-hidden="true" />
        <p>Loading merge request…</p>
      </main>
    )
  }

  const activeFileIndex = Math.min(
    requestedFileIndex,
    Math.max(0, diffs.data.length - 1),
  )
  const activeFile = diffs.data[activeFileIndex]
  const fileCount = diffs.data.length

  function goToFile(index: number, line?: LineTarget) {
    if (index !== activeFileIndex) setUpdateState('idle')
    setRequestedFileIndex(index)
    scrollNonce.current += 1
    setScrollRequest({ index, nonce: scrollNonce.current, line })
  }

  function navigate(move: NavMove) {
    const scroller = diffFocusRef.current
    if (!scroller || !fileCount) return
    if (move === 'nextFile' || move === 'previousFile') {
      const index = activeFileIndex + (move === 'nextFile' ? 1 : -1)
      if (index >= 0 && index < fileCount) goToFile(index)
      return
    }
    if (move === 'top') {
      // Inside a file: its top. At a file's top already: the top of the MR.
      const section = scroller.querySelector<HTMLElement>(
        `[data-stream-index="${activeFileIndex}"]`,
      )
      const gap = section
        ? section.getBoundingClientRect().top - scroller.getBoundingClientRect().top
        : 0
      if (gap < -4) goToFile(activeFileIndex)
      else scroller.scrollTop = 0
      return
    }
    const stuck =
      stuckAt.current && stuckAt.current.scrollTop === scroller.scrollTop
        ? stuckAt.current.row
        : null
    const step = stepChange(
      move === 'next' ? 1 : -1,
      starts,
      activeFileIndex,
      scroller,
      move === 'next' ? stuck : null,
    )
    stuckAt.current = null
    if (!step) return
    if (step.kind === 'request') {
      goToFile(step.index, step.line)
      return
    }
    const before = scroller.scrollTop
    scroller.scrollTop += step.by
    if (Math.abs(scroller.scrollTop - before - step.by) > 2) {
      stuckAt.current = { row: step.row, scrollTop: scroller.scrollTop }
    }
    flashRow(step.row)
  }
  navigateRef.current = navigate
  const threadCount = discussions.data?.length ?? 0
  // The two commits the diff on screen runs between, for reading a whole file.
  const head = headSha ?? mergeRequest.data.sha
  const refs = mergeRequest.data.diff_refs
  const fullRefs = diffSince
    ? head
      ? { old: diffSince, new: head }
      : null
    : refs
      ? { old: refs.base_sha, new: refs.head_sha }
      : null
  const projectUrl = projectUrlFrom(mergeRequest.data.web_url)

  async function approveMergeRequest() {
    try {
      await transport.approve!()
      setApproved(true)
      setApproveError(null)
      // Approving counts as a look.
      if (headSha) void transport.markLooked?.(headSha)
    } catch {
      setApproveError("Couldn't approve. GitLab may not let you approve this one.")
    }
  }

  async function updateReview() {
    const activeFilePath = activeFile?.new_path ?? activeFile?.old_path
    setUpdateState('updating')

    try {
      const [mergeRequestResult, diffsResult, discussionsResult] =
        await Promise.all([
          mergeRequest.refetch(),
          diffs.refetch(),
          discussions.refetch(),
        ])
      const refreshedFileIndex = activeFilePath
        ? diffsResult.data?.findIndex(
            (file) =>
              file.new_path === activeFilePath ||
              file.old_path === activeFilePath,
          )
        : undefined

      if (refreshedFileIndex !== undefined && refreshedFileIndex >= 0) {
        setRequestedFileIndex(refreshedFileIndex)
      }

      setUpdateState(
        [mergeRequestResult, diffsResult, discussionsResult].some(
          (result) => result.error,
        )
          ? 'error'
          : 'success',
      )
    } catch {
      setUpdateState('error')
    }
  }

  return (
    <div className={`app-shell${chrome ? '' : ' is-embedded'}`}>
      {chrome ? (
      <header className="topbar">
        <a className="brand" href={mergeRequest.data.web_url}>
          <span className="brand-mark" aria-hidden="true" />
          <span>Mr. PR</span>
        </a>
        <div className="repository-context">
          {projectUrl ? (
            <a
              className="context-link"
              href={projectUrl}
              target="_blank"
              rel="noreferrer"
            >
              {config.data.project}
            </a>
          ) : (
            <span>{config.data.project}</span>
          )}
          <span className="separator" aria-hidden="true">
            /
          </span>
          <a
            className="context-link"
            href={mergeRequest.data.web_url}
            target="_blank"
            rel="noreferrer"
          >
            <strong>!{mergeRequest.data.iid}</strong>
          </a>
        </div>
        <div className="topbar-meta">
          <span className="connection-dot" aria-hidden="true" />
          <span>{config.data.host}</span>
        </div>
      </header>
      ) : null}

      <div className={`review-workspace${railSlot ? ' is-rail-docked' : ''}`}>
        {dockRail(
        <aside className="file-rail" aria-label="Changed files">
          <div className="rail-heading">
            <div>
              <span className="eyebrow">Changes</span>
              <div className="rail-summary">
                <strong>{diffs.data.length} files</strong>
                <span
                  className="rail-diff-stats"
                  aria-label={`Total changes: ${diffStatsLabel(totalChanges)}`}
                >
                  <span className="stat-addition" aria-hidden="true">
                    +{totalChanges.additions}
                  </span>
                  <span className="stat-deletion" aria-hidden="true">
                    −{totalChanges.deletions}
                  </span>
                </span>
                <span
                  className="change-summary"
                  aria-label={
                    `${changeSummary.modified} modified, ` +
                    `${changeSummary.added} new, ` +
                    `${changeSummary.deleted} deleted` +
                    (changeSummary.moved ? `, ${changeSummary.moved} moved` : '')
                  }
                >
                  <span className="count-mod" aria-hidden="true">
                    {changeSummary.modified} mod
                  </span>
                  <span className="count-new" aria-hidden="true">
                    {changeSummary.added} new
                  </span>
                  <span className="count-del" aria-hidden="true">
                    {changeSummary.deleted} del
                  </span>
                  {changeSummary.moved ? (
                    <span className="count-mov" aria-hidden="true">
                      {changeSummary.moved} mov
                    </span>
                  ) : null}
                </span>
              </div>
            </div>
            <span className="thread-count" title="Discussion count">
              {threadCount}
            </span>
          </div>
          <FileTree
            files={diffs.data}
            activeIndex={activeFileIndex}
            onSelect={(index) => goToFile(index)}
            onFocusDiff={() => diffFocusRef.current?.focus()}
          />
        </aside>,
        )}

        <main className="review-main" ref={diffFocusRef} tabIndex={-1}>
          <section className="merge-request-heading">
            <div className="heading-copy">
              <span className="eyebrow">
                {mergeRequest.data.state} · {mergeRequest.data.source_branch}
                <span aria-hidden="true"> → </span>
                {mergeRequest.data.target_branch}
              </span>
              <h1>{mergeRequest.data.title}</h1>
            </div>
            <div className="heading-actions">
              <div className="heading-actions-primary">
              <a
                className="gitlab-link"
                href={mergeRequest.data.web_url}
                target="_blank"
                rel="noreferrer"
              >
                Open in GitLab <span aria-hidden="true">↗</span>
              </a>
              <button
                className="review-update"
                disabled={updateState === 'updating'}
                type="button"
                onClick={() => void updateReview()}
              >
                {updateState === 'updating' ? 'Updating…' : 'Update'}
              </button>
              {chrome && !managed && sinceAvailable ? (
                <button
                  className="review-since"
                  aria-pressed={Boolean(diffSince)}
                  type="button"
                  onClick={() => setSince((value) => !value)}
                >
                  Since last review
                </button>
              ) : null}
              {chrome && diffSince ? (
                <span className="update-status">
                  Only what changed since last review; switch back to comment inline.
                </span>
              ) : null}
              {chrome && transport.approve ? (
                approved ? (
                  <span className="review-approved">Approved</span>
                ) : (
                  <button
                    className="review-approve"
                    type="button"
                    onClick={() => void approveMergeRequest()}
                  >
                    Approve
                  </button>
                )
              ) : null}
              {generalDiscussions.length > 0 ? (
                <button
                  className="mr-discussions-toggle"
                  aria-expanded={showGeneralDiscussions}
                  type="button"
                  onClick={() =>
                    setShowGeneralDiscussions((visible) => !visible)
                  }
                >
                  MR discussions ({generalDiscussions.length})
                </button>
              ) : null}
              {discussions.error ? (
                <button
                  className="discussion-load-error"
                  aria-label="Retry loading discussions"
                  type="button"
                  onClick={() => void discussions.refetch()}
                >
                  Comments unavailable · Retry
                </button>
              ) : null}
              {updateState === 'success' ? (
                <span className="update-status" aria-live="polite">
                  Review updated.
                </span>
              ) : null}
              {updateState === 'error' ? (
                <span className="update-status" aria-live="polite">
                  Review could not be fully updated.
                </span>
              ) : null}
              {approveError ? (
                <span className="update-status" role="alert">
                  {approveError}
                </span>
              ) : null}
              </div>
              <ReviewToolbar
                inlineCount={inlineCount}
                mode={mode}
                showComments={showComments}
                onModeChange={setMode}
                onToggleComments={() =>
                  setShowComments((visible) => !visible)
                }
                wrap={wrap}
                onWrapChange={setWrap}
              />
            </div>
          </section>

          {focusNotice ? (
            <p className="focus-notice" role="status">
              {focusNotice}
            </p>
          ) : null}

          {showGeneralDiscussions ? (
            <Suspense
              fallback={
                <section className="mr-discussions-panel">
                  Loading discussions…
                </section>
              }
            >
              <GeneralDiscussionsPanel
                discussions={generalDiscussions}
                onClose={() => setShowGeneralDiscussions(false)}
              />
            </Suspense>
          ) : null}

          {activeFile ? (
            <Suspense
              fallback={
                <section className="diff-stage diff-loading">
                  Preparing diff…
                </section>
              }
            >
              <DiffStream
                activeIndex={activeFileIndex}
                discussions={codeDiscussions}
                files={diffs.data}
                mode={mode}
                wrap={wrap}
                scrollRef={diffFocusRef}
                scrollRequest={scrollRequest}
                showComments={showComments}
                onActiveIndexChange={setRequestedFileIndex}
                onInlineCountChange={setInlineCount}
                onRequestShowComments={() => setShowComments(true)}
                readOnly={Boolean(diffSince)}
                fullRefs={fullRefs}
              />
            </Suspense>
          ) : (
            <section className="empty-review">
              <h2>No changed files</h2>
              <p>This merge request does not contain a renderable diff.</p>
            </section>
          )}
        </main>
        {activeFile ? (
          <nav className="diff-nav" aria-label="Move through the changes">
            <button
              type="button"
              data-key="t"
              aria-label="Top of the file"
              title="Top of the file (t)"
              onClick={() => navigate('top')}
            >
              <NavIcon d="M6 5h12M12 19V9m-5 5 5-5 5 5" />
            </button>
            <button
              type="button"
              data-key=","
              aria-label="Previous change"
              title="Previous change (,)"
              onClick={() => navigate('previous')}
            >
              <NavIcon d="m6 15 6-6 6 6" />
            </button>
            <button
              type="button"
              data-key="."
              aria-label="Next change"
              title="Next change (.)"
              onClick={() => navigate('next')}
            >
              <NavIcon d="m6 9 6 6 6-6" />
            </button>
          </nav>
        ) : null}
      </div>
    </div>
  )
}

function NavIcon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export default App
