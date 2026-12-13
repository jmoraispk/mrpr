import type { QueueHost } from '../gitlab/queueFacts'
import { rowKey } from './model'

/**
 * GitLab says an MR is on the merge train, but not that it left one: a train whose
 * pipeline fails drops the MR, which then looks like any open MR. So the queue
 * remembers which MRs it saw on a train (row key → when last seen there), and an open
 * MR it remembers that is no longer on one has left the train.
 */
export type TrainMarks = Record<string, string>

export const TRAIN_MARKS_KEY = 'trainMarks'
/** A drop nobody acted on stops being news after this long. */
const FORGET_MS = 14 * 24 * 3_600_000

const onTrain = (autoMerge: string | null | undefined) =>
  autoMerge === 'train' || autoMerge === 'train-when-ready'

/** The marks after this read of the lists: trains seen now added, merged MRs and old drops let go. */
export function nextTrainMarks(marks: TrainMarks, hosts: QueueHost[], now: Date): TrainMarks {
  const next: TrainMarks = {}
  for (const [key, at] of Object.entries(marks)) {
    if (now.getTime() - Date.parse(at) < FORGET_MS) next[key] = at
  }
  for (const host of hosts) {
    for (const mr of host.mrs) {
      const key = rowKey(host.hostId, mr.id)
      if (mr.state === 'merged') delete next[key]
      else if (onTrain(mr.autoMerge)) next[key] = now.toISOString()
    }
  }
  return next
}

/** Open MRs that were on a train and are not now. */
export function leftTrainKeys(marks: TrainMarks, hosts: QueueHost[]): Set<string> {
  const left = new Set<string>()
  for (const host of hosts) {
    for (const mr of host.mrs) {
      const key = rowKey(host.hostId, mr.id)
      if (mr.state === 'opened' && key in marks && !onTrain(mr.autoMerge)) left.add(key)
    }
  }
  return left
}

/** Two marks say the same thing when they hold the same MRs; times alone moving is no news. */
export function sameMarks(a: TrainMarks, b: TrainMarks): boolean {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => key in b)
}
