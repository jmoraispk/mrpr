import { useState } from 'react'

/** Someone's GitLab picture; their initial when they have none or it fails to load. */
export function Face({ name, avatarUrl }: { name: string; avatarUrl?: string | null }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (avatarUrl && failed !== avatarUrl) {
    return (
      <img
        className="mr-initial mr-face"
        src={avatarUrl}
        alt=""
        loading="lazy"
        onError={() => setFailed(avatarUrl)}
      />
    )
  }
  return (
    <span className="mr-initial" aria-hidden="true">
      {name.slice(0, 1)}
    </span>
  )
}
