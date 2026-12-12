import { useEffect, useState } from 'react'

import { fetchProgress, subscribeProgress } from '../gitlab/requestMeter'

/** Under this, a request ends before the bar would be seen, so it never shows. */
export const SHOW_AFTER_MS = 250

/**
 * A bar along the top of the page while anything is being read from GitLab,
 * whatever asked for it: the minute's poll, an MR opening, a refresh. It fills
 * as the run's requests finish, and a note under it says what is being read
 * and how many of how many are done.
 */
export function FetchBar() {
  const [progress, setProgress] = useState(fetchProgress)
  const [shown, setShown] = useState(false)
  const busy = progress.inFlight > 0
  useEffect(() => subscribeProgress(setProgress), [])
  useEffect(() => {
    if (!busy) {
      setShown(false)
      return
    }
    const timer = window.setTimeout(() => setShown(true), SHOW_AFTER_MS)
    return () => window.clearTimeout(timer)
  }, [busy])
  if (!shown || !busy) return null
  const { started, done, reading } = progress
  const percent = Math.round((done / Math.max(started, 1)) * 100)
  const what = reading.length ? reading.join(', ') : 'GitLab'
  const label = `Reading ${what} from GitLab: ${done} of ${started} done`
  return (
    <>
      <div
        className="fetch-bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span className="fetch-bar-fill" style={{ width: `${Math.max(percent, 4)}%` }} />
      </div>
      <div className="fetch-note" aria-hidden="true">
        Reading {what} · {done}/{started}
      </div>
    </>
  )
}
