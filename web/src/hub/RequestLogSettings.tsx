import { useState } from 'react'

import { logFileName, requestLog, requestLogging, setRequestLogging } from '../gitlab/requestMeter'

/**
 * The request log: on by default, it keeps the last hour of GitLab requests
 * (what was read, status, time taken; no project paths or ids) so a problem
 * report can carry it. Nothing leaves the browser unless the user downloads it.
 */
export function RequestLogSettings() {
  const [on, setOn] = useState(requestLogging)
  function download() {
    const url = URL.createObjectURL(new Blob([requestLog()], { type: 'text/plain' }))
    const link = document.createElement('a')
    link.href = url
    link.download = logFileName()
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }
  return (
    <section className="hub-section">
      <h3 className="eyebrow">Request log</h3>
      <label className="hub-check">
        <input
          type="checkbox"
          checked={on}
          onChange={(event) => {
            setRequestLogging(event.target.checked)
            setOn(event.target.checked)
          }}
        />{' '}
        Keep a log of GitLab requests
      </label>
      <p className="hub-note">
        The last hour: what was read, its status and how long it took, with no
        project names or ids. It stays in this browser unless you download it,
        for example to attach to feedback.
      </p>
      <button type="button" onClick={download} disabled={!on}>
        Download log
      </button>
    </section>
  )
}
