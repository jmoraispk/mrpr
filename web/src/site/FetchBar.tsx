import { useEffect, useState } from 'react'

import { requestsInFlight, subscribeInFlight } from '../gitlab/requestMeter'

/** Under this, a request ends before the bar would be seen, so it never shows. */
export const SHOW_AFTER_MS = 250

/**
 * A thin bar along the top of the page while anything is being read from
 * GitLab, whatever asked for it: the minute's poll, an MR opening, a refresh.
 */
export function FetchBar() {
  const [count, setCount] = useState(requestsInFlight)
  const [shown, setShown] = useState(false)
  useEffect(() => subscribeInFlight(setCount), [])
  useEffect(() => {
    if (count === 0) {
      setShown(false)
      return
    }
    const timer = window.setTimeout(() => setShown(true), SHOW_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [count > 0]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!shown || count === 0) return null
  const label = `Fetching from GitLab: ${count} request${count === 1 ? '' : 's'}`
  return (
    <div className="fetch-bar" role="progressbar" aria-label={label} title={label}>
      <span className="fetch-bar-fill" />
    </div>
  )
}
