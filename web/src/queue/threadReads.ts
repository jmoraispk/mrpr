import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { OverviewDiscussion } from '../gitlab/mrOverview'
import { platform } from '../platform/platform'

const KEY = 'threadReads'
/** Look key → thread id → the newest note you had seen when you opened it. */
type Reads = Record<string, Record<string, string>>

function asReads(stored: unknown): Reads {
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {}
  const out: Reads = {}
  for (const [look, threads] of Object.entries(stored)) {
    if (typeof threads !== 'object' || threads === null || Array.isArray(threads)) continue
    out[look] = Object.fromEntries(
      Object.entries(threads).filter(([, at]) => typeof at === 'string'),
    ) as Record<string, string>
  }
  return out
}

/** The newest note someone else wrote in a thread, or null when every word is yours. */
export function lastFromOthers(discussion: OverviewDiscussion, me: string): string | null {
  let last: string | null = null
  for (const note of discussion.notes) {
    if (note.system || !note.author || note.author.username === me) continue
    if (!last || Date.parse(note.createdAt) > Date.parse(last)) last = note.createdAt
  }
  return last
}

/**
 * Whether a thread is unread: someone else wrote in it after both your last
 * look at the MR and your last click in the thread. Before any look at the
 * MR, only threads that involve you and wait on you count.
 */
export function isUnread(
  discussion: OverviewDiscussion,
  me: string,
  since: string | null,
  readAt: string | undefined,
  waitingOnYou: boolean,
): boolean {
  if (discussion.resolvable && discussion.resolved) return false
  const last = lastFromOthers(discussion, me)
  if (!last) return false
  if (readAt && Date.parse(last) <= Date.parse(readAt)) return false
  if (since === null) return waitingOnYou
  return Date.parse(last) > Date.parse(since)
}

/**
 * Unread threads go first. Which ones is decided as the MR opens and kept for
 * the visit: a thread you click is marked read at once, but stays where it
 * is until you come back, so nothing moves under the pointer.
 */
export function useThreadReads(lookKey: string) {
  const [reads, setReads] = useState<Reads | null>(null)
  useEffect(() => {
    let live = true
    const read = () =>
      void platform()
        .store.get<unknown>(KEY)
        .then((stored) => {
          if (live) setReads(asReads(stored))
        })
    read()
    const stop = platform().store.subscribe((keys) => {
      if (keys.includes(KEY)) read()
    })
    return () => {
      live = false
      stop()
    }
  }, [])
  const latest = useRef(reads)
  latest.current = reads
  const markRead = useCallback(
    (discussionId: string, at: string) => {
      const all = latest.current ?? {}
      const mine = all[lookKey] ?? {}
      if (mine[discussionId] && Date.parse(mine[discussionId]) >= Date.parse(at)) return
      const next = { ...all, [lookKey]: { ...mine, [discussionId]: at } }
      setReads(next)
      void platform().store.set({ [KEY]: next })
    },
    [lookKey],
  )
  const forMr = useMemo(() => reads?.[lookKey] ?? {}, [reads, lookKey])
  return { loaded: reads !== null, reads: forMr, markRead }
}
