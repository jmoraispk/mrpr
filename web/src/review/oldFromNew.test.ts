import { expect, test } from 'vitest'

import { oldFromNew } from './oldFromNew'

const lines = (...values: string[]) => values.map((value) => `${value}\n`).join('')

test('rebuilds the old file from the new one and the diff', () => {
  const oldText = lines('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j')
  const newText = lines('a', 'B', 'B2', 'c', 'd', 'e', 'f', 'g', 'h', 'j', 'k')
  const diff = [
    '@@ -1,3 +1,4 @@',
    ' a',
    '-b',
    '+B',
    '+B2',
    ' c',
    '@@ -8,3 +9,3 @@',
    ' h',
    '-i',
    ' j',
    '+k',
  ].join('\n')
  expect(oldFromNew(newText, diff)).toBe(oldText)
})

test('a hunk at the very top that only adds lines', () => {
  expect(oldFromNew(lines('new', 'a', 'b'), '@@ -0,0 +1 @@\n+new')).toBe(lines('a', 'b'))
  expect(oldFromNew(lines('a', 'b'), '@@ -1 +0,0 @@\n-gone')).toBe(lines('gone', 'a', 'b'))
})

test('follows the missing-newline marks at the end of the file', () => {
  // The old file lacked the final newline; the new one adds it.
  expect(oldFromNew('a\nb\n', '@@ -1,2 +1,2 @@\n a\n-b\n\\ No newline at end of file\n+b')).toBe(
    'a\nb',
  )
  // The new file drops it.
  expect(oldFromNew('a\nb', '@@ -1,2 +1,2 @@\n a\n-b\n+b\n\\ No newline at end of file')).toBe(
    'a\nb\n',
  )
  // Neither has it, and the end of the file is no part of the diff.
  expect(oldFromNew('x\na\nb', '@@ -1,2 +1,2 @@\n-y\n+x\n a')).toBe('y\na\nb')
})

test('gives up when the file and the diff disagree', () => {
  expect(oldFromNew(lines('a', 'b'), '@@ -1,2 +1,2 @@\n a\n-c\n+z')).toBeNull()
  expect(oldFromNew(lines('a'), '@@ -40,2 +40,2 @@\n x\n-y\n+z')).toBeNull()
})
