import { useState, type FormEvent } from 'react'

import { platform } from '../platform/platform'
import { redirectUri, signIn, signInBlocker } from './auth'
import { siteConfig } from './config'
import type { Server } from './server'
import { validateApplicationId } from './applicationId'
import { rememberHost } from './servers'

function Copyable({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  return (
    <span className="setup-copyable">
      <code>{value}</code>
      <button
        type="button"
        aria-label={`Copy ${label}`}
        onClick={() => {
          // A refused copy (permissions, insecure page) must not fail silently.
          const copy = navigator.clipboard?.writeText(value) ?? Promise.reject(new Error('no clipboard'))
          void copy.then(
            () => setState('copied'),
            () => setState('failed'),
          )
        }}
      >
        {state === 'copied' ? 'Copied' : state === 'failed' ? "Couldn't copy" : 'Copy'}
      </button>
    </span>
  )
}

const tutorial = (step: number) => `${import.meta.env.BASE_URL}tutorial/step-${step}.png`

export function SetupView({
  server,
  replacing,
  onBack,
}: {
  server: Server
  /** The directory's broken id, when this setup replaces it. */
  replacing?: string
  onBack: () => void
}) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const redirect = redirectUri()
  const blocker = signInBlocker()
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const result = validateApplicationId(value)
    if (!result.ok) {
      setError(result.message)
      return
    }
    setError(null)
    setBusy(true)
    try {
      const site = { host: server.host, clientId: result.clientId }
      await rememberHost(platform().store, site)
      await signIn(site, window.location.hash || '#/', siteConfig().scopes)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      setBusy(false)
    }
  }

  return (
    <main className="setup">
      <header className="setup-intro">
        <h1>
          {replacing
            ? `The saved setup for ${server.host} no longer works`
            : `Set up Mr. PR for ${server.host}`}
        </h1>
        <p>
          Mr. PR has no Application ID for this server yet. If a colleague at
          your organization already set one up, ask them for it and paste it in
          step 3; otherwise, three steps, under a minute. To keep Mr. PR 100%
          private, it runs as an application on your own GitLab server.
        </p>
      </header>
      <ol className="setup-steps">
        <li className="setup-step">
          <h2>
            <span className="setup-number">1</span> Open your Applications page and click
            "Add new application"
          </h2>
          <a className="setup-open" href={`${server.origin}/oauth/applications`} target="_blank" rel="noreferrer">
            Open {server.host} applications ↗
          </a>
          <a href={tutorial(1)} target="_blank" rel="noreferrer">
            <img src={tutorial(1)} alt="GitLab's Applications page with the Add new application button marked" />
          </a>
        </li>
        <li className="setup-step">
          <a href={tutorial(2)} target="_blank" rel="noreferrer">
            <img src={tutorial(2)} alt="The new application form with each field to fill in marked" />
          </a>
          <h2>
            <span className="setup-number">2</span> Fill in these values, then click "Save application"
          </h2>
          <dl className="setup-values">
            <dt>Name</dt>
            <dd><Copyable label="Name" value="Mr. PR" /></dd>
            <dt>Redirect URI</dt>
            <dd><Copyable label="Redirect URI" value={redirect} /></dd>
            <dt>Confidential</dt>
            <dd><strong>Untick it</strong></dd>
            <dt>Scopes</dt>
            <dd>
              Tick <code>api</code>
            </dd>
          </dl>
        </li>
        <li className="setup-step">
          <a href={tutorial(3)} target="_blank" rel="noreferrer">
            <img src={tutorial(3)} alt="The saved application page with the Application ID's copy button marked and the Secret crossed out" />
          </a>
          <h2>
            <span className="setup-number">3</span> Copy the Application ID (not the Secret) and paste it here
          </h2>
          <form className="setup-form" onSubmit={(event) => void submit(event)}>
            <label htmlFor="application-id">Application ID</label>
            <p className="setup-hint">
              It's at the top of GitLab's page, labelled "Application ID". The
              Secret below it is not what Mr. PR needs.
            </p>
            <p className="setup-hint">
              Using an application made earlier? Its Redirect URI must include{' '}
              <code>{redirect}</code>. If it doesn't, edit the application in
              GitLab and add it on a line of its own, or GitLab will refuse the
              sign-in.
            </p>
            <input
              id="application-id"
              autoComplete="off"
              spellCheck={false}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            {blocker ? <p className="signin-notice" role="alert">{blocker}</p> : null}
            {error && error !== blocker ? <p className="signin-notice" role="alert">{error}</p> : null}
            <button className="signin-button" type="submit" disabled={busy || blocker !== null}>
              {busy ? 'Opening GitLab…' : 'Sign in'}
            </button>
          </form>
        </li>
      </ol>
      <button className="setup-back" type="button" onClick={onBack}>
        ← Use a different link
      </button>
    </main>
  )
}
