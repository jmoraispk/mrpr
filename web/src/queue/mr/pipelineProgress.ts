import { PIPELINE_RUNNING, type MrPipeline, type PipelineRun } from '../../gitlab/mrPipeline'

/** 45s, 8m, 1h 5m: how long, the way a person says it. */
export function span(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s}s`
  const minutes = Math.round(s / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours}h ${rest}m` : `${hours}h`
}

export interface Progress {
  /** How full the bar is, 0 to 1; null when nothing says (no estimate and no job counts). */
  fraction: number | null
  /** The time beside the bar: 8m of ~14m, 18m · longer than usual, took 13m. */
  label: string
  /** 18 of 30 jobs, when GitLab counts them. */
  jobs: string | null
  /** Running past the usual time by more than a tenth. */
  over: boolean
  running: boolean
}

/** Past the usual time by this share: "longer than usual". */
const OVER = 1.1

export function isRunning(pipeline: PipelineRun | null | undefined): boolean {
  return Boolean(pipeline && PIPELINE_RUNNING.has(pipeline.status))
}

/**
 * The bar for a pipeline at a moment. Running, it fills by time against the
 * usual time when there is one, else by finished jobs. Before it starts it is
 * empty and says how long it has waited; finished, it is full and says how long
 * it took.
 */
export function progressOf(pipeline: PipelineRun, typical: number | null, now: number): Progress {
  const jobs = pipeline.jobs && pipeline.jobs.total > 0 ? `${pipeline.jobs.done} of ${pipeline.jobs.total} jobs` : null
  const byJobs = pipeline.jobs && pipeline.jobs.total > 0 ? pipeline.jobs.done / pipeline.jobs.total : null
  if (!isRunning(pipeline)) {
    const took = pipeline.duration
    return {
      fraction: 1,
      label: took ? `took ${span(took)}${typical ? ` · usually ~${span(typical)}` : ''}` : '',
      jobs,
      over: false,
      running: false,
    }
  }
  if (!pipeline.startedAt) {
    const waited = (now - Date.parse(pipeline.createdAt)) / 1000
    return { fraction: 0, label: `waiting ${span(waited)}`, jobs, over: false, running: true }
  }
  const elapsed = (now - Date.parse(pipeline.startedAt)) / 1000
  if (typical) {
    const over = elapsed > typical * OVER
    return {
      fraction: Math.min(1, elapsed / typical),
      label: over ? `${span(elapsed)} · longer than usual` : `${span(elapsed)} of ~${span(typical)}`,
      jobs,
      over,
      running: true,
    }
  }
  return { fraction: byJobs, label: span(elapsed), jobs, over: false, running: true }
}

const ORDINALS = ['1st', '2nd', '3rd']
const ordinal = (n: number) => ORDINALS[n - 1] ?? `${n}th`

/** The line on how the MR merges, or null when it merges by hand and is not merged. */
export function mergeLine(data: MrPipeline): string | null {
  if (data.state === 'merged') return data.mergeUser ? `Merged by ${data.mergeUser.name}` : 'Merged'
  if (data.state !== 'opened' || !data.autoMerge) return null
  const by = data.mergeUser ? ` · set by ${data.mergeUser.name}` : ''
  if (data.autoMerge === 'train') {
    return `${data.trainIndex === null ? 'On the merge train' : `${ordinal(data.trainIndex + 1)} on the merge train`}${by}`
  }
  if (data.autoMerge === 'train-when-ready') return `Joins the merge train when the pipeline passes${by}`
  return `Merges when the pipeline passes${by}`
}
