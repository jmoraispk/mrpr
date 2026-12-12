/**
 * Every GitLab request this page makes: how many are running now (for the
 * progress bar) and what the last ten minutes held (for `mrprRequests()` in
 * the console). Nothing here leaves the browser, and no URL is kept whole:
 * project paths and ids are folded out of each label.
 */

export interface RequestRecord {
  /** When it started (ms). */
  at: number
  /** `GET /projects/:id/merge_requests/:iid/diffs`, or `graphql Facts`. */
  label: string
  /** HTTP status; 0 when it never got an answer. */
  status: number
  ms: number
  /** Waited out a 429 and asked again. */
  retried: boolean
}

export interface RequestStats {
  windowMinutes: number
  total: number
  perMinute: number
  /** 429 answers. */
  throttled: number
  failed: number
  medianMs: number
  inFlight: number
  /** Busiest first. */
  byLabel: { label: string; count: number; medianMs: number }[]
}

/**
 * The run of requests going on now: it starts when one begins with none
 * running and ends when the last one finishes. `done` of `started` is how far
 * it got; more may start before it ends, so the share can step back.
 */
export interface FetchProgress {
  inFlight: number
  started: number
  done: number
  /** What is being read now, in words: `merge requests`, `diffs`, ... */
  reading: string[]
}

/** The log keeps this long, and at most KEEP_COUNT requests. */
const KEEP_MS = 60 * 60_000
const KEEP_COUNT = 5_000
/** Set to `off` when the user turned the log off in Settings; on otherwise. */
export const REQUEST_LOG_KEY = 'mrpr:requestLog'

const readLogging = () => {
  try {
    return globalThis.localStorage?.getItem(REQUEST_LOG_KEY) !== 'off'
  } catch {
    return true
  }
}
let logging = readLogging()

/** Whether requests are kept for the log (counting for the bar goes on either way). */
export const requestLogging = () => logging

/** Turn the log on or off; off also forgets what it held. */
export function setRequestLogging(on: boolean): void {
  logging = on
  try {
    if (on) globalThis.localStorage?.removeItem(REQUEST_LOG_KEY)
    else globalThis.localStorage?.setItem(REQUEST_LOG_KEY, 'off')
  } catch {
    // Storage refused (private mode): the choice lasts for this page.
  }
  if (!on) records = []
}

let records: RequestRecord[] = []
let inFlight = 0
let started = 0
let done = 0
const running = new Map<number, string>()
const runningLabels = new Map<number, string>()
let nextId = 0
const listeners = new Set<(inFlight: number) => void>()
const progressListeners = new Set<(progress: FetchProgress) => void>()

const notify = () => {
  for (const listener of listeners) listener(inFlight)
  const progress = fetchProgress()
  for (const listener of progressListeners) listener(progress)
}

/** A label from `labelFor`, said the way a person would. */
export function readingOf(label: string): string {
  if (/^graphql (Facts|MergedFacts|RepoMrs|Involved|Watched)$/.test(label)) return 'merge requests'
  if (/^graphql (Mr|MrOverview|MrOverviewMore)$/.test(label)) return 'merge request'
  if (/^graphql (MoreDiscussions)$/.test(label) || /\/(discussions|notes)\b/.test(label)) return 'comments'
  if (/^graphql Activity$/.test(label) || /\/(events|todos)\b/.test(label)) return 'activity'
  if (/\/(diffs|changes)\b/.test(label)) return 'diffs'
  if (/\/repository\/(compare|files)\b/.test(label)) return 'code'
  if (/\/commits\b/.test(label)) return 'commits'
  if (/\/approvals?\b/.test(label)) return 'approvals'
  if (/\/pipelines?\b/.test(label)) return 'pipelines'
  if (/\/merge_requests\/:iid$/.test(label)) return 'merge request'
  return 'GitLab'
}

export function fetchProgress(): FetchProgress {
  return { inFlight, started, done, reading: [...new Set(running.values())] }
}

/** Called with the run's progress whenever it changes; returns an unsubscribe. */
export function subscribeProgress(listener: (progress: FetchProgress) => void): () => void {
  progressListeners.add(listener)
  return () => {
    progressListeners.delete(listener)
  }
}

