const STATE_WORDS: Record<string, string> = {
  UNREVIEWED: 'to review',
  REVIEW_STARTED: 'reviewing',
  REVIEWED: 'reviewed',
  REQUESTED_CHANGES: 'changes requested',
  APPROVED: 'approved',
  UNAPPROVED: 'to review',
}

/**
 * A reviewer's state as GitLab draws it: a dashed circle while the review is
 * still owed, a green tick once approved. The words stay as its name, after
 * the reviewer's when `who` is given.
 */
export function ReviewMark({ state, who, size = 16 }: { state: string; who?: string; size?: number }) {
  const word = STATE_WORDS[state] ?? state.toLowerCase()
  const label = who ? `${who}: ${word}` : word
  const kind = state.toLowerCase()
  return (
    <svg
      className={`mr-review-mark is-${kind}`}
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox="0 0 16 16"
    >
      <title>{label}</title>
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
