import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type ReactNode } from 'react'

import type { MrOverview } from '../../gitlab/mrOverview'
import { createRuntimeTransport } from '../../transport/runtime'
import type { ReviewTarget } from '../../transport/types'
import { TagList } from '../TagList'
import type { TagKind } from '../tags'

/** Tags that only order the list: the open MR's header leaves them out. */
const LIST_ONLY = new Set<TagKind>(['blocking', 'waiting-on-you', 'quick-win'])
import { nudgeText, requestChangesText } from '../commentText'
import { Composer } from '../Composer'
import type { QueueRow } from '../model'
import { waitingOnYou } from '../activity'
import { latestWaiting } from '../readState'
import { QUEUE_QUERY_KEY } from '../useQueue'
import {
  faBars,
  faBell,
  faCheck,
  faClock,
  faComment,
  faCompress,
  faExpand,
  faGitlab,
  faXmark,
} from '../iconSet'
import { Icon } from '../icons'
import { youApproved } from '../approval'
import { DetailsStrip } from './DetailsStrip'
import { PipelineBox } from './PipelineBox'
import { When } from './When'

/** An action asked for from the keyboard, run once by the header. */
export type HeaderRequest = 'reply' | 'comment' | 'changes' | 'nudge'
/** The comment box: a plain comment, or one that requests changes (the box ticked). */
type Mode = null | 'comment' | 'changes' | 'nudge'

const WAITING = new Set(['UNREVIEWED', 'REVIEW_STARTED'])

