import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { createRuntimeTransport } from '../../transport/runtime'
import type { ReviewTarget } from '../../transport/types'
import { isRunning, mergeLine, progressOf } from './pipelineProgress'
import { When } from './When'

/** While a pipeline runs, its facts are read again this often; the bar moves every second between. */
const REFRESH_MS = 20_000

const STATUS_WORDS: Record<string, string> = {
  CREATED: 'created',
  WAITING_FOR_RESOURCE: 'waiting',
  PREPARING: 'preparing',
  PENDING: 'pending',
  RUNNING: 'running',
  SCHEDULED: 'scheduled',
  WAITING_FOR_CALLBACK: 'waiting',
  SUCCESS: 'passed',
  FAILED: 'failed',
  CANCELED: 'canceled',
  SKIPPED: 'skipped',
  MANUAL: 'manual',
}

/** The clock, ticking each second only while something on screen moves with it. */
function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!ticking) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [ticking])
  return now
}

/** Beside the header's buttons: the head pipeline's progress, and how the MR merges. */
export function PipelineBox({ target, webUrl }: { target: ReviewTarget; webUrl: string | null }) {
  const transport = useMemo(() => createRuntimeTransport(target), [target])
  const key = `${target.hostId}/${target.project}/${target.iid}`
  const query = useQuery({
    queryKey: ['pipeline', key],
    queryFn: () => transport.getPipeline!(),
    staleTime: 10_000,
    refetchInterval: (q) => (isRunning(q.state.data?.pipeline) ? REFRESH_MS : false),
  })
  const data = query.data
  const running = isRunning(data?.pipeline)
  const now = useNow(running)
  if (!data) return null
  const merge = mergeLine(data)
  const pipeline = data.pipeline
  if (!pipeline && !merge) return null
  const progress = pipeline ? progressOf(pipeline, data.typical, now) : null
  const status = pipeline ? (STATUS_WORDS[pipeline.status] ?? pipeline.status.toLowerCase()) : ''
  const projectUrl = webUrl?.replace(/\/-\/merge_requests\/\d+$/, '') ?? null
  return (
    <section className="mr-pipe" aria-label="Pipeline and merge">
      {pipeline && progress ? (
        <>
          <p className="mr-pipe-head">
            {pipeline.path ? (
              <a href={`https://${target.hostId}${pipeline.path}`} target="_blank" rel="noreferrer">
                Pipeline
              </a>
            ) : (
              'Pipeline'
            )}{' '}
            · <span className={`mr-pipe-status is-${pipeline.status.toLowerCase()}`}>{status}</span>
            {progress.jobs ? <span className="mr-pipe-jobs">{progress.jobs}</span> : null}
          </p>
          <div
            className={`mr-pipe-bar is-${pipeline.status.toLowerCase()}${progress.over ? ' is-over' : ''}${
              progress.fraction === null ? ' is-unknown' : ''
            }`}
            role="progressbar"
            aria-label="Pipeline progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress.fraction === null ? undefined : Math.round(progress.fraction * 100)}
            aria-valuetext={progress.label || status}
          >
            <span style={{ width: `${Math.round((progress.fraction ?? 0) * 100)}%` }} />
          </div>
          {progress.label ? <p className="mr-pipe-time">{progress.label}</p> : null}
        </>
      ) : null}
      {merge ? (
        <p className="mr-pipe-merge">
          {merge}
          {data.state === 'merged' && data.mergedAt ? (
            <>
              {' · '}
              <When iso={data.mergedAt} />
            </>
          ) : null}
          {data.state === 'merged' && data.mergeCommitSha ? (
            <>
              {' · '}
              {projectUrl ? (
                <a href={`${projectUrl}/-/commit/${data.mergeCommitSha}`} target="_blank" rel="noreferrer">
                  <code>{data.mergeCommitSha.slice(0, 8)}</code>
                </a>
              ) : (
                <code>{data.mergeCommitSha.slice(0, 8)}</code>
              )}
            </>
          ) : null}
        </p>
      ) : null}
    </section>
  )
}
