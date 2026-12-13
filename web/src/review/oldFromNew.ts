const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

/**
 * The file before the change, rebuilt from the file after it and the diff
 * between them. Lines outside the hunks are the same on both sides, and the
 * hunks hold every removed line, so one read of the new file is enough.
 *
 * Returns null when the diff and the file disagree (a diff GitLab cut short, or
 * one of other commits): the caller then reads the old file as well.
 */
export function oldFromNew(newText: string, diff: string): string | null {
  const newEndsWithNewline = newText.endsWith('\n')
  const newLines = newText.split('\n')
  if (newEndsWithNewline) newLines.pop()

  const old: string[] = []
  let next = 0 // index into newLines
  let inHunk = false
  let last: '-' | '+' | ' ' | null = null
  // Where the end of the file shows in a hunk, its "\ No newline" marks decide.
  let oldMissingNewline = false
  let newMissingNewline = false

  for (const line of diff.split('\n')) {
    const hunk = HUNK.exec(line)
    if (hunk) {
      const oldStart = Number(hunk[1])
      const newStart = Number(hunk[3])
      // An empty side is numbered from the line before it.
      const newFrom = hunk[4] === '0' ? newStart : newStart - 1
      const oldFrom = hunk[2] === '0' ? oldStart : oldStart - 1
      if (newFrom < next || newFrom > newLines.length) return null
      old.push(...newLines.slice(next, newFrom))
      next = newFrom
      if (old.length !== oldFrom) return null
      inHunk = true
      last = null
      continue
    }
    if (!inHunk) continue
    const mark = line[0]
    const text = line.slice(1)
    if (mark === ' ') {
      if (newLines[next] !== text) return null
      old.push(text)
      next += 1
      last = ' '
    } else if (mark === '-') {
      old.push(text)
      last = '-'
    } else if (mark === '+') {
      if (newLines[next] !== text) return null
      next += 1
      last = '+'
    } else if (mark === '\\') {
      if (last === '-' || last === ' ') oldMissingNewline = true
      if (last === '+' || last === ' ') newMissingNewline = true
    } else if (line === '') {
      // An empty context line some diffs write without its space, or the
      // diff's own trailing newline: taking it as context comes to the same.
      if (newLines[next] === '') {
        old.push('')
        next += 1
      }
    } else {
      return null
    }
  }
  old.push(...newLines.slice(next))

  if (newMissingNewline && newEndsWithNewline) return null
  // The end of the file was in no hunk, or only its new side was marked: the
  // old file ends the way the new one does, unless only the new side lost it.
  const oldEndsWithNewline = oldMissingNewline
    ? false
    : newMissingNewline
      ? true
      : newEndsWithNewline
  if (!old.length) return ''
  return old.join('\n') + (oldEndsWithNewline ? '\n' : '')
}