/** The MR's title, who wants to merge what, and every action on it. */
export function MrHeader({
  target,
  row,
  overview,
  full,
  fullHref,
  closeHref,
  onApprove,
  onRevoke,
  onSnooze,
  onReply,
  request,
  onRequestHandled,
  extraActions,
  rebase,
  me,
  listShown = true,
  onToggleList,
}: {
  target: ReviewTarget
  row: QueueRow | null
  overview: MrOverview | undefined
  full: boolean
  fullHref: string
  closeHref: string
  onApprove: () => void
  /** Take back your approval. */
  onRevoke?: () => void
  onSnooze: () => void
  /** Reply happens in the Overview's thread; the header points to it. */
  onReply: (discussionId: string) => void
  request: HeaderRequest | null
  onRequestHandled: () => void
  /** More actions after the standard ones. */
  extraActions?: ReactNode
  /** Rebase, shown in the details strip when GitLab says it is needed. */
  rebase?: ReactNode
  /** Your username on this host, to find the thread waiting on you. */
  me: string
  /** Whether the MR list is beside the MR, and the button that folds or opens it. */
  listShown?: boolean
  onToggleList?: () => void
}) {
  const transport = useMemo(() => createRuntimeTransport(target), [target])
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<Mode>(null)
  const title = overview?.title ?? row?.title ?? `!${target.iid}`
  const author = overview?.author?.username ?? row?.mr?.author.username ?? null
  // Like GitLab: no Approve on your own MR. Unknown (no username yet) shows it.
  const isMine = Boolean(me) && author === me
  // A merged MR takes no more reviews.
  const merged = overview?.state === 'merged' || row?.mr?.state === 'merged'
  // Your approval stands: GitLab refuses a second one, so the header offers to take it back.
  const approved = youApproved(me, overview, row)
  // The thread waiting on you, from the MR itself: opening it marks the inbox read.
  const waitingId =
    (overview ? waitingOnYou(overview.discussions, me) : null) ??
    (row ? latestWaiting(row)?.discussionId : null) ??
    null
  const reviewers = row?.mr?.reviewers ?? overview?.reviewers ?? []
  const waitingReviewers = reviewers
    .filter((reviewer) => WAITING.has(reviewer.state))
    .map((reviewer) => reviewer.username)
  const canNudge =
    waitingReviewers.length > 0 &&
    (row
      ? row.tags.some((tag) => tag.kind === 'waiting-on-others')
      : Boolean(overview && overview.approvalsLeft > 0))

  async function comment(body: string) {
    await transport.postComment!(body)
    void queryClient.invalidateQueries({ queryKey: QUEUE_QUERY_KEY })
    void queryClient.invalidateQueries({ queryKey: ['overview'] })
  }

  useEffect(() => {
    if (!request) return
    onRequestHandled()
    if (request === 'reply') {
      if (waitingId) onReply(waitingId)
    } else if (request === 'comment') {
      setMode('comment')
    } else if (request === 'changes') {
      if (author) setMode('changes')
    } else if (request === 'nudge') {
      if (canNudge) setMode('nudge')
    }
    // Runs once per request; the handlers read this render's MR.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request])

  return (
    <header className="mr-header">
      <div className="mr-head-side">
      <div className="mr-head-controls">
        {onToggleList ? (
          <button
            type="button"
            className="mr-list-toggle"
            data-key="b"
            aria-pressed={listShown}
            aria-label={listShown ? 'Hide the MR list' : 'Show the MR list'}
            title={listShown ? 'Hide the MR list (b)' : 'Show the MR list (b)'}
            onClick={onToggleList}
          >
            <Icon icon={faBars} />
          </button>
        ) : null}
        {overview?.webUrl || row?.webUrl ? (
          <a
            href={overview?.webUrl || row?.webUrl}
            target="_blank"
            rel="noreferrer"
            data-key="o"
            aria-label="Open in GitLab"
            title="Open in GitLab (o)"
          >
            <Icon icon={faGitlab} />
          </a>
        ) : null}
        <a
          href={fullHref}
          data-key="f"
          className="mr-full-toggle"
          aria-label={full ? 'Leave full screen' : 'Full screen'}
          title={full ? 'Leave full screen (f)' : 'Full screen (f)'}
        >
          <Icon icon={full ? faCompress : faExpand} />
        </a>
        <a href={closeHref} data-key="Esc" aria-label="Close" title="Close (Esc)">
          <Icon icon={faXmark} />
        </a>
      </div>
      <PipelineBox target={target} webUrl={overview?.webUrl || row?.webUrl || null} />
      </div>
      <h2 className="mr-title">
        {title}
        {overview?.draft ? <span className="mr-draft">Draft</span> : null}
        {overview?.state === 'merged' || row?.mr?.state === 'merged' ? (
          <span className="mr-draft is-merged">Merged</span>
        ) : null}
      </h2>
      {/* The MR, its branches, its times: the repository is in the list, the author beside Activity. */}
      <p className="mr-meta">
        {overview?.webUrl || row?.webUrl ? (
          <a className="mr-iid" href={overview?.webUrl || row?.webUrl} target="_blank" rel="noreferrer">
            !{target.iid}
          </a>
        ) : (
          `!${target.iid}`
        )}
        {overview ? (
          <>
            {' · '}
            <span className="mr-branches">
              <code>{overview.sourceBranch}</code> → <code>{overview.targetBranch}</code>
            </span>
            {' · '}
            <span className="mr-times">
              opened <When iso={overview.createdAt} /> · updated <When iso={overview.updatedAt} />
            </span>
          </>
        ) : null}
      </p>
      {/* Tags say what the screen does not: Blocking, Waiting on you and Quick win only rank the
          list, and the reviewers line already shows your review is due. */}
      {row ? <TagList tags={row.tags.filter((tag) => !LIST_ONLY.has(tag.kind))} /> : null}
      {overview ? <DetailsStrip overview={overview} host={target.hostId} me={me} rebase={rebase} /> : null}
      <div className="mr-actions">
        {isMine || merged ? null : approved ? (
          <button type="button" className="mr-revoke" onClick={onRevoke} title="You approved this MR. Click to withdraw your approval.">
            <Icon icon={faCheck} />
            Revoke approval
          </button>
        ) : (
          <button type="button" className="q-primary" onClick={onApprove} data-key="a">
            <Icon icon={faCheck} />
            Approve
          </button>
        )}
        {merged ? null : (
          <button type="button" onClick={() => setMode('comment')} data-key="c">
            <Icon icon={faComment} />
            <span className="mr-action-label">Comment</span>
          </button>
        )}
        {canNudge && !merged ? (
          <button type="button" onClick={() => setMode('nudge')} data-key="n">
            <Icon icon={faBell} />
            <span className="mr-action-label">Nudge</span>
          </button>
        ) : null}
        {row ? (
          <button
            type="button"
            onClick={onSnooze}
            title="Hide it until you unsnooze it"
            data-key="s"
          >
            <Icon icon={faClock} />
            <span className="mr-action-label">{row.snoozed ? 'Unsnooze' : 'Snooze'}</span>
          </button>
        ) : null}
        {extraActions}
      </div>
      <div className="mr-compose">
        {mode === 'comment' || mode === 'changes' ? (
          <Composer
            key={mode}
            label="Comment"
            initial=""
            requestChanges={
              author ? { prefix: requestChangesText(author), on: mode === 'changes' } : undefined
            }
            onCancel={() => setMode(null)}
            onSend={comment}
          />
        ) : null}
        {mode === 'nudge' ? (
          <Composer
            label="Nudge"
            initial={nudgeText(waitingReviewers)}
            onCancel={() => setMode(null)}
            onSend={comment}
          />
        ) : null}
      </div>
    </header>
  )
}
