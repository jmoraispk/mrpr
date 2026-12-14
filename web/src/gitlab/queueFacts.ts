import type { GitLabClient } from './client'
import { GitLabError } from './errors'

export type ReviewState =
  | 'UNREVIEWED'
  | 'REVIEWED'
  | 'REQUESTED_CHANGES'
  | 'APPROVED'
  | 'UNAPPROVED'
  | 'REVIEW_STARTED'

/**
 * How the MR is set to merge by itself: on the merge train, joining the train once its
 * pipeline passes, or merging once it passes. Null when nobody set it, or the host does
 * not say.
 */
export type AutoMerge = 'train' | 'train-when-ready' | 'when-ready'
/** Why an MR is in your list: you wrote it, review it, or it is assigned to you. */
export type Role = 'author' | 'reviewer' | 'assignee'

/** One MR you authored or were asked to review (open, or merged lately), with what the queue ranks it by. */
export interface QueueMr {
  id: number
  iid: number
  project: string
  title: string
  webUrl: string
  createdAt: string
  updatedAt: string
  state: 'opened' | 'merged'
  /** When it merged; null while open. */
  mergedAt: string | null
  roles: Role[]
  draft: boolean
  approved: boolean
  approvalsLeft: number
  author: { username: string; name: string; avatarUrl: string | null; bot: boolean }
  reviewers: { username: string; name: string; state: ReviewState }[]
  additions: number
  deletions: number
  files: number
  pipeline: string | null
  /** Absent in lists read before it was asked for. */
  autoMerge?: AutoMerge | null
  labels: string[]
  headSha: string | null
  /** Behind its target on a project that needs rebasing (your own MRs show it). */
  needsRebase: boolean
  /** The branch it merges from, and the one it merges into: an MR targeting another's source is stacked on it. */
  sourceBranch: string
  targetBranch: string
}

/** One signed-in host's queue MRs, or why they could not be fetched. */
export interface QueueHost {
  hostId: string
  host: string
  username: string
  mrs: QueueMr[]
  error: string | null
}

const PLAIN_FIELDS = `id iid title webUrl createdAt updatedAt state mergedAt project { fullPath } draft approved approvalsLeft
  author { username name avatarUrl bot }
  reviewers { nodes { username name mergeRequestInteraction { reviewState } } }
  diffStatsSummary { additions deletions fileCount } headPipeline { status }
  labels { nodes { title } } diffHeadSha shouldBeRebased sourceBranch targetBranch`
/** Two plain fields; a GitLab too old to have them answers without (see withAutoMerge). */
const AUTO_MERGE_FIELDS = 'autoMergeEnabled autoMergeStrategy'

/** Hosts whose GitLab has no auto-merge fields: asked without them from then on. */
const noAutoMerge = new Set<string>()

/** Tests start from a GitLab that has every field. */
export function resetAutoMergeSupport(): void {
  noAutoMerge.clear()
}

/**
 * Runs a facts query with the auto-merge fields, or without them on a GitLab that
 * does not know them: the list must not go dark for a field it can live without.
 */
async function withAutoMerge<T>(client: GitLabClient, run: (fields: string) => Promise<T>): Promise<T> {
  if (noAutoMerge.has(client.apiRoot)) return run(PLAIN_FIELDS)
  try {
    return await run(`${PLAIN_FIELDS} ${AUTO_MERGE_FIELDS}`)
  } catch (error) {
    if (!(error instanceof GitLabError) || !/autoMerge/.test(error.message)) throw error
    noAutoMerge.add(client.apiRoot)
    return run(PLAIN_FIELDS)
  }
}

/**
 * Measured against GitLab's complexity budget: 200 for both lists (with shouldBeRebased; the two branch
 * names and the two auto-merge fields are plain values and add a few), under the
 * default limit of 250. Kept apart from the per-poll query for that reason.
 */
const factsQuery = (fields: string) => `query Facts {
  currentUser {
    authored: authoredMergeRequests(state: opened, first: 100, sort: UPDATED_DESC) { nodes { ${fields} } }
    reviewing: reviewRequestedMergeRequests(state: opened, first: 100, sort: UPDATED_DESC) { nodes { ${fields} } }
  }
}`

