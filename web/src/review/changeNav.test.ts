import { expect, test } from 'vitest'

import { changeStarts, findLineRow, stepChange } from './changeNav'

test('a change starts on its first removed line, or its first added one', () => {
  const diff = [
    '@@ -1,6 +1,7 @@',
    ' keep',
    '-gone',
    '+new',
    '+new too',
    ' keep',
    '+added',
    ' keep',
    '@@ -20,3 +21,2 @@',
    ' keep',
    '-removed',
    '\\ No newline at end of file',
    ' keep',
  ].join('\n')
  expect(changeStarts(diff)).toEqual([
    { side: 'old', line: 2 },
    { side: 'new', line: 5 },
    { side: 'old', line: 21 },
  ])
})

test('no hunk, no changes', () => {
  expect(changeStarts('')).toEqual([])
  expect(changeStarts('Binary files differ')).toEqual([])
})

function section(index: number, lines: { side: 'old' | 'new'; line: number; top: number }[]) {
  const wrapper = document.createElement('div')
  wrapper.dataset.streamIndex = String(index)
  const ready = document.createElement('section')
  ready.dataset.diffReady = 'true'
  wrapper.append(ready)
  for (const { side, line, top } of lines) {
    const row = document.createElement('tr')
    row.dataset.state = 'diff'
    const number = document.createElement('span')
    number.setAttribute(`data-line-${side}-num`, String(line))
    row.append(number)
    row.getBoundingClientRect = () => ({ top }) as DOMRect
    ready.append(row)
  }
  return wrapper
}

function scroller(...sections: HTMLElement[]) {
  const element = document.createElement('main')
  element.getBoundingClientRect = () => ({ top: 0 }) as DOMRect
  element.append(...sections)
  return element
}

test('steps to the next change below the reading line, then into the next file', () => {
  const page = scroller(
    section(0, [
      { side: 'new', line: 3, top: 40 },
      { side: 'new', line: 9, top: 400 },
    ]),
  )
  const starts = [
    [
      { side: 'new' as const, line: 3 },
      { side: 'new' as const, line: 9 },
    ],
    [],
    [{ side: 'old' as const, line: 7 }],
  ]
  const next = stepChange(1, starts, 0, page)
  expect(next).toMatchObject({ kind: 'scroll', by: 400 - 96 })
  expect(next?.kind === 'scroll' && next.row).toBe(findLineRow(page, starts[0][1]))
  // Past the last change on the page: the next file with changes, not built yet.
  const past = next?.kind === 'scroll' ? next.row : null
  expect(stepChange(1, starts, 0, page, past)).toEqual({
    kind: 'request',
    index: 2,
    line: { side: 'old', line: 7 },
  })
})

test('steps back to the change above the reading line', () => {
  const page = scroller(
    section(1, [
      { side: 'new', line: 3, top: -200 },
      { side: 'new', line: 9, top: 300 },
    ]),
  )
  const starts = [[{ side: 'new' as const, line: 1 }], [
    { side: 'new' as const, line: 3 },
    { side: 'new' as const, line: 9 },
  ]]
  expect(stepChange(-1, starts, 1, page)).toMatchObject({ kind: 'scroll', by: -200 - 96 })
  // Nothing above in this file once at its first change: the file before.
  const atFirst = scroller(section(1, [{ side: 'new', line: 3, top: 96 }]))
  expect(stepChange(-1, starts, 1, atFirst)).toEqual({
    kind: 'request',
    index: 0,
    line: { side: 'new', line: 1 },
  })
})
