import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'

import type { QueueHost, QueueMr } from '../gitlab/queueFacts'
import { hubRequest } from '../hub/api'
import { useInbox } from '../hub/useInbox'
import { INBOX_KEY } from '../inbox/store'
import { platform } from '../platform/platform'
import { createRuntimeTransport } from '../transport/runtime'
import { reposToList } from './allMrs'
import { useMutedGroups } from './groups'
import { useListFilters } from './listSettings'
import { buildQueue, lookKeyFor, rowKey } from './model'
import { useDone, useLastLook, useSnoozedMrs, useStored } from './state'
import { leftTrainKeys, nextTrainMarks, sameMarks, TRAIN_MARKS_KEY, type TrainMarks } from './trains'

export const QUEUE_QUERY_KEY = ['queue'] as const
const NO_HOSTS: QueueHost[] = []
const NO_MARKS: TrainMarks = {}
/** How fresh the MR list must be for an inbox poll not to read it again. */
export const INBOX_REREAD_MS = 30_000

/** Everything the queue screen shows, refreshed with the inbox and every minute. */
export function useQueue() {
  const queryClient = useQueryClient()
  const inbox = useInbox()
  const [snoozed] = useSnoozedMrs()
  const [done] = useDone()
  const lastLook = useLastLook()
  const [filters] = useListFilters()
  const [muted] = useMutedGroups()
  const facts = useQuery({
    queryKey: QUEUE_QUERY_KEY,
    queryFn: () => hubRequest<QueueHost[]>('listQueue'),
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
  // A poll that changed the inbox likely changed the MRs too. Every poll writes the inbox, so
  // a list read in the last half minute stands: otherwise this and the minute's refetch would
  // read the MRs twice a minute.
  useEffect(
    () =>
      platform().store.subscribe((keys) => {
        if (!keys.includes(INBOX_KEY)) return
        const read = queryClient.getQueryState(QUEUE_QUERY_KEY)?.dataUpdatedAt ?? 0
        if (Date.now() - read >= INBOX_REREAD_MS) {
          void queryClient.invalidateQueries({ queryKey: QUEUE_QUERY_KEY })
        }
      }),
    [queryClient],
  )
  const hosts = facts.data ?? NO_HOSTS

  // Which MRs were seen on a merge train: one that is off it now left it (see trains.ts).
  const [trainMarks] = useStored<TrainMarks>(TRAIN_MARKS_KEY, NO_MARKS)
  useEffect(() => {
    if (!facts.data) return
    const store = platform().store
    // Read the stored marks, not the hook's: before they load it holds none, and would forget them.
    void store.get<TrainMarks>(TRAIN_MARKS_KEY).then((stored) => {
      const before = stored ?? {}
      const next = nextTrainMarks(before, facts.data, new Date())
      if (!sameMarks(before, next)) void store.set({ [TRAIN_MARKS_KEY]: next })
    })
  }, [facts.data])
  const leftTrain = useMemo(() => leftTrainKeys(trainMarks, hosts), [trainMarks, hosts])

  // Commits since your last look, only for MRs whose head moved since.
  const moved = hosts.flatMap((host) =>
    host.mrs.flatMap((mr) => {
      const look = lastLook[lookKeyFor(host.hostId, mr.project, mr.iid)]
      return look && mr.headSha && look.headSha !== mr.headSha
        ? [{ key: rowKey(host.hostId, mr.id), host, mr, since: look.headSha }]
        : []
    }),
  )
  const counted = useQueries({
    queries: moved.map(({ key, host, mr, since }) => ({
      queryKey: ['commits-since', key, since, mr.headSha],
      queryFn: () =>
        createRuntimeTransport({ hostId: host.hostId, project: mr.project, iid: mr.iid })
          .commitsSince!(since),
      staleTime: Infinity,
      // A failed count just leaves the badge off.
      retry: false,
    })),
  })
  const commitsSince: Record<string, number> = {}
  moved.forEach((entry, index) => {
    const count = counted[index]?.data
    if (count != null) commitsSince[entry.key] = count
  })
  const commitsKey = JSON.stringify(commitsSince)

  const build = (from: QueueHost[]) =>
    buildQueue({
      hosts: from,
      items: inbox.data?.items ?? [],
      closed: inbox.data?.closed ?? [],
      snoozed,
      done,
      commitsSince: JSON.parse(commitsKey) as Record<string, number>,
      leftTrain,
      now: new Date(),
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const base = useMemo(() => build(hosts), [hosts, inbox.data, snoozed, done, commitsKey, leftTrain])

  // All MRs: every open MR of the repositories already listed, fetched only while it is on.
  const repos = useMemo(
    () => (filters.allMrs ? reposToList(base, muted) : {}),
    [filters.allMrs, base, muted],
  )
  // The set, not its order: repositories trade places as their MRs update.
  const repoKey = JSON.stringify(
    Object.entries(repos)
      .map(([hostId, list]) => [hostId, [...list].sort()] as const)
      .sort(([a], [b]) => a.localeCompare(b)),
  )
  const extra = useQuery({
    queryKey: [...QUEUE_QUERY_KEY, 'repos', repoKey],
    queryFn: () => hubRequest<Record<string, QueueMr[]>>('listRepoMrs', { repos }),
    enabled: filters.allMrs && repoKey !== '[]',
    // A changed set keeps showing the last answer until the new one arrives.
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
  const rows = useMemo(() => {
    if (!filters.allMrs || !extra.data) return base
    const more = extra.data
    // An MR already yours or a review keeps its own role: only new ids are added.
    return build(
      hosts.map((host) => {
        const known = new Set(host.mrs.map((mr) => mr.id))
        return { ...host, mrs: [...host.mrs, ...(more[host.hostId] ?? []).filter((mr) => !known.has(mr.id))] }
      }),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.allMrs, extra.data, base, hosts])
  return {
    rows,
    hosts,
    inbox: inbox.data,
    isLoading: facts.isLoading,
    error: facts.error,
    /** When the MRs were last read (ms), 0 before the first answer. */
    updatedAt: facts.dataUpdatedAt,
    refreshing: facts.isFetching || extra.isFetching,
    /** Poll GitLab and read the MRs again, now. */
    refresh() {
      void hubRequest('pollNow', { maxAgeMs: 0 }).catch(() => undefined)
      void queryClient.invalidateQueries({ queryKey: QUEUE_QUERY_KEY })
    },
  }
}
