/** A line of a diff, on the side it was numbered on. */
export interface LineTarget {
  side: 'old' | 'new'
  line: number
}

/** Room left above a change the reader jumps to, so the lines before it show. */
export const NAV_MARGIN_PX = 96

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

/**
 * Where each change starts in a unified diff. A change is a run of added or
 * removed lines; it starts on its first removed line, or its first added line
 * when nothing was removed.
 */
export function changeStarts(diff: string): LineTarget[] {
  const starts: LineTarget[] = []
  let oldLine = 0
  let newLine = 0
  let inHunk = false
  let inChange = false
  for (const text of diff.split('\n')) {
    const hunk = HUNK.exec(text)
    if (hunk) {
      oldLine = Number(hunk[1])
      newLine = Number(hunk[2])
      inHunk = true
      inChange = false
      continue
    }
    if (!inHunk) continue
    const mark = text[0]
    if (mark === '-') {
      if (!inChange) starts.push({ side: 'old', line: oldLine })
      inChange = true
      oldLine += 1
    } else if (mark === '+') {
      if (!inChange) starts.push({ side: 'new', line: newLine })
      inChange = true
      newLine += 1
    } else if (mark === '\\') {
      // "\ No newline at end of file" belongs to the line before it.
    } else {
      inChange = false
      oldLine += 1
      newLine += 1
    }
  }
  return starts
}

/** The rendered row of a line, inside one file's section. */
export function findLineRow(root: ParentNode, target: LineTarget): HTMLElement | null {
  const number = root.querySelector<HTMLElement>(
    `[data-line-${target.side}-num="${target.line}"]`,
  )
  return number?.closest<HTMLElement>('[data-state="diff"]') ?? number ?? null
}

export type ChangeStep =
  /** The change is on screen already: scroll by this much. */
  | { kind: 'scroll'; by: number; row: HTMLElement }
  /** The change is in a file not built yet: scroll the stream to it. */
  | { kind: 'request'; index: number; line: LineTarget }

/**
 * The next (or previous) change from where the reader is, which is a line a
 * little below the top of the scroller. Files in view are read from the page;
 * files the stream has not built yet are read from their diffs. `past` is a
 * row the reader is already on but that could not scroll up to the reading
 * line; stepping on skips it and everything before it.
 */
export function stepChange(
  direction: 1 | -1,
  starts: LineTarget[][],
  activeIndex: number,
  scroller: HTMLElement,
  past: HTMLElement | null = null,
): ChangeStep | null {
  const reading = scroller.getBoundingClientRect().top + NAV_MARGIN_PX
  for (let index = activeIndex; index >= 0 && index < starts.length; index += direction) {
    const lines = starts[index] ?? []
    if (!lines.length) continue
    const section = scroller.querySelector<HTMLElement>(`[data-stream-index="${index}"]`)
    if (section?.querySelector('[data-diff-ready="true"]')) {
      const rows = lines
        .map((line) => findLineRow(section, line))
        .filter((row): row is HTMLElement => row !== null)
      if (direction < 0) rows.reverse()
      for (const row of rows) {
        if (
          past &&
          (row === past ||
            Boolean(row.compareDocumentPosition(past) & Node.DOCUMENT_POSITION_FOLLOWING))
        ) {
          continue
        }
        const top = row.getBoundingClientRect().top
        if (direction > 0 ? top > reading + 2 : top < reading - 2) {
          return { kind: 'scroll', by: top - reading, row }
        }
      }
      continue
    }
    // The file being read is always built; one that is not lies ahead or behind.
    if (index === activeIndex) continue
    return {
      kind: 'request',
      index,
      line: direction > 0 ? lines[0] : lines[lines.length - 1],
    }
  }
  return null
}

/** Mark the row the reader landed on for a moment, so the eye finds it. */
export function flashRow(row: HTMLElement): void {
  row.classList.remove('is-nav-target')
  // Restart the animation when the same row is landed on twice.
  void row.offsetWidth
  row.classList.add('is-nav-target')
  window.setTimeout(() => row.classList.remove('is-nav-target'), 1200)
}
