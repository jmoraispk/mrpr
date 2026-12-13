import { expect, test } from 'vitest'

import type { QueueHost, QueueMr } from '../gitlab/queueFacts'
import { rowKey } from './model'
import { progressOf } from './tags'
import { leftTrainKeys, nextTrainMarks, sameMarks } from './trains'

const H = 'h'
const NOW = new Date('2026-12-01T12:00:00.000Z')
const mr = (id: number, over: Partial<QueueMr> = {}) => ({ id, state: 'opened', autoMerge: null, ...over }) as QueueMr
const hosts = (...mrs: QueueMr[]): QueueHost[] => [{ hostId: H, host: H, username: 'me', mrs, error: null }]

test('an MR seen on the train and then off it has left the train', () => {
  const marks = nextTrainMarks({}, hosts(mr(1, { autoMerge: 'train' }), mr(2)), NOW)
  expect(Object.keys(marks)).toEqual([rowKey(H, 1)])
  // Still on it: nothing left.
  expect(leftTrainKeys(marks, hosts(mr(1, { autoMerge: 'train' })))).toEqual(new Set())
  // Dropped: open and off the train.
  expect(leftTrainKeys(marks, hosts(mr(1)))).toEqual(new Set([rowKey(H, 1)]))
})

test('merging lets the mark go; a drop is forgotten after two weeks', () => {
  const marks = { [rowKey(H, 1)]: NOW.toISOString(), [rowKey(H, 2)]: '2026-11-01T00:00:00.000Z' }
  const next = nextTrainMarks(marks, hosts(mr(1, { state: 'merged' })), NOW)
  expect(next).toEqual({})
})

test('back on the train, it is on the train again', () => {
  const marks = nextTrainMarks({}, hosts(mr(1, { autoMerge: 'train-when-ready' })), NOW)
  expect(leftTrainKeys(marks, hosts(mr(1, { autoMerge: 'train' })))).toEqual(new Set())
})

test('marks that hold the same MRs are the same, whatever their times', () => {
  expect(sameMarks({ a: '1' }, { a: '2' })).toBe(true)
  expect(sameMarks({ a: '1' }, { a: '1', b: '1' })).toBe(false)
})

test('the list shows one word for where an MR stands', () => {
  expect(progressOf([], true)).toEqual({ text: 'Merged', tone: 'done' })
  expect(progressOf([{ kind: 'left-train', failed: true }, { kind: 'ci-failed' }], false)).toEqual({
    text: 'Train failed',
    tone: 'bad',
  })
  expect(progressOf([{ kind: 'ci-failed' }], false)?.text).toBe('CI failed')
  expect(progressOf([{ kind: 'merge-train', waiting: false }], false)?.text).toBe('On the train')
  expect(progressOf([{ kind: 'auto-merge' }], false)?.text).toBe('Merges when green')
  expect(progressOf([{ kind: 'waiting-on-you' }], false)).toBeNull()
})
