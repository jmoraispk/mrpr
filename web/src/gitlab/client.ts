import { codeForStatus, GitLabError } from './errors'
import { labelFor, startRequest } from './requestMeter'

const TIMEOUT_MS = 30_000
/**
 * How long to wait before asking again after a 429, when GitLab's Retry-After
 * is not readable (it is not a CORS-safelisted header). Reads only: a write
 * is never sent twice.
 */
export const THROTTLE_WAITS_MS = [5_000, 15_000]
const RETRY_AFTER_CAP_MS = 60_000

function retryAfterMs(response: Response): number | null {
  const value = response.headers.get('retry-after')
  if (!value) return null
  const seconds = Number(value)
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now()
  return Number.isFinite(ms) && ms >= 0 ? Math.min(ms, RETRY_AFTER_CAP_MS) : null
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })
}

/** A GraphQL body that only reads. */
const isQuery = (json: unknown) =>
  Boolean(json && typeof json === 'object' && 'query' in json) &&
  !/^\s*mutation\b/.test(String((json as { query: unknown }).query))

export interface RequestOptions {
  json?: unknown
  params?: Record<string, string>
  signal?: AbortSignal
}

/** Never let a credential ride out of the client inside an error message. */
function scrub(message: string, credential: string): string {
  return credential ? message.split(credential).join('[redacted]') : message
}

export class GitLabClient {
  private readonly apiBase: string
  private readonly graphqlUrl: string
  private readonly auth: string | (() => Promise<string>)
  private readonly beforeWrite?: () => Promise<void>

  /**
   * `auth` is a personal access token (sent as `PRIVATE-TOKEN`), or a function
   * returning an OAuth access token (sent as a bearer token). The function is
   * called for every request, so a token refreshed in between is picked up.
   */
  constructor(
    apiBase: string,
    auth: string | (() => Promise<string>),
    // Called before every REST request that changes something; it may wait or refuse.
    hooks: { beforeWrite?: () => Promise<void> } = {},
  ) {
    this.apiBase = apiBase.replace(/\/+$/, '')
    // REST lives at /api/v4 and GraphQL beside it at /api/graphql.
    this.graphqlUrl = this.apiBase.replace(/\/v4$/, '/graphql')
    this.auth = auth
    this.beforeWrite = hooks.beforeWrite
  }


  /** The REST root this client talks to: one per GitLab host. */
  get apiRoot(): string {
    return this.apiBase
  }

  private url(path: string, params?: Record<string, string>): string {
    const url = new URL(`${this.apiBase}${path}`)
    for (const [key, value] of Object.entries(params ?? {})) {
      url.searchParams.set(key, value)
    }
    return url.toString()
  }

  /** One request, counted by the request meter; a read that gets a 429 waits and asks again. */
  private async send(
    method: string,
    url: string,
    options: RequestOptions = {},
  ): Promise<{ response: Response; credential: string }> {
    const label = labelFor(method, url, options.json)
    const safe = method === 'GET' || isQuery(options.json)
    for (let attempt = 0; ; attempt += 1) {
      const finish = startRequest(label)
      let sent: { response: Response; credential: string }
      try {
        sent = await this.sendOnce(method, url, options)
      } catch (error) {
        finish(0, attempt > 0)
        throw error
      }
      finish(sent.response.status, attempt > 0)
      if (sent.response.status !== 429 || !safe || attempt >= THROTTLE_WAITS_MS.length) return sent
      await sleep(retryAfterMs(sent.response) ?? THROTTLE_WAITS_MS[attempt], options.signal)
    }
  }

  private async sendOnce(
    method: string,
    url: string,
    options: RequestOptions,
  ): Promise<{ response: Response; credential: string }> {
    const credential =
      typeof this.auth === 'string' ? this.auth : await this.auth()
    const headers: Record<string, string> =
      typeof this.auth === 'string'
        ? { 'PRIVATE-TOKEN': credential }
        : { Authorization: `Bearer ${credential}` }
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json'
    }
    const timeout = AbortSignal.timeout(TIMEOUT_MS)
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeout])
      : timeout
    try {
      const response = await fetch(url, {
        method,
        headers,
        body:
          options.json === undefined ? undefined : JSON.stringify(options.json),
        signal,
      })
      return { response, credential }
    } catch (error) {
      if (timeout.aborted) {
        throw new GitLabError(504, 'GitLab request timed out', 'gitlab_timeout')
      }
      if (options.signal?.aborted) throw error
      throw new GitLabError(502, 'Could not reach GitLab', 'gitlab_unavailable')
    }
  }

  private static async raiseForError(
    response: Response,
    credential: string,
  ): Promise<void> {
    if (response.ok) return
    const text = await response.text()
    let message = text
    try {
      const payload = JSON.parse(text) as unknown
      if (payload && typeof payload === 'object' && 'message' in payload) {
        const value = (payload as { message: unknown }).message
        message = typeof value === 'string' ? value : JSON.stringify(value)
      } else if (payload !== null && typeof payload !== 'object') {
        message = String(payload)
      }
    } catch {
      // Not JSON; the raw body is the message.
    }
    throw new GitLabError(
      response.status,
      scrub(message, credential),
      codeForStatus(response.status),
    )
  }

  async request<T>(
    method: string,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    if (method !== 'GET') await this.beforeWrite?.()
    const { response, credential } = await this.send(
      method,
      this.url(path, options.params),
      options,
    )
    await GitLabClient.raiseForError(response, credential)
    return (await response.json()) as T
  }

  /** A GET whose answer is text, such as a file's raw content. */
  async requestText(path: string, options: RequestOptions = {}): Promise<string> {
    const { response, credential } = await this.send(
      'GET',
      this.url(path, options.params),
      options,
    )
    await GitLabClient.raiseForError(response, credential)
    return response.text()
  }

  async paginate<T>(path: string, signal?: AbortSignal): Promise<T[]> {
    const results: T[] = []
    let page = 1
    for (;;) {
      const { response, credential } = await this.send(
        'GET',
        this.url(path, { page: String(page), per_page: '100' }),
        { signal },
      )
      await GitLabClient.raiseForError(response, credential)
      results.push(...((await response.json()) as T[]))
      const next = response.headers.get('x-next-page')
      if (!next) return results
      page = Number(next)
    }
  }

  /**
   * One GraphQL request. GitLab answers a failed query with 200 and an
   * `errors` array, so a query error is raised here rather than surfacing as
   * missing data somewhere further down.
   */
  async graphql<T>(
    query: string,
    variables: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<T> {
    const { response, credential } = await this.send('POST', this.graphqlUrl, {
      json: { query, variables },
      signal,
    })
    await GitLabClient.raiseForError(response, credential)
    const payload = (await response.json()) as {
      data?: T
      errors?: { message: string }[]
    }
    if (payload.errors?.length) {
      throw new GitLabError(
        502,
        scrub(payload.errors.map((error) => error.message).join('; '), credential),
        'gitlab_graphql_error',
      )
    }
    if (payload.data === undefined) {
      throw new GitLabError(
        502,
        'GitLab returned no GraphQL data',
        'gitlab_graphql_error',
      )
    }
    return payload.data
  }
}