/**
 * MRs assigned to you. A list of its own: a third list of 100 in Facts would go past GitLab's
 * complexity budget of 250.
 */
const assignedQuery = (fields: string) => `query AssignedFacts {
  currentUser {
    assigned: assignedMergeRequests(state: opened, first: 100, sort: UPDATED_DESC) { nodes { ${fields} } }
  }
}`

interface RawMr {
  id: string
  iid: string
  title: string
  webUrl: string
  createdAt: string
  updatedAt: string
  state: string
  mergedAt: string | null
  project: { fullPath: string }
  draft: boolean
  approved: boolean
  approvalsLeft: number | null
  author: { username: string; name: string; avatarUrl: string | null; bot: boolean | null } | null
  reviewers: {
    nodes: {
      username: string
      name: string
      mergeRequestInteraction: { reviewState: ReviewState } | null
    }[]
  }
  diffStatsSummary: { additions: number; deletions: number; fileCount: number } | null
  headPipeline: { status: string } | null
  autoMergeEnabled?: boolean | null
  autoMergeStrategy?: string | null
  labels: { nodes: { title: string }[] }
  diffHeadSha: string | null
  shouldBeRebased: boolean | null
  sourceBranch: string
  targetBranch: string
}

const numericId = (gid: string) => Number(gid.slice(gid.lastIndexOf('/') + 1))

/** GitLab's strategy names, old and new, read as what the MR waits for. */
function autoMergeOf(raw: RawMr): AutoMerge | null {
  if (!raw.autoMergeEnabled || !raw.autoMergeStrategy) return null
  const strategy = raw.autoMergeStrategy
  if (strategy === 'merge_train') return 'train'
  if (strategy.startsWith('add_to_merge_train')) return 'train-when-ready'
  if (strategy.startsWith('merge_when')) return 'when-ready'
  return null
}

function toQueueMr(raw: RawMr): QueueMr {
  const reviewers = new Map<string, QueueMr['reviewers'][number]>()
  for (const node of raw.reviewers.nodes) {
    // A later entry for the same person replaces an earlier one.
    reviewers.set(node.username, {
      username: node.username,
      name: node.name,
      state: node.mergeRequestInteraction?.reviewState ?? 'UNREVIEWED',
    })
  }
  return {
    id: numericId(raw.id),
    iid: Number(raw.iid),
    project: raw.project.fullPath,
    title: raw.title,
    webUrl: raw.webUrl,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    state: raw.state === 'merged' ? 'merged' : 'opened',
    mergedAt: raw.mergedAt ?? null,
    roles: [],
    draft: raw.draft,
    approved: raw.approved,
    approvalsLeft: raw.approvalsLeft ?? 0,
    author: {
      username: raw.author?.username ?? '',
      name: raw.author?.name ?? '',
      avatarUrl: raw.author?.avatarUrl ?? null,
      bot: Boolean(raw.author?.bot),
    },
    reviewers: [...reviewers.values()],
    additions: raw.diffStatsSummary?.additions ?? 0,
    deletions: raw.diffStatsSummary?.deletions ?? 0,
    files: raw.diffStatsSummary?.fileCount ?? 0,
    pipeline: raw.headPipeline?.status ?? null,
    autoMerge: autoMergeOf(raw),
    labels: raw.labels.nodes.map((label) => label.title),
    headSha: raw.diffHeadSha,
    needsRebase: Boolean(raw.shouldBeRebased),
    sourceBranch: raw.sourceBranch,
    targetBranch: raw.targetBranch,
  }
}

export async function fetchQueueMrs(
  client: GitLabClient,
  signal?: AbortSignal,
): Promise<QueueMr[]> {
  const [data, assigned] = await Promise.all([
    withAutoMerge(client, (fields) =>
      client.graphql<{
        currentUser: { authored: { nodes: RawMr[] }; reviewing: { nodes: RawMr[] } }
      }>(factsQuery(fields), {}, signal),
    ),
    // Assigned MRs add facts to rows the inbox lists anyway: without them the list still stands.
    withAutoMerge(client, (fields) =>
      client.graphql<{ currentUser: { assigned: { nodes: RawMr[] } } }>(assignedQuery(fields), {}, signal),
    )
      .then((result) => result.currentUser.assigned.nodes)
      .catch((error: unknown) => {
        if (signal?.aborted) throw error
        return [] as RawMr[]
      }),
  ])
  return withRoles([
    [data.currentUser.authored.nodes, 'author'],
    [data.currentUser.reviewing.nodes, 'reviewer'],
    [assigned, 'assignee'],
  ])
}

