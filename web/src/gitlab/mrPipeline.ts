import type { GitLabClient } from './client'
import { GitLabError } from './errors'
import type { AutoMerge } from './queueFacts'

/** The MR's head pipeline as it runs: enough for a progress bar. */
export interface PipelineRun {
  iid: string | null
  status: string
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  /** Seconds it ran, once GitLab knows. */
  duration: number | null
  path: string | null
  /** Jobs finished (passed, failed, canceled or skipped) of all, retries left out; null when GitLab cannot count them. */
  jobs: { done: number; total: number } | null
}

/** How the MR's pipeline is doing and how the MR merges, read apart from the page so it can refresh alone. */
export interface MrPipeline {
  state: string
  mergedAt: string | null
  mergeCommitSha: string | null
  /** Who merged it, or who set it to merge by itself. */
  mergeUser: { name: string; username: string } | null
  autoMerge: AutoMerge | null
  /** Zero-based place on the merge train, when GitLab says. */
  trainIndex: number | null
  pipeline: PipelineRun | null
  /** The median seconds a pipeline here takes, from earlier passing ones; null with too few. */
  typical: number | null
}

/** Statuses of a pipeline that has not finished. */
export const PIPELINE_RUNNING = new Set([
  'CREATED',
  'WAITING_FOR_RESOURCE',
  'PREPARING',
  'PENDING',
  'RUNNING',
  'SCHEDULED',
  'WAITING_FOR_CALLBACK',
])

const JOB_COUNTS = `total: jobs(retried: false) { count }
      done: jobs(retried: false, statuses: [SUCCESS, FAILED, CANCELED, SKIPPED]) { count }`

const query = (jobCounts: boolean) => `query MrPipeline($project: ID!, $iid: String!) {
  project(fullPath: $project) {
    recent: pipelines(status: SUCCESS, first: 20) { nodes { duration } }
    mergeRequest(iid: $iid) {
      state mergedAt mergeCommitSha mergeUser { name username } autoMergeEnabled autoMergeStrategy
      headPipeline { iid status createdAt startedAt finishedAt duration path ${jobCounts ? JOB_COUNTS : ''} }
      pipelines(first: 20) { nodes { iid status duration } }
    }
  }
}`

const TRAIN = `query MrTrain($project: ID!, $iid: String!) {
  project(fullPath: $project) { mergeRequest(iid: $iid) { mergeTrainIndex } }
}`

interface RawPipeline {
  iid: string | null
  status: string
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  duration: number | null
  path: string | null
  total?: { count: number } | null
  done?: { count: number } | null
}

interface RawMr {
  state: string
  mergedAt: string | null
  mergeCommitSha: string | null
  mergeUser: { name: string; username: string } | null
  autoMergeEnabled: boolean | null
  autoMergeStrategy: string | null
  headPipeline: RawPipeline | null
  pipelines: { nodes: { iid: string | null; status: string; duration: number | null }[] } | null
}

interface Raw {
  project: {
    recent: { nodes: { duration: number | null }[] } | null
    mergeRequest: RawMr | null
  } | null
}

/** Hosts whose GitLab cannot count a pipeline's jobs by status: asked without the counts from then on. */
const noJobCounts = new Set<string>()

/** Tests start from a GitLab that has every field. */
export function resetPipelineSupport(): void {
  noJobCounts.clear()
}

export function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function autoMergeOf(raw: RawMr): AutoMerge | null {
  if (!raw.autoMergeEnabled || !raw.autoMergeStrategy) return null
  const strategy = raw.autoMergeStrategy
  if (strategy === 'merge_train') return 'train'
  if (strategy.startsWith('add_to_merge_train')) return 'train-when-ready'
  return 'when-ready'
}

/**
 * The typical time: this MR's own earlier passing pipelines when it has a few,
 * else the project's latest passing ones. The running one is left out.
 */
function typicalOf(raw: Raw, head: RawPipeline | null): number | null {
  const passed = (nodes: { iid?: string | null; status?: string; duration: number | null }[]) =>
    nodes
      .filter((node) => (node.status ?? 'SUCCESS') === 'SUCCESS' && (!head?.iid || node.iid !== head.iid))
      .map((node) => node.duration)
      .filter((duration): duration is number => typeof duration === 'number' && duration > 0)
  const own = passed(raw.project?.mergeRequest?.pipelines?.nodes ?? [])
  if (own.length >= 2) return median(own)
  return median(passed(raw.project?.recent?.nodes ?? []))
}

export async function fetchMrPipeline(
  client: GitLabClient,
  project: string,
  iid: number,
  signal?: AbortSignal,
): Promise<MrPipeline> {
  const variables = { project, iid: String(iid) }
  const counts = !noJobCounts.has(client.apiRoot)
  let data: Raw
  try {
    data = await client.graphql<Raw>(query(counts), variables, signal)
  } catch (error) {
    // A GitLab that cannot count jobs still has the rest: the bar runs on time alone.
    if (!counts || !(error instanceof GitLabError) || error.code !== 'gitlab_graphql_error') throw error
    noJobCounts.add(client.apiRoot)
    data = await client.graphql<Raw>(query(false), variables, signal)
  }
  const raw = data.project?.mergeRequest
  if (!raw) throw new GitLabError(404, 'This merge request is gone or you no longer have access', 'not_found')
  const autoMerge = autoMergeOf(raw)
  let trainIndex: number | null = null
  if (autoMerge === 'train' && raw.state === 'opened') {
    // Older and newer GitLabs differ here; without it the box just says it is on the train.
    trainIndex = await client
      .graphql<{ project: { mergeRequest: { mergeTrainIndex: number | null } | null } | null }>(TRAIN, variables, signal)
      .then((train) => train.project?.mergeRequest?.mergeTrainIndex ?? null)
      .catch((error: unknown) => {
        if (signal?.aborted) throw error
        return null
      })
  }
  const head = raw.headPipeline
  return {
    state: raw.state,
    mergedAt: raw.mergedAt ?? null,
    mergeCommitSha: raw.mergeCommitSha ?? null,
    mergeUser: raw.mergeUser ?? null,
    autoMerge,
    trainIndex,
    pipeline: head
      ? {
          iid: head.iid ?? null,
          status: head.status,
          createdAt: head.createdAt,
          startedAt: head.startedAt ?? null,
          finishedAt: head.finishedAt ?? null,
          duration: head.duration ?? null,
          path: head.path ?? null,
          jobs: head.total && head.done ? { done: head.done.count, total: head.total.count } : null,
        }
      : null,
    typical: typicalOf(data, head),
  }
}
