import { useState } from 'react'
import coderabbitMark from '../assets/coderabbit.svg'
import greptileMark from '../assets/greptile.svg'

export type ReviewerKind = 'coderabbit' | 'greptile' | 'human'

export interface ReviewerAuthor {
  name: string
  username: string
  avatar_url?: string
}

interface ReviewerMarkProps {
  author?: ReviewerAuthor
}

// oxlint-disable-next-line react/only-export-components
export function reviewerKind(author?: ReviewerAuthor): ReviewerKind {
  const name = author?.name.trim().toLowerCase()
  if (name === 'coderabbit') return 'coderabbit'
  if (name === 'greptile') return 'greptile'
  return 'human'
}

export function ReviewerMark({ author }: ReviewerMarkProps) {
  const kind = reviewerKind(author)
  // The picture GitLab shows; the initial stands in when there is none or it fails to load.
  const [failed, setFailed] = useState<string | null>(null)
  if (kind === 'coderabbit') {
    return (
      <img className="reviewer-mark" src={coderabbitMark} alt="CodeRabbit" />
    )
  }
  if (kind === 'greptile') {
    return <img className="reviewer-mark" src={greptileMark} alt="Greptile" />
  }

  const avatar = author?.avatar_url
  if (avatar && failed !== avatar) {
    return (
      <img
        className="author-avatar"
        src={avatar}
        alt=""
        loading="lazy"
        onError={() => setFailed(avatar)}
      />
    )
  }

  return (
    <span className="author-initial" aria-hidden="true">
      {(author?.name ?? '?').slice(0, 1).toUpperCase()}
    </span>
  )
}