/** One MR per id, with the roles of the lists it came in. */
function withRoles(lists: [RawMr[], Role][]): QueueMr[] {
  const byId = new Map<number, QueueMr>()
  for (const [nodes, role] of lists) {
    for (const raw of nodes) {
      const mr = byId.get(numericId(raw.id)) ?? toQueueMr(raw)
      if (!mr.roles.includes(role)) mr.roles.push(role)
      byId.set(mr.id, mr)
    }
  }
  return [...byId.values()]
}

/** How far back merged MRs stay in the queue (until you tick them). */
export const MERGED_DAYS = 14

// Merged MRs have nothing left to merge: the plain fields do.
const MERGED_QUERY = `query MergedFacts($since: Time) {
  currentUser {
    authored: authoredMergeRequests(state: merged, mergedAfter: $since, first: 50, sort: UPDATED_DESC) { nodes { ${PLAIN_FIELDS} } }
    reviewing: reviewRequestedMergeRequests(state: merged, mergedAfter: $since, first: 50, sort: UPDATED_DESC) { nodes { ${PLAIN_FIELDS} } }
  }
}`

/** MRs you authored or reviewed that merged since `since`: they stay listed until you tick them. */
export async function fetchMergedMrs(
  client: GitLabClient,
  since: Date,
  signal?: AbortSignal,
): Promise<QueueMr[]> {
  const data = await client.graphql<{
    currentUser: { authored: { nodes: RawMr[] }; reviewing: { nodes: RawMr[] } }
  }>(MERGED_QUERY, { since: since.toISOString() }, signal)
  return withRoles([
    [data.currentUser.authored.nodes, 'author'],
    [data.currentUser.reviewing.nodes, 'reviewer'],
  ])
}

const REPO_BATCH = 2
/** Requests in flight at once. */
const REPO_PARALLEL = 3

/**
 * Every open MR (up to 50 each, newest first) of these repositories, for All
 * MRs. Two repositories per request keeps each under GitLab's complexity
 * limit; the paths go as variables. Roles are empty: nobody asked you. A
 * request that fails (a repository gone or forbidden) costs only its own MRs.
 */
export async function fetchRepoMrs(
  client: GitLabClient,
  projects: string[],
  signal?: AbortSignal,
): Promise<QueueMr[]> {
  const batches: string[][] = []
  for (let start = 0; start < projects.length; start += REPO_BATCH) {
    batches.push(projects.slice(start, start + REPO_BATCH))
  }
  const results: QueueMr[][] = []
  for (let start = 0; start < batches.length; start += REPO_PARALLEL) {
    const wave = batches.slice(start, start + REPO_PARALLEL)
    results.push(
      ...(await Promise.all(
        wave.map((chunk, index) =>
          fetchRepoBatch(client, chunk, (start + index) * REPO_BATCH, signal).catch((error: unknown) => {
            if (signal?.aborted) throw error
            return []
          }),
        ),
      )),
    )
  }
  return results.flat()
}

async function fetchRepoBatch(
  client: GitLabClient,
  chunk: string[],
  first: number,
  signal?: AbortSignal,
): Promise<QueueMr[]> {
  const variables = Object.fromEntries(chunk.map((path, index) => [`p${first + index}`, path]))
  const names = Object.keys(variables)
  const query = (fields: string) => `query RepoMrs(${names.map((name) => `$${name}: ID!`).join(', ')}) {
${names
  .map(
    (name) =>
      `  ${name}: project(fullPath: $${name}) { mergeRequests(state: opened, first: 50, sort: UPDATED_DESC) { nodes { ${fields} } } }`,
  )
  .join('\n')}
}`
  const data = await withAutoMerge(client, (fields) =>
    client.graphql<Record<string, { mergeRequests: { nodes: RawMr[] } } | null>>(
      query(fields),
      variables,
      signal,
    ),
  )
  return names.flatMap((name) => (data[name]?.mergeRequests.nodes ?? []).map(toQueueMr))
}
