import { useEffect, useRef, type CSSProperties } from 'react'

import { shortTime } from '../../hub/relativeTime'
import type { QueueRow } from '../model'
import { ReviewMark } from '../ReviewMark'
import { progressOf } from '../tags'

const ACTION_LABEL = { done: 'Mark done', undone: 'Move back to To do', unsnooze: 'Unsnooze' } as const

/**
 * One MR: title, then number, author, size, its reviewers' marks and when it last changed. In a
 * stack it also shows its branches, and the base says to review it first. A click opens it.
 */
export function MrRow({
  row,
  selected,
  current,
  onOpen,
  onAction,
  action = 'done',
  stack,
}: {
  row: QueueRow
  selected: boolean
  /** The MR open on the right. */
  current: boolean
  onOpen: () => void
  onAction: () => void
  /** The row's button: ✓ (mark done, or back to To do when done), Unsnooze (snoozed view), or none. */
  action?: 'done' | 'undone' | 'unsnooze' | null
  /** In a stack: how deep, and on its base how many MRs sit above it, whether they show, and a way to fold them. */
  stack?: { depth: number; above: number; open: boolean; onToggle: () => void }
}) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    // jsdom has no scrollIntoView.
    if (selected) ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selected])
  const unread = row.items.some((item) => !item.read)
  const needsYou = row.attention === 'needs-you' || row.attention === 'returned'
  // A stack's base is the MR to review first: the others build on it.
  const base = stack?.depth === 0 && stack.above > 0
  // Merged, on the train, or stopped on the way: the list says where it stands.
  const progress = progressOf(row.tags, row.mr?.state === 'merged')
  return (
    <article
      ref={ref}
      className={`sb-row${selected ? ' is-selected' : ''}${current ? ' is-current' : ''}${
        needsYou ? ' is-needs-you' : ''
      }${row.done ? ' is-done' : ''}${stack?.depth ? ' is-stacked' : ''}`}
      style={stack?.depth ? ({ '--stack-depth': Math.min(stack.depth, 4) } as CSSProperties) : undefined}
      aria-current={current ? 'true' : undefined}
      data-key={row.key}
      onClick={onOpen}
    >
      <div className="sb-title-line">
        <h3 className="sb-title">
          {unread ? <span className="sb-unread" aria-label="Unread" /> : null}
          <span className="sb-title-text">{row.title}</span>
        </h3>
        {base && row.mr?.state !== 'merged' ? <span className="sb-first">Review first</span> : null}
        {action ? (
          <button
            type="button"
            className={action === 'unsnooze' ? 'sb-unsnooze' : `sb-done${action === 'undone' ? ' is-done' : ''}`}
            aria-label={`${ACTION_LABEL[action]} ${row.title}`}
            title={ACTION_LABEL[action]}
            onClick={(event) => {
              // The row opens on click; this button never does.
              event.stopPropagation()
              onAction()
            }}
          >
            {action === 'unsnooze' ? (
              'Unsnooze'
            ) : (
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 8.5 6.5 12 13 4.5" />
              </svg>
            )}
          </button>
        ) : null}
      </div>
      <p className="sb-meta">
        !{row.iid}
        {row.mr ? (
          <>
            {' · '}
            {row.mr.author.name}
            {' · '}
            <span className="q-plus">+{row.mr.additions}</span>{' '}
            <span className="q-minus">−{row.mr.deletions}</span>
          </>
        ) : null}
        {row.mr?.reviewers.length ? (
          <>
            {' · '}
            <span className="sb-reviews">
              {row.mr.reviewers.map((reviewer) => (
                <ReviewMark key={reviewer.username} state={reviewer.state} who={reviewer.name} size={13} />
              ))}
            </span>
          </>
        ) : null}
        {' · '}
        {progress ? (
          <>
            <span className={`sb-chip is-${progress.tone}`}>{progress.text}</span>{' · '}
          </>
        ) : null}
        <time dateTime={row.updatedAt} title={new Date(row.updatedAt).toLocaleString()}>
          {shortTime(row.updatedAt)}
        </time>
      </p>
      {stack && row.mr ? (
        <p className="sb-branch" title={`${row.mr.sourceBranch} into ${row.mr.targetBranch}`}>
          {row.mr.sourceBranch} → {row.mr.targetBranch}
        </p>
      ) : null}
      {stack && stack.depth === 0 && stack.above > 0 ? (
        <button
          type="button"
          className="sb-stack-toggle"
          aria-expanded={stack.open}
          aria-label={`${stack.open ? 'Hide' : 'Show'} ${stack.above} stacked on !${row.iid}`}
          onClick={(event) => {
            // The row opens on click; this button never does.
            event.stopPropagation()
            stack.onToggle()
          }}
        >
          <span aria-hidden="true">{stack.open ? '▾' : '▸'}</span> {stack.above} stacked on this
        </button>
      ) : null}
    </article>
  )
}