/** `/projects/g%2Fp/merge_requests/12/diffs?page=2` → `/projects/:id/merge_requests/:iid/diffs`. */
export function labelFor(method: string, url: string, body?: unknown): string {
  if (body && typeof body === 'object' && 'query' in body) {
    const query = String((body as { query: unknown }).query)
    const name = /^\s*(query|mutation)\s+(\w+)/.exec(query)
    return `graphql ${name ? name[2] : 'anonymous'}`
  }
  const path = new URL(url).pathname.replace(/^.*?\/api\/v4/, '')
  const folded = path
    .replace(/^\/projects\/[^/]+/, '/projects/:id')
    .replace(/\/merge_requests\/\d+/, '/merge_requests/:iid')
    .replace(/\/discussions\/[^/]+/, '/discussions/:id')
    .replace(/\/files\/[^/]+/, '/files/:path')
    .replace(/\/\d+(?=\/|$)/g, '/:n')
  return `${method} ${folded}`
}

/** Mark a request started; call the returned function with its status when it ends. */
export function startRequest(label: string): (status: number, retried?: boolean) => void {
  const at = Date.now()
  if (inFlight === 0) {
    started = 0
    done = 0
  }
  inFlight += 1
  started += 1
  const id = nextId++
  running.set(id, readingOf(label))
  runningLabels.set(id, label)
  notify()
  let finished = false
  return (status, retried = false) => {
    if (finished) return
    finished = true
    inFlight -= 1
    done += 1
    running.delete(id)
    runningLabels.delete(id)
    const now = Date.now()
    if (logging) {
      records = records.filter((record) => now - record.at < KEEP_MS).slice(-(KEEP_COUNT - 1))
      records.push({ at, label, status, ms: now - at, retried })
    }
    notify()
  }
}

/** Called with the number of requests running whenever it changes; returns an unsubscribe. */
export function subscribeInFlight(listener: (inFlight: number) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const requestsInFlight = () => inFlight

const median = (values: number[]) => {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/** What the last `minutes` (at most sixty) of requests looked like. */
export function requestStats(minutes = 10, now = Date.now()): RequestStats {
  const windowMinutes = Math.min(Math.max(minutes, 1), KEEP_MS / 60_000)
  const recent = records.filter((record) => now - record.at < windowMinutes * 60_000)
  const groups = new Map<string, number[]>()
  for (const record of recent) groups.set(record.label, [...(groups.get(record.label) ?? []), record.ms])
  return {
    windowMinutes,
    total: recent.length,
    perMinute: Math.round((recent.length / windowMinutes) * 10) / 10,
    throttled: recent.filter((record) => record.status === 429).length,
    failed: recent.filter((record) => record.status === 0 || record.status >= 400).length,
    medianMs: median(recent.map((record) => record.ms)),
    inFlight,
    byLabel: [...groups]
      .map(([label, times]) => ({ label, count: times.length, medianMs: median(times) }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
  }
}

/**
 * The last hour of requests as plain lines, oldest first, to paste into
 * a bug report: time, label, status, duration, whether a 429 was waited out.
 * Labels hold no project paths or ids, so nothing private goes with it.
 */
export function requestLog(now = Date.now()): string {
  const stats = requestStats(KEEP_MS / 60_000, now)
  const head = [
    `mrpr request log, ${new Date(now).toISOString()}${logging ? '' : ' (logging is off in Settings)'}`,
    `last ${stats.windowMinutes} min: ${stats.total} requests, ${stats.perMinute}/min, ${stats.throttled} throttled, ${stats.failed} failed, median ${stats.medianMs} ms, ${stats.inFlight} running`,
    '',
  ]
  const lines = records
    .filter((record) => now - record.at < KEEP_MS)
    .sort((a, b) => a.at - b.at)
    .map((record) =>
      [
        new Date(record.at).toISOString().slice(11, 23),
        String(record.status).padStart(3),
        `${record.ms}ms`.padStart(8),
        record.retried ? 'retried' : '       ',
        record.label,
      ].join('  '),
    )
  const running = [...new Set(runningLabels.values())].map((label) => `running  ${label}`)
  return [...head, ...lines, ...running].join('\n')
}

/** `mrpr-log-2026-12-11T14-05.txt` */
export const logFileName = (now = new Date()) =>
  `mrpr-log-${now.toISOString().slice(0, 16).replace(':', '-')}.txt`

/** Tests start from nothing. */
export function resetRequestMeter(): void {
  records = []
  inFlight = 0
  started = 0
  done = 0
  running.clear()
  runningLabels.clear()
  notify()
}
