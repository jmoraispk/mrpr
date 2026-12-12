import type { ReactNode } from 'react'

import type { MrOverview } from '../../gitlab/mrOverview'
import { When } from './When'

const STATE_WORDS: Record<string, string> = {
  UNREVIEWED: 'to review',
  REVIEW_STARTED: 'reviewing',
  REVIEWED: 'reviewed',
  REQUESTED_CHANGES: 'changes requested',
  APPROVED: 'approved',
  UNAPPROVED: 'to review',
}
const PIPELINE_WORDS: Record<string, string> = {
  SUCCESS: 'passed',
  FAILED: 'failed',
  RUNNING: 'running',
  PENDING: 'pending',
  CANCELED: 'canceled',
  SKIPPED: 'skipped',
  MANUAL: 'manual',
}

/**
 * A reviewer's state as GitLab draws it: a dashed circle while the review is
 * still owed, a green tick once approved. The words stay as its name.
 */
function ReviewMark({ state }: { state: string }) {
  const word = STATE_WORDS[state] ?? state.toLowerCase()
  const kind = state.toLowerCase()
  return (
    <svg
      className={`mr-review-mark is-${kind}`}
      role="img"
      aria-label={word}
      width="16"
      height="16"
      viewBox="0 0 16 16"
    >
      <title>{word}</title>
      {state === 'APPROVED' ? (
        <>
          <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M5 8.2 7 10.2 11 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : state === 'REQUESTED_CHANGES' ? (
        <>
          <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 4.6v4.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="8" cy="11.2" r="0.95" fill="currentColor" />
        </>
      ) : state === 'REVIEWED' ? (
        <>
          <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="8" cy="8" r="2.4" fill="currentColor" />
        </>
      ) : state === 'REVIEW_STARTED' ? (
        <>
          <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.6 2.5" />
          <path d="M8 3.5a4.5 4.5 0 0 1 0 9z" fill="currentColor" />
        </>
      ) : (
        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.6 2.5" />
      )}
    </svg>
  )
}

/** Who reviews, what is approved, the pipeline, commits and labels: one wrapping line under the title. */
export function DetailsStrip({
  overview,
  host,
  me,
  rebase,
}: {
  overview: MrOverview
  host: string
  me: string
  /** Rebase, when GitLab says the branch needs it. */
  rebase?: ReactNode
}) {
  const pipeline = overview.pipeline
  const word = pipeline ? (PIPELINE_WORDS[pipeline.status] ?? pipeline.status.toLowerCase()) : null
  const approvals = overview.approvalsRequired
    ? `${overview.approvalsRequired - overview.approvalsLeft} of ${overview.approvalsRequired}`
    : String(overview.approvedBy.length)
  return (
    <ul className="mr-strip" aria-label="Details">
      <li>
        <span className="mr-strip-key">Reviewers</span>
        {overview.reviewers.length ? (
          overview.reviewers.map((reviewer) => (
            <span key={reviewer.username} className="mr-who">
              <span>{reviewer.username === me ? 'You' : reviewer.name}</span>
              <ReviewMark state={reviewer.state} />
            </span>
          ))
        ) : (
          <span className="mr-muted">none</span>
        )}
      </li>
      <li title={overview.approvedBy.map((a) => a.name).join(', ') || undefined}>
        <span className="mr-strip-key">Approvals</span> {approvals}
      </li>
      {pipeline && word ? (
        <li>
          <span className="mr-strip-key">Pipeline</span>{' '}
          {pipeline.path ? (
            <a
              href={`https://${host}${pipeline.path}`}
              target="_blank"
              rel="noreferrer"
              className={`mr-pipeline is-${pipeline.status.toLowerCase()}`}
            >
              {word}
            </a>
          ) : (
            <span className={`mr-pipeline is-${pipeline.status.toLowerCase()}`}>{word}</span>
          )}
        </li>
      ) : null}
      <li>
        {overview.commitCount} commit{overview.commitCount === 1 ? '' : 's'} · updated{' '}
        <When iso={overview.updatedAt} />
      </li>
      {overview.labels.map((label) => (
        <li key={label.title}>
          <span className="mr-label" style={{ borderColor: label.color }}>
            {label.title}
          </span>
        </li>
      ))}
      {rebase ? <li>{rebase}</li> : null}
    </ul>
  )
}
