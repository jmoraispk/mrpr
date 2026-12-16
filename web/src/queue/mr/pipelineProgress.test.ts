import { expect, test } from 'vitest'

import type { MrPipeline, PipelineRun } from '../../gitlab/mrPipeline'
import { mergeLine, progressOf, span } from './pipelineProgress'

const START = Date.parse('2026-12-15T10:00:00Z')
const at = (seconds: number) => START + seconds * 1000

function run(over: Partial<PipelineRun> = {}): PipelineRun {
  return {
    iid: '30',
    status: 'RUNNING',
    createdAt: '2026-12-15T09:59:00Z',
    startedAt: '2026-12-15T10:00:00Z',
    finishedAt: null,
    duration: null,
    path: '/g/p/-/pipelines/30',
    jobs: { done: 18, total: 30 },
    ...over,
  }
}

function data(over: Partial<MrPipeline> = {}): MrPipeline {
  return {
    state: 'opened',
    mergedAt: null,
    mergeCommitSha: null,
    mergeUser: { name: 'Ana', username: 'ana' },
    autoMerge: null,
    trainIndex: null,
    pipeline: run(),
    typical: 840,
    ...over,
  }
}

test('span says how long the way a person does', () => {
  expect(span(45)).toBe('45s')
  expect(span(8 * 60 + 10)).toBe('8m')
  expect(span(65 * 60)).toBe('1h 5m')
  expect(span(120 * 60)).toBe('2h')
})

test('running with a usual time: the bar fills by time, and says so', () => {
  expect(progressOf(run(), 840, at(420))).toEqual({
    fraction: 0.5,
    label: '7m of ~14m',
    jobs: '18 of 30 jobs',
    over: false,
    running: true,
  })
})

test('running past the usual time: the bar stays full and says longer than usual', () => {
  const progress = progressOf(run(), 600, at(900))
  expect(progress.fraction).toBe(1)
  expect(progress.over).toBe(true)
  expect(progress.label).toBe('15m · longer than usual')
})

test('running with no usual time: the bar fills by finished jobs, or makes no claim', () => {
  expect(progressOf(run(), null, at(300))).toMatchObject({ fraction: 0.6, label: '5m' })
  expect(progressOf(run({ jobs: null }), null, at(300))).toMatchObject({ fraction: null, label: '5m' })
})

test('not started yet: empty, and how long it has waited', () => {
  expect(progressOf(run({ status: 'PENDING', startedAt: null }), 840, at(120))).toMatchObject({
    fraction: 0,
    label: 'waiting 3m',
    running: true,
  })
})

test('finished: full, how long it took, and the usual time beside', () => {
  expect(progressOf(run({ status: 'SUCCESS', duration: 780 }), 840, at(2000))).toMatchObject({
    fraction: 1,
    label: 'took 13m · usually ~14m',
    running: false,
  })
})

test('the merge line: merged, on the train, or merging once the pipeline passes', () => {
  expect(mergeLine(data({ state: 'merged' }))).toBe('Merged by Ana')
  expect(mergeLine(data({ autoMerge: 'train', trainIndex: 2 }))).toBe('3rd on the merge train · set by Ana')
  expect(mergeLine(data({ autoMerge: 'train', trainIndex: null }))).toBe('On the merge train · set by Ana')
  expect(mergeLine(data({ autoMerge: 'train-when-ready' }))).toBe(
    'Joins the merge train when the pipeline passes · set by Ana',
  )
  expect(mergeLine(data({ autoMerge: 'when-ready', mergeUser: null }))).toBe('Merges when the pipeline passes')
  expect(mergeLine(data())).toBeNull()
  expect(mergeLine(data({ state: 'closed', autoMerge: 'when-ready' }))).toBeNull()
})
